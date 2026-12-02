import { getCashbackRedemptionRuleViolation } from "@/lib/cashback/client-position";
import { resolveSaleAmountDue } from "@/lib/sales/amount-due";
import { appApiHandler } from "@/lib/app-api";
import { runPagesRouteHandler, type PagesRouteHandler } from "@/lib/pages-route-compat";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { canViewCosts, maskCost } from "@/lib/permissions/sensitive-data";
import { DEFAULT_PAGE_SIZE, pageSizeInputSchema } from "@/lib/pagination";
import { applyCashbackRedemptionFIFO } from "@/lib/cashback/redemption";
import { reverseSaleCashback } from "@/lib/cashback/reverse-sale-cashback";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { buildSalesHistoryConditions } from "@/lib/sales/history-conditions";
import { SalesHistoryFiltersSchema } from "@/lib/sales/history-filters";
import { loadSalesErpData } from "@/lib/sales/erp-data";
import { resolvePrimarySaleFiscalDocument } from "@/lib/sales/export-summaries";
import { recordPurchaseCampaignEvent } from "@/lib/campaigns/events/purchases";
import { publishPendingCampaignEventsSafely } from "@/lib/campaigns/events/queue";
import { getValidClientSaleWhere } from "@/lib/sales/valid-sale";
import { resolveSaleEditability } from "@/lib/sales/sale-editability";
import { recalculateSessionAfterSaleDeletion } from "@/lib/sales-sessions/recalculate-after-sale-deletion";
import { decorateFiscalDocuments, type TFiscalDocumentDecoration } from "@/lib/fiscal/document-actions-loader";
import { loadFiscalOrganization } from "@/lib/fiscal/settings";
import { classifySalePaymentTransactions, computeSaleFinancialStatus, computeSaleFiscalStatus, groupSalePaymentsByMethod } from "@/lib/sales/utils";
import { groupSaleChangeByMethod } from "@/lib/sales/sale-change";
import type {
	TPaymentMethodEnum,
	TSaleFinancialDerivedStatusEnum,
	TSaleFiscalDerivedStatusEnum,
	TFiscalDocumentLifecycleStatusEnum,
} from "@/schemas/enums";
import type { TFiscalDocumentStatusEnum, TFiscalDocumentTypeEnum } from "@/schemas/enums";
import { type DBTransaction, db } from "@/services/drizzle";
import {
	accountingEntries,
	cashbackProgramBalances,
	cashbackProgramTransactions,
	cashbackPrograms,
	clients,
	financialAccounts,
	financialReconciliationMatches,
	financialRecurringRules,
	fiscalOutboundDocuments,
	organizations,
	purchases,
	sales,
	tabPayments,
} from "@/services/drizzle/schema";
import dayjs from "dayjs";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import z from "zod";

const GetSalesInputSchema = SalesHistoryFiltersSchema.extend({
	id: z
		.string({
			invalid_type_error: "Tipo não válido para ID da venda.",
		})
		.optional()
		.nullable(),
	page: z
		.string({
			required_error: "Página não informada.",
			invalid_type_error: "Tipo inválido para página.",
		})
		.default("1")
		.transform((val) => (val ? Number(val) : 1)),
	pageSize: pageSizeInputSchema(),
});

export type TGetSalesInput = z.infer<typeof GetSalesInputSchema>;

/**
 * Resumo ERP (financeiro + fiscal) por venda para a listagem do histórico. Calculado só para
 * organizações com o módulo de ERP, a partir de 2 consultas agregadas sobre os IDs da página
 * (ambas atendidas pelos índices de venda_id) — sem engordar a query relacional principal.
 */
export type TSaleErpSummary = {
	financeiro: {
		status: TSaleFinancialDerivedStatusEnum;
		/** Líquido por método (entradas menos troco devolvido); negativo quando o método só devolveu dinheiro. */
		metodos: { metodo: TPaymentMethodEnum; valor: number }[];
		maxParcelas: number | null;
	};
	fiscal: {
		status: TSaleFiscalDerivedStatusEnum;
		documento: { tipo: string; numero: string | null } | null;
	};
};

async function getSalesErpSummaries({
	orgId,
	salesPage,
}: {
	orgId: string;
	salesPage: { id: string; valorTotal: number }[];
}): Promise<Map<string, TSaleErpSummary>> {
	const saleIds = salesPage.map((sale) => sale.id);
	const summaries = new Map<string, TSaleErpSummary>();
	if (saleIds.length === 0) return summaries;

	const { transactionsBySaleId, fiscalDocsBySaleId } = await loadSalesErpData({ orgId, saleIds });

	const now = new Date();
	for (const sale of salesPage) {
		const transactions = transactionsBySaleId.get(sale.id) ?? [];
		const receipts = transactions.filter(
			(transaction) => transaction.tipo === "ENTRADA" && !["CANCELADO", "ESTORNADO"].includes(transaction.provedorStatus ?? ""),
		);
		// Líquido por método: entradas somam, troco devolvido (SAÍDA de origem TROCO) subtrai. Taxas de
		// canal também são SAÍDA, mas são despesa da organização, não pagamento do cliente — ficam fora.
		// Liquidar mantém a venda em dinheiro com troco como um método só; o valor por método interessa
		// quando o pagamento cruza instrumentos (ex.: PIX R$ 100 + DINHEIRO −R$ 22 de troco).
		const valorPorMetodo = new Map<TPaymentMethodEnum, number>();
		for (const transaction of receipts) {
			valorPorMetodo.set(transaction.metodo, (valorPorMetodo.get(transaction.metodo) ?? 0) + transaction.valor);
		}
		for (const troco of groupSaleChangeByMethod(transactions)) {
			valorPorMetodo.set(troco.metodo, (valorPorMetodo.get(troco.metodo) ?? 0) - troco.valor);
		}
		const metodos = [...valorPorMetodo].map(([metodo, valor]) => ({ metodo, valor: Math.round((valor + Number.EPSILON) * 100) / 100 }));
		const maxParcelas = receipts.reduce<number | null>(
			(acc, transaction) => (transaction.totalParcelas && transaction.totalParcelas > (acc ?? 0) ? transaction.totalParcelas : acc),
			null,
		);

		const docs = fiscalDocsBySaleId.get(sale.id) ?? [];
		const primaryDoc = resolvePrimarySaleFiscalDocument(docs);

		summaries.set(sale.id, {
			financeiro: {
				status: computeSaleFinancialStatus({ transactions, saleTotal: resolveSaleAmountDue(sale), now }),
				metodos,
				maxParcelas,
			},
			fiscal: {
				status: computeSaleFiscalStatus({ documents: docs }),
				documento: primaryDoc ? { tipo: primaryDoc.tipo, numero: primaryDoc.numero } : null,
			},
		});
	}

	return summaries;
}

type SaleErpDetailDocument = {
	id: string;
	organizacaoId: string;
	tipo: TFiscalDocumentTypeEnum;
	status: TFiscalDocumentStatusEnum;
	statusInterno: TFiscalDocumentLifecycleStatusEnum;
	ambiente: string;
	numero: string | null;
	serie: string | null;
	chaveAcesso: string | null;
	vendaId: string | null;
	provedorDocumentoId: string | null;
	xmlStoragePath: string | null;
	pdfStoragePath: string | null;
	codigoRejeicao: string | null;
	mensagens: string[] | null;
	problemas: string | null;
	documentoOrigemId: string | null;
	dataAutorizacao: Date | null;
	dataCancelamento: Date | null;
	dataInsercao: Date;
};

/**
 * Documentos fiscais da venda com `acoes` + `problemas` (mesma decoração do módulo fiscal), para
 * que a página da venda mostre o que fazer sem recalcular regra nenhuma. Sem permissão fiscal
 * não decora: a seção inteira é gateada por `fiscal: null` logo abaixo.
 */
async function decorateSaleFiscalDocuments({
	documents,
	organizationId,
	userCanViewFiscal,
}: {
	documents: SaleErpDetailDocument[];
	organizationId: string;
	userCanViewFiscal: boolean;
}): Promise<(SaleErpDetailDocument & TFiscalDocumentDecoration)[]> {
	if (!userCanViewFiscal || documents.length === 0) return [];
	const organization = await loadFiscalOrganization(organizationId);
	return decorateFiscalDocuments({
		documents,
		organizationId,
		provider: organization?.fiscalProvedor,
		resaleCreditEnabled: !!organization?.fiscalConfiguracao?.operacoesRevenda?.habilitada,
	});
}

/**
 * Resumo ERP da venda individual: a versão detalhada do que `getSalesErpSummaries` devolve por
 * linha da listagem. Não faz consulta — recebe as transações e os documentos que o ramo `byId` já
 * carregou e só deriva a apresentação.
 *
 * Um único `null` no topo gateia a linha inteira na página (organização sem o módulo de ERP); o
 * `fiscal: null` interno gateia só a metade fiscal (membro sem permissão de visualização).
 */
function buildSaleErpDetail({
	sale,
	transacoes,
	documentosFiscais,
	userCanViewFiscal,
	now = new Date(),
}: {
	sale: { valorTotal: number; emissaoFiscalDataAgendamento: Date | null };
	transacoes: Parameters<typeof classifySalePaymentTransactions>[0];
	documentosFiscais: (SaleErpDetailDocument & TFiscalDocumentDecoration)[];
	userCanViewFiscal: boolean;
	now?: Date;
}) {
	const classificacao = classifySalePaymentTransactions(transacoes);
	const pagamentos = groupSalePaymentsByMethod(classificacao.todas, now);

	// Ordem cronológica: a sequência de documentos conta a história da nota (emitida, depois
	// cancelada) na direção em que ela aconteceu.
	const documentos = [...documentosFiscais].sort((a, b) => a.dataInsercao.getTime() - b.dataInsercao.getTime());
	const numeroPorId = new Map(documentos.map((documento) => [documento.id, documento.numero]));

	return {
		financeiro: {
			status: computeSaleFinancialStatus({
				transactions: classificacao.todas.map((pagamento) => ({
					valor: pagamento.valor,
					tipo: "ENTRADA",
					dataEfetivacao: pagamento.dataEfetivacao,
					dataPrevisao: pagamento.dataPrevisao,
					provedorStatus: pagamento.provedorStatus,
				})),
				saleTotal: resolveSaleAmountDue(sale),
				now,
			}),
			pagamentos,
			valorRecebido: pagamentos.reduce((acc, pagamento) => acc + pagamento.valorRecebido, 0),
		},
		fiscal: userCanViewFiscal
			? {
					status: computeSaleFiscalStatus({ documents: documentos }),
					// Emissão automática em espera (atraso da organização): horário para o qual foi agendada.
					// A página só mostra enquanto não existe documento vivo — a emissão manual na janela
					// torna o agendamento inócuo antes de a coluna ser limpa pelo consumer.
					emissaoAutomaticaAgendadaPara: sale.emissaoFiscalDataAgendamento,
					documentos: documentos.map((documento) => ({
						...documento,
						// O encadeamento (cancelamento/devolução) referencia o documento de origem por id.
						// Resolver o número aqui evita que a UI precise fazer o lookup — todos os
						// documentos da venda já estão nesta mesma lista.
						documentoOrigemNumero: documento.documentoOrigemId ? (numeroPorId.get(documento.documentoOrigemId) ?? null) : null,
					})),
				}
			: null,
	};
}

async function getSales({ input, sessionUser }: { input: TGetSalesInput; sessionUser: TAuthUserSession }) {
	const PAGE_SIZE = input.pageSize ?? DEFAULT_PAGE_SIZE;
	const userOrgId = sessionUser.membership?.organizacao.id;
	if (!userOrgId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const { id, clientId } = input;

	// Lido antes do ramo `byId`: o resumo de ERP da venda individual é gateado pelo mesmo módulo
	// que gateia os chips da listagem.
	const orgHasERPAccess = !!sessionUser.membership?.organizacao.configuracao?.recursos?.erp?.acesso;

	if (id) {
		const sale = await db.query.sales.findFirst({
			where: (fields, { and, eq }) => and(eq(fields.id, id), eq(fields.organizacaoId, userOrgId)),
			with: {
				integracao: {
					columns: {
						tipo: true,
						apelido: true,
					},
				},
				cliente: {
					columns: {
						id: true,
						nome: true,
						telefone: true,
						email: true,
						dataNascimento: true,
						analiseRFMTitulo: true,
						analiseRFMNotasFrequencia: true,
						analiseRFMNotasMonetario: true,
						analiseRFMNotasRecencia: true,
						localizacaoCep: true,
						localizacaoEstado: true,
						localizacaoCidade: true,
						localizacaoBairro: true,
						localizacaoLogradouro: true,
						localizacaoNumero: true,
						localizacaoComplemento: true,
						metadataValorTotalCompras: true,
						metadataTotalCompras: true,
					},
				},
				vendedor: {
					columns: {
						id: true,
						nome: true,
						avatarUrl: true,
					},
				},
				parceiro: {
					columns: {
						id: true,
						nome: true,
						avatarUrl: true,
					},
				},
				// Colunas explícitas: `true` traria `provedorPayload`, `provedorRetorno` e
				// `snapshotOrigemVenda` — três colunas `text` com o XML/JSON inteiro da nota, que
				// viajavam até o cliente em todo carregamento da página sem ninguém lê-las.
				documentosFiscais: {
					columns: {
						id: true,
						organizacaoId: true,
						tipo: true,
						status: true,
						statusInterno: true,
						ambiente: true,
						numero: true,
						serie: true,
						chaveAcesso: true,
						protocolo: true,
						vendaId: true,
						provedorDocumentoId: true,
						xmlStoragePath: true,
						pdfStoragePath: true,
						codigoRejeicao: true,
						mensagens: true,
						// `problemas` (JSON) alimenta `resolveFiscalDocumentProblems`: o erro como dado, com alvo e CTA.
						problemas: true,
						documentoOrigemId: true,
						dataEmissao: true,
						dataAutorizacao: true,
						dataCancelamento: true,
						dataInsercao: true,
					},
				},
				itens: {
					columns: {
						id: true,
						quantidade: true,
						valorCustoUnitario: true,
						valorCustoTotal: true,
						valorVendaUnitario: true,
						valorVendaTotalBruto: true,
						valorTotalDesconto: true,
						valorVendaTotalLiquido: true,
						observacoes: true,
					},
					with: {
						produto: {
							columns: {
								id: true,
								nome: true,
								codigo: true,
								imagemCapaUrl: true,
								grupo: true,
								unidade: true,
							},
						},
						produtoVariante: {
							columns: {
								id: true,
								nome: true,
								codigo: true,
								imagemCapaUrl: true,
							},
						},
						adicionais: {
							columns: {
								id: true,
								nome: true,
								quantidade: true,
								valorUnitario: true,
								valorTotal: true,
							},
							with: {
								opcao: {
									columns: {
										id: true,
										nome: true,
									},
									with: { produtoAddOn: { columns: { nome: true } } },
								},
							},
						},
					},
				},
				transacoesCashback: {
					columns: {
						tipo: true,
						valor: true,
						saldoValorAnterior: true,
						saldoValorPosterior: true,
						expiracaoData: true,
						dataInsercao: true,
					},
				},
				atribuicaoCampanhaConversao: {
					columns: {
						deltaFrequencia: true,
						deltaMonetarioAbsoluto: true,
						deltaMonetarioPercentual: true,
						diasDesdeUltimaCompra: true,
						tipoConversao: true,
						dataInteracao: true,
						tempoParaConversaoMinutos: true,
					},
				},
			},
		});
		if (!sale) throw new createHttpError.NotFound("Venda não encontrada.");
		const resgatesCupom = await db.query.couponRedemptions.findMany({
			where: (fields, { and, eq }) => and(eq(fields.vendaId, sale.id), eq(fields.organizacaoId, userOrgId)),
			columns: {
				id: true,
				cupomId: true,
				atribuicaoId: true,
				clienteId: true,
				status: true,
				vendaId: true,
				vendaValor: true,
				valorDesconto: true,
				cupomTitulo: true,
				cupomCodigo: true,
				beneficioSnapshot: true,
				origemResgate: true,
				metadados: true,
				dataInsercao: true,
				dataAtualizacao: true,
			},
			orderBy: (fields, { desc }) => desc(fields.dataInsercao),
		});
		// Transações financeiras da venda (via lançamentos): insumo da política de editabilidade e
		// do resumo de recebimentos.
		const lancamentos = await db.query.accountingEntries.findMany({
			where: (fields, { and, eq }) => and(eq(fields.organizacaoId, userOrgId), eq(fields.vendaId, sale.id)),
			columns: { id: true },
			with: {
				transacoesFinanceiras: {
					columns: {
						id: true,
						titulo: true,
						valor: true,
						tipo: true,
						metodo: true,
						grupoPagamentoId: true,
						parcela: true,
						totalParcelas: true,
						dataEfetivacao: true,
						dataPrevisao: true,
						provedorStatus: true,
						contaFinanceiraId: true,
					},
				},
			},
		});
		const transacoes = lancamentos.flatMap((entry) =>
			entry.transacoesFinanceiras.map((transacao) => ({ ...transacao, lancamentoContabilId: entry.id })),
		);
		const editabilidade = resolveSaleEditability({
			statusVenda: sale.statusVenda,
			statusAtendimento: sale.statusAtendimento,
			processamentoOrigem: sale.processamentoOrigem,
			tabId: sale.tabId,
			valorTotal: sale.valorTotal,
			impostosAcrescidosTotal: sale.impostosAcrescidosTotal,
			documentosFiscais: sale.documentosFiscais,
			transacoes,
		});
		const { documentosFiscais, ...saleWithoutFiscalDocuments } = sale;
		// Custo da venda e dos itens: nenhuma tela de venda o exibe, mas a resposta também não o leva
		// a quem não vê custos (dadosSensiveis.visualizarCustos).
		const userCanViewCosts = canViewCosts(sessionUser.membership?.permissoes);
		const saleWithMaskedCosts = {
			...saleWithoutFiscalDocuments,
			custoTotal: maskCost(saleWithoutFiscalDocuments.custoTotal, userCanViewCosts),
			itens: saleWithoutFiscalDocuments.itens.map((item) => ({
				...item,
				valorCustoUnitario: maskCost(item.valorCustoUnitario, userCanViewCosts),
				valorCustoTotal: maskCost(item.valorCustoTotal, userCanViewCosts),
			})),
		};
		const userCanViewFiscal = !!sessionUser.membership?.permissoes.fiscal.visualizar;
		const documentosFiscaisDecorados = orgHasERPAccess
			? await decorateSaleFiscalDocuments({ documents: documentosFiscais, organizationId: userOrgId, userCanViewFiscal })
			: [];
		return {
			data: {
				default: null,
				byId: {
					...saleWithMaskedCosts,
					resgatesCupom,
					editabilidade,
					erp: orgHasERPAccess
						? buildSaleErpDetail({
								sale,
								transacoes,
								documentosFiscais: documentosFiscaisDecorados,
								userCanViewFiscal,
							})
						: null,
				},
				byClientId: null,
			},
			message: "Venda encontrada com sucesso.",
		};
	}
	const conditions = buildSalesHistoryConditions({ filters: input, orgId: userOrgId, orgHasERPAccess });

	const salesMatchedPromise = db
		.select({ count: count() })
		.from(sales)
		.where(and(...conditions));

	const skip = PAGE_SIZE * (input.page - 1);
	const limit = PAGE_SIZE;

	// Duas etapas: primeiro só os IDs da página (consulta leve, ordenada e paginada), depois a
	// hidratação relacional restrita a esses IDs. Numa consulta única, quando o planejador
	// subestimava os filtros do ERP, ele varria todas as vendas da organização executando os
	// LATERAL joins de cada uma antes de filtrar — minutos, até estourar o timeout.
	const salesPagePromise = db
		.select({ id: sales.id })
		.from(sales)
		.where(and(...conditions))
		.orderBy(desc(sales.dataVenda), desc(sales.id))
		.offset(skip)
		.limit(limit);
	const [salesMatched, salesPage] = await Promise.all([salesMatchedPromise, salesPagePromise]);
	const salesPageIds = salesPage.map((sale) => sale.id);

	const salesHydrated =
		salesPageIds.length === 0
			? []
			: await db.query.sales.findMany({
					where: inArray(sales.id, salesPageIds),
					// Colunas explícitas: sem elas a página trazia a linha inteira de cada venda
					// (`assinaturaExterna`, `capiMetadados`, `rascunhoMetadados`, documento fiscal da
					// origem…) que nenhum card lê — custo de egress do banco e de payload a cada página.
					columns: {
						id: true,
						dataVenda: true,
						valorTotal: true,
						impostosAcrescidosTotal: true,
						natureza: true,
						statusVenda: true,
						processamentoOrigem: true,
						entregaModalidade: true,
						// Detalhe da origem (hover da pílula de integração): ~0,3–0,8 KB por venda integrada.
						integracaoMetadados: true,
					},
					with: {
						integracao: {
							columns: {
								tipo: true,
								apelido: true,
							},
						},
						cliente: {
							columns: {
								id: true,
								nome: true,
								telefone: true,
								localizacaoCep: true,
								localizacaoEstado: true,
								localizacaoCidade: true,
								localizacaoBairro: true,
								localizacaoLogradouro: true,
								localizacaoNumero: true,
								localizacaoComplemento: true,
								primeiraCompraData: true,
							},
						},
						vendedor: {
							columns: {
								id: true,
								nome: true,
								avatarUrl: true,
							},
						},
						parceiro: {
							columns: {
								id: true,
								nome: true,
								avatarUrl: true,
							},
						},
						itens: {
							columns: {
								id: true,
								quantidade: true,
								valorVendaUnitario: true,
								valorTotalDesconto: true,
								valorVendaTotalLiquido: true,
							},
							with: {
								produto: {
									columns: {
										id: true,
										nome: true,
									},
								},
							},
						},
						transacoesCashback: {
							columns: {
								id: true,
								valor: true,
								tipo: true,
								status: true,
								expiracaoData: true,
								dataInsercao: true,
								saldoValorAnterior: true,
								saldoValorPosterior: true,
							},
							with: {
								programa: {
									columns: {
										id: true,
										titulo: true,
									},
								},
							},
						},
						atribuicaoCampanhaConversao: {
							columns: {
								id: true,
								dataInteracao: true,
								dataConversao: true,
								tempoParaConversaoMinutos: true,
								atribuicaoReceita: true,
							},
							with: {
								campanha: {
									columns: {
										id: true,
										titulo: true,
										cashbackGeracaoTipo: true,
										cashbackGeracaoValor: true,
									},
								},
								interacao: {
									columns: {
										id: true,
										titulo: true,
										dataEnvio: true,
									},
								},
							},
						},
					},
				});
	// Preserva a ordem da página: `IN (...)` não garante ordem.
	const salesHydratedById = new Map(salesHydrated.map((sale) => [sale.id, sale]));
	const salesResult = salesPageIds.flatMap((id) => {
		const sale = salesHydratedById.get(id);
		return sale ? [sale] : [];
	});
	const salesMatchedCount = salesMatched[0]?.count ?? 0;
	const totalPages = Math.ceil(salesMatchedCount / PAGE_SIZE);

	// Resumo ERP (pagamento/fiscal) apenas para organizações com o módulo: as demais não pagam as consultas extra.
	const erpSummaries = orgHasERPAccess ? await getSalesErpSummaries({ orgId: userOrgId, salesPage: salesResult }) : null;
	const salesWithErp = salesResult.map((sale) => ({
		...sale,
		erp: erpSummaries?.get(sale.id) ?? null,
	}));

	return {
		data: {
			default: clientId
				? null
				: {
						sales: salesWithErp,
						totalPages: totalPages,
						salesMatched: salesMatchedCount,
					},
			byId: null,
			byClientId: clientId
				? {
						sales: salesWithErp,
						totalPages: totalPages,
						salesMatched: salesMatchedCount,
					}
				: null,
		},
		message: "Vendas encontradas com sucesso.",
	};
}
export type TGetSalesOutput = Awaited<ReturnType<typeof getSales>>;
export type TGetSalesOutputDefault = Exclude<Awaited<TGetSalesOutput>["data"]["default"], null>;
export type TGetSalesOutputById = Exclude<Awaited<TGetSalesOutput>["data"]["byId"], null>;
export type TGetSalesOutputByClientId = Exclude<Awaited<TGetSalesOutput>["data"]["byClientId"], null>;
const getSalesRoute: PagesRouteHandler<TGetSalesOutput> = async (req, res) => {
	const sessionUser = await getCurrentSessionUncached();
	if (!sessionUser) throw new createHttpError.Unauthorized("Você não está autenticado.");

	const userOrgId = sessionUser.membership?.organizacao.id;
	if (!userOrgId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const input = GetSalesInputSchema.parse(req.query);

	const result = await getSales({ input, sessionUser });

	return res.status(200).json(result);
};

// POST handler for creating sales from point-of-interaction
const CreateSaleInputSchema = z.object({
	orgId: z.string({
		required_error: "ID da organização não informado.",
		invalid_type_error: "Tipo não válido para ID da organização.",
	}),
	clientId: z.string({
		required_error: "ID do cliente não informado.",
		invalid_type_error: "Tipo não válido para ID do cliente.",
	}),
	saleValue: z
		.number({
			required_error: "Valor total não informado.",
			invalid_type_error: "Tipo não válido para valor total.",
		})
		.positive("Valor total deve ser positivo."),
	cashbackApplied: z.boolean().default(false),
	cashbackAppliedAmount: z.number().nonnegative().default(0),
	password: z
		.string({
			required_error: "Senha do operador não informada.",
			invalid_type_error: "Tipo não válido para senha do operador.",
		})
		.length(4, "Senha deve ter 4 dígitos."),
});
export type TCreateSaleInput = z.infer<typeof CreateSaleInputSchema>;
export type TCreateSaleOutput = {
	data: {
		saleId: string;
		cashbackAcumulado: number;
		newBalance: number;
	};
	message: string;
};

const createSaleRoute: PagesRouteHandler<TCreateSaleOutput> = async (req, res) => {
	const input = CreateSaleInputSchema.parse(req.body);

	const result = await db.transaction(async (tx) => {
		// 1. Validate operator password
		const org = await tx.query.organizations.findFirst({
			where: eq(organizations.id, input.orgId),
			columns: { cnpj: true },
		});

		if (!org) {
			throw new createHttpError.NotFound("Organização não encontrada.");
		}

		const cnpjFirst4Digits = org.cnpj.replace(/\D/g, "").substring(0, 4);
		if (input.password !== cnpjFirst4Digits) {
			throw new createHttpError.Unauthorized("Senha inválida.");
		}

		// 2. Get cashback program
		const program = await tx.query.cashbackPrograms.findFirst({
			where: eq(cashbackPrograms.organizacaoId, input.orgId),
		});

		if (!program) {
			throw new createHttpError.NotFound("Programa de cashback não encontrado.");
		}

		if (!program.ativo && input.cashbackApplied && input.cashbackAppliedAmount > 0) {
			throw new createHttpError.BadRequest("Programa de cashback inativo. Resgates não estão disponíveis.");
		}

		// 2.1. Campanhas de cashback acumulado (motor único de gatilhos: lib/campaigns/engine)
		// 3. If using cashback: validate balance and create redemption
		let redemptionSnapshot: {
			previousBalance: number;
			newBalance: number;
			consumedFromAccumulations: Array<{
				accumulationTransactionId: string;
				consumedValue: number;
			}>;
		} | null = null;
		if (input.cashbackApplied && input.cashbackAppliedAmount > 0) {
			// Mesma regra de resgate das demais superfícies (mínimo da compra e limite); antes esta rota
			// debitava o saldo sem conferir regra nenhuma.
			const ruleViolation = getCashbackRedemptionRuleViolation({
				program,
				redemptionValue: input.cashbackAppliedAmount,
				valueBeforeCashback: input.saleValue,
				terminology: program.terminologia,
			});
			if (ruleViolation) throw new createHttpError.BadRequest(ruleViolation);

			const redemptionResult = await applyCashbackRedemptionFIFO({
				tx,
				orgId: input.orgId,
				clientId: input.clientId,
				programId: program.id,
				redemptionValue: input.cashbackAppliedAmount,
			});

			redemptionSnapshot = {
				previousBalance: redemptionResult.previousBalance,
				newBalance: redemptionResult.newBalance,
				consumedFromAccumulations: redemptionResult.consumedFromAccumulations,
			};
		}

		// 4. Create sale record
		const valorFinalVenda = input.saleValue - input.cashbackAppliedAmount;
		const saleDate = new Date();
		const insertedSaleResponse = await tx
			.insert(sales)
			.values({
				organizacaoId: input.orgId,
				clienteId: input.clientId,
				idExterno: `POI-${Date.now()}-${Math.random().toString(36).substring(7)}`,
				valorTotal: valorFinalVenda,
				custoTotal: 0,
				vendedorNome: "PONTO DE INTERAÇÃO",
				vendedorId: null,
				parceiro: "N/A",
				parceiroId: null,
				chave: "N/A",
				documento: "N/A",
				modelo: "DV",
				movimento: "RECEITAS",
				natureza: "SN01",
				serie: "0",
				situacao: "00",
				tipo: "Venda de produtos",
				processamentoOrigem: "INTERNO",
				dataVenda: saleDate,
			})
			.returning({ id: sales.id });

		const saleId = insertedSaleResponse[0]?.id;
		if (!saleId) {
			throw new createHttpError.InternalServerError("Erro ao criar venda.");
		}

		// 5. If cashback was used, create the redemption transaction linked to this sale
		if (input.cashbackApplied && input.cashbackAppliedAmount > 0) {
			if (!redemptionSnapshot) {
				throw new createHttpError.InternalServerError("Erro ao obter snapshot de resgate.");
			}
			await tx.insert(cashbackProgramTransactions).values({
				organizacaoId: input.orgId,
				clienteId: input.clientId,
				vendaId: saleId,
				programaId: program.id,
				tipo: "RESGATE",
				status: "ATIVO",
				valor: -input.cashbackAppliedAmount,
				valorRestante: 0,
				saldoValorAnterior: redemptionSnapshot.previousBalance,
				saldoValorPosterior: redemptionSnapshot.newBalance,
				expiracaoData: null,
				metadados: {
					consumoFifo: redemptionSnapshot.consumedFromAccumulations,
				},
			});
		}

		// 6. Calculate and accumulate new cashback based on ORIGINAL sale value (before cashback discount)
		let accumulatedBalance = 0;
		const balance = await tx.query.cashbackProgramBalances.findFirst({
			where: and(eq(cashbackProgramBalances.clienteId, input.clientId), eq(cashbackProgramBalances.organizacaoId, input.orgId)),
		});

		if (!balance && program.ativo) {
			throw new createHttpError.NotFound("Saldo de cashback não encontrado.");
		}

		if (!program.ativo) {
			accumulatedBalance = 0;
		} else if (program.acumuloTipo === "FIXO") {
			if (input.saleValue >= program.acumuloRegraValorMinimo) {
				accumulatedBalance = program.acumuloValor;
			}
		} else if (program.acumuloTipo === "PERCENTUAL") {
			if (input.saleValue >= program.acumuloRegraValorMinimo) {
				accumulatedBalance = (input.saleValue * program.acumuloValor) / 100;
			}
		}

		const previousOverallAvailableBalance = balance?.saldoValorDisponivel ?? 0;
		const previousOverallAccumulatedBalance = balance?.saldoValorAcumuladoTotal ?? 0;
		const newOverallAvailableBalance = previousOverallAvailableBalance + accumulatedBalance;
		const newOverallAccumulatedBalance = previousOverallAccumulatedBalance + accumulatedBalance;

		let campaignEventId: string | null = null;

		if (accumulatedBalance > 0 && balance) {
			// Update balance (credit)
			await tx
				.update(cashbackProgramBalances)
				.set({
					saldoValorDisponivel: newOverallAvailableBalance,
					saldoValorAcumuladoTotal: newOverallAccumulatedBalance,
					dataAtualizacao: new Date(),
				})
				.where(eq(cashbackProgramBalances.id, balance.id));

			// Create accumulation transaction
			await tx.insert(cashbackProgramTransactions).values({
				organizacaoId: input.orgId,
				clienteId: input.clientId,
				vendaId: saleId,
				programaId: program.id,
				tipo: "ACÚMULO",
				status: "ATIVO",
				valor: accumulatedBalance,
				valorRestante: accumulatedBalance,
				saldoValorAnterior: previousOverallAvailableBalance,
				saldoValorPosterior: newOverallAvailableBalance,
				expiracaoData: dayjs().add(program.expiracaoRegraValidadeValor, "day").toDate(),
				dataInsercao: saleDate,
			});

			// 6.1. Campanhas de cashback acumulado: um disparo por (campanha, venda).
			campaignEventId = await recordPurchaseCampaignEvent({
				tx,
				organizationId: input.orgId,
				clientId: input.clientId,
				sourceId: saleId,
				type: "CASHBACK_ACUMULADO",
				idempotencyKey: `cashback-venda:${saleId}`,
				snapshot: {
					compraValor: input.saleValue,
					dataCompra: saleDate.toISOString(),
					comprasQuantidadeAnterior: 0,
					comprasQuantidadePosterior: 0,
					comprasValorAnterior: 0,
					comprasValorPosterior: 0,
					primeiraCompra: false,
					contabilizarCompra: false,
					vendedorNome: "PONTO DE INTERAÇÃO",
					terminologia: program.terminologia,
					cashbackAcumulado: accumulatedBalance,
					cashbackSaldoDisponivel: newOverallAvailableBalance,
					cashbackTotalAcumulado: newOverallAccumulatedBalance,
					cashbackTotalResgatado: balance.saldoValorResgatadoTotal,
					origem: "REGISTRO",
				},
			});
		}

		// 7. Update client last purchase
		await tx
			.update(clients)
			.set({
				ultimaCompraData: saleDate,
				ultimaCompraId: saleId,
			})
			.where(eq(clients.id, input.clientId));

		return {
			saleId,
			cashbackAcumulado: accumulatedBalance,
			newBalance: newOverallAvailableBalance,
			campaignEventId,
		};
	});

	// Disparos de campanha imediatos: publicados depois do commit (best-effort).
	if (result.campaignEventId) await publishPendingCampaignEventsSafely({ organizationId: input.orgId, sourceType: "VENDA", sourceId: result.saleId });

	return res.status(201).json({
		data: {
			saleId: result.saleId,
			cashbackAcumulado: result.cashbackAcumulado,
			newBalance: result.newBalance,
		},
		message: "Venda criada com sucesso.",
	});
};

const DeleteSaleInputSchema = z.object({
	id: z.string({ required_error: "ID da venda não informado." }),
});
export type TDeleteSaleInput = z.infer<typeof DeleteSaleInputSchema>;
export type TDeleteSaleOutput = {
	data: {
		deletedSaleId: string;
		cashbackReversal: Awaited<ReturnType<typeof reverseSaleCashback>> | null;
	};
	message: string;
};

async function recalculateClientPurchaseMetadata({ tx, orgId, clientId }: { tx: DBTransaction; orgId: string; clientId: string }) {
	const validSalesWhere = getValidClientSaleWhere({ orgId, clientId });
	const [stats] = await tx
		.select({
			totalCompras: count(sales.id),
			valorTotalCompras: sql<number>`COALESCE(SUM(${sales.valorTotal}), 0)`,
		})
		.from(sales)
		.where(validSalesWhere);
	const firstSale = await tx.query.sales.findFirst({
		where: validSalesWhere,
		columns: { id: true, dataVenda: true },
		orderBy: (fields) => [asc(fields.dataVenda), asc(fields.id)],
	});
	const lastSale = await tx.query.sales.findFirst({
		where: validSalesWhere,
		columns: { id: true, dataVenda: true },
		orderBy: (fields) => [desc(fields.dataVenda), desc(fields.id)],
	});

	await tx
		.update(clients)
		.set({
			primeiraCompraId: firstSale?.id ?? null,
			primeiraCompraData: firstSale?.dataVenda ?? null,
			ultimaCompraId: lastSale?.id ?? null,
			ultimaCompraData: lastSale?.dataVenda ?? null,
			metadataTotalCompras: Number(stats?.totalCompras ?? 0),
			metadataValorTotalCompras: Number(stats?.valorTotalCompras ?? 0),
		})
		.where(and(eq(clients.id, clientId), eq(clients.organizacaoId, orgId)));
}

const deleteSaleRoute: PagesRouteHandler<TDeleteSaleOutput> = async (req, res) => {
	const input = DeleteSaleInputSchema.parse(req.query);
	const sessionUser = await getCurrentSessionUncached();
	if (!sessionUser) throw new createHttpError.Unauthorized("Você precisa estar autenticado para acessar esse recurso.");
	const orgId = sessionUser.membership?.organizacao.id;
	if (!orgId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	if (!sessionUser.membership?.permissoes.vendas.excluir) throw new createHttpError.Forbidden("Você não possui permissão para excluir vendas.");

	const result = await db.transaction(async (tx) => {
		const sale = await tx.query.sales.findFirst({
			where: (fields, { and, eq }) => and(eq(fields.id, input.id), eq(fields.organizacaoId, orgId)),
			with: {
				documentosFiscais: { columns: { id: true } },
				lancamentosContabeis: {
					columns: { id: true, origemTipo: true },
					with: {
						transacoesFinanceiras: {
							columns: {
								id: true,
								metodo: true,
								tipo: true,
								valor: true,
								dataEfetivacao: true,
								sessaoVendaId: true,
								provedorReferencia: true,
								provedorStatus: true,
								contaFinanceiraId: true,
							},
						},
					},
				},
				movimentacoesEstoque: { columns: { id: true } },
				itens: {
					columns: {
						id: true,
						quantidadeReservada: true,
						quantidadeSeparada: true,
						quantidadeEntregue: true,
						quantidadeCancelada: true,
					},
				},
			},
		});

		if (!sale) throw new createHttpError.NotFound("Venda não encontrada.");
		if (sale.processamentoOrigem !== "INTERNO") {
			throw new createHttpError.BadRequest("Somente vendas de origem interna podem ser excluídas.");
		}
		if (sale.statusVenda === "CONFIRMADA") {
			throw new createHttpError.BadRequest("Vendas confirmadas devem ser canceladas pelo fluxo de cancelamento, não excluídas.");
		}
		if (sale.documentosFiscais.length > 0) {
			throw new createHttpError.BadRequest("Não é possível excluir venda com documento fiscal vinculado.");
		}
		// Venda de conta com recebimentos parciais (mesmo todos estornados): excluir apagaria o
		// lançamento e, em cascata, a trilha dos parciais que o cancelamento da conta preserva.
		const [tabPaymentRow] = await tx
			.select({ id: tabPayments.id })
			.from(tabPayments)
			.where(and(eq(tabPayments.vendaId, sale.id), eq(tabPayments.organizacaoId, orgId)))
			.limit(1);
		if (tabPaymentRow) {
			throw new createHttpError.BadRequest("A venda possui recebimentos parciais registrados na conta e não pode ser excluída.");
		}
		const saleTransactions = sale.lancamentosContabeis.flatMap((entry) => entry.transacoesFinanceiras);
		if (sale.lancamentosContabeis.length > 0) {
			// A exclusão de movimentos de caixa exige recalcular o snapshot da sessão na mesma transação.
			const entriesCanBeDeleted =
				sale.statusVenda === "CANCELADA" &&
				sale.lancamentosContabeis.every(
					(entry) =>
						(entry.origemTipo === "VENDA" || entry.origemTipo === "ESTORNO") &&
						entry.transacoesFinanceiras.every(
							(transaction) =>
								!transaction.provedorReferencia &&
								(!transaction.provedorStatus || ["CANCELADO", "ESTORNADO"].includes(transaction.provedorStatus)) &&
								(!transaction.contaFinanceiraId || !!transaction.sessaoVendaId) &&
								(transaction.dataEfetivacao
									? transaction.provedorStatus === "ESTORNADO"
									: !transaction.sessaoVendaId || ["CANCELADO", "ESTORNADO"].includes(transaction.provedorStatus ?? "")) &&
								(transaction.sessaoVendaId
									? transaction.sessaoVendaId === sale.sessaoVendaId && transaction.metodo === "DINHEIRO"
									: !transaction.dataEfetivacao),
						),
				);
			if (!entriesCanBeDeleted) {
				throw new createHttpError.BadRequest("Não é possível excluir venda com movimentação financeira ou lançamento contábil externo vinculado.");
			}
			const entryIds = sale.lancamentosContabeis.map((entry) => entry.id);
			const linkedFiscalDocuments = await tx
				.select({ id: fiscalOutboundDocuments.id })
				.from(fiscalOutboundDocuments)
				.where(inArray(fiscalOutboundDocuments.lancamentoContabilId, entryIds))
				.limit(1);
			const linkedPurchases = await tx.select({ id: purchases.id }).from(purchases).where(inArray(purchases.lancamentoContabilId, entryIds)).limit(1);
			const linkedRecurringRules = await tx
				.select({ id: financialRecurringRules.id })
				.from(financialRecurringRules)
				.where(inArray(financialRecurringRules.lancamentoContabilOrigemId, entryIds))
				.limit(1);
			if (linkedFiscalDocuments.length || linkedPurchases.length || linkedRecurringRules.length) {
				throw new createHttpError.BadRequest("Não é possível excluir venda com documento, compra ou recorrência vinculada ao lançamento contábil.");
			}
			const accountIds = [...new Set(saleTransactions.map((transaction) => transaction.contaFinanceiraId).filter((id): id is string => !!id))];
			if (accountIds.length > 0) {
				const accounts = await tx
					.select({ id: financialAccounts.id, tipo: financialAccounts.tipo })
					.from(financialAccounts)
					.where(and(inArray(financialAccounts.id, accountIds), eq(financialAccounts.organizacaoId, orgId)));
				if (accounts.length !== accountIds.length || accounts.some((account) => account.tipo !== "CAIXA")) {
					throw new createHttpError.BadRequest("Não é possível excluir venda com conta financeira externa vinculada.");
				}
			}
			if (saleTransactions.length > 0) {
				const bankMatches = await tx
					.select({ id: financialReconciliationMatches.id })
					.from(financialReconciliationMatches)
					.where(
						inArray(
							financialReconciliationMatches.transacaoFinanceiraId,
							saleTransactions.map((transaction) => transaction.id),
						),
					)
					.limit(1);
				if (bankMatches.length > 0) throw new createHttpError.BadRequest("Não é possível excluir venda com conciliação bancária vinculada.");
			}
		}
		if (sale.movimentacoesEstoque.length > 0) {
			throw new createHttpError.BadRequest("Não é possível excluir venda com movimentação de estoque vinculada.");
		}
		const hasOperationalItemProgress = sale.itens.some(
			(item) => item.quantidadeReservada > 0 || item.quantidadeSeparada > 0 || item.quantidadeEntregue > 0 || item.quantidadeCancelada > 0,
		);
		if (hasOperationalItemProgress) {
			throw new createHttpError.BadRequest("Não é possível excluir venda com itens em atendimento.");
		}

		const cashbackReversal = sale.clienteId
			? await reverseSaleCashback({
					tx,
					saleId: sale.id,
					clientId: sale.clienteId,
					organizationId: orgId,
					reason: "VENDA_EXCLUIDA",
					mode: "delete",
				})
			: null;
		console.log("[INFO] Cashback effects on sale deletion:", cashbackReversal);

		console.log("[INFO] Deleting sale:", sale.id);
		if (sale.lancamentosContabeis.length > 0) {
			await tx.delete(accountingEntries).where(
				and(
					inArray(
						accountingEntries.id,
						sale.lancamentosContabeis.map((entry) => entry.id),
					),
					eq(accountingEntries.organizacaoId, orgId),
				),
			);
		}
		const deletedSale = await tx
			.delete(sales)
			.where(and(eq(sales.id, sale.id), eq(sales.organizacaoId, orgId)))
			.returning({ id: sales.id });
		if (!deletedSale[0]) throw new createHttpError.InternalServerError("Erro ao excluir venda.");
		console.log("[INFO] Sale deleted:", deletedSale[0].id);
		if (sale.sessaoVendaId && saleTransactions.some((transaction) => transaction.sessaoVendaId === sale.sessaoVendaId)) {
			await recalculateSessionAfterSaleDeletion({
				tx,
				orgId,
				sessionId: sale.sessaoVendaId,
				saleId: sale.id,
				authorId: sessionUser.user.id,
				removedTransactions: saleTransactions.filter((transaction) => transaction.sessaoVendaId === sale.sessaoVendaId),
			});
		}
		try {
			if (sale.clienteId) {
				console.log("[INFO] Recalculating client purchase metadata:", sale.clienteId);
				await recalculateClientPurchaseMetadata({ tx, orgId, clientId: sale.clienteId });
			}
		} catch (error) {
			console.error("[ERROR] Error recalculating client purchase metadata:", error);
		}

		return {
			deletedSaleId: deletedSale[0].id,
			cashbackReversal,
		};
	});

	return res.status(200).json({
		data: result,
		message: "Venda excluída com sucesso.",
	});
};

const routeHandlers = {
	GET: getSalesRoute,
	POST: createSaleRoute,
	DELETE: deleteSaleRoute,
} satisfies Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", PagesRouteHandler<any>>>;

export const GET = appApiHandler({
	GET: (request) => runPagesRouteHandler({ request, handler: routeHandlers.GET! }),
});
export const POST = appApiHandler({
	POST: (request) => runPagesRouteHandler({ request, handler: routeHandlers.POST! }),
});
export const DELETE = appApiHandler({
	DELETE: (request) => runPagesRouteHandler({ request, handler: routeHandlers.DELETE! }),
});
