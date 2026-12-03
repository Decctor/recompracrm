import { computeSessionExpectedByMethod } from "@/lib/sales-sessions/compute-session-expected-by-method";
import type { DBTransaction } from "@/services/drizzle";
import {
	financialAccounts,
	financialReconciliationMatches,
	financialRecurringRules,
	fiscalOutboundDocuments,
	paymentAttempts,
	paymentCharges,
	purchases,
	salesSessionReconciliations,
	salesSessions,
	tabPayments,
} from "@/services/drizzle/schema";
import { and, eq, inArray } from "drizzle-orm";
import createHttpError from "http-errors";
import {
	isSessionReconciliationConsistent,
	resolveSaleDeletionBlockers,
	resolveSaleDeletionTransactionSituation,
	resolveSessionExpectedDeltaByMethod,
	type TSaleDeletionTransactionSituation,
} from "./sale-deletion-policy";

/**
 * Lê tudo o que decide a exclusão de uma venda e o que ela apaga. A rota de prévia e o DELETE
 * passam por aqui, então o modal mostra exatamente o bloqueio que o DELETE aplicaria.
 */
export async function loadSaleDeletionContext({ tx, orgId, saleId }: { tx: DBTransaction; orgId: string; saleId: string }) {
	const sale = await tx.query.sales.findFirst({
		where: (fields, { and, eq }) => and(eq(fields.id, saleId), eq(fields.organizacaoId, orgId)),
		columns: { id: true, processamentoOrigem: true, statusVenda: true, sessaoVendaId: true, clienteId: true },
		with: {
			cliente: { columns: { nome: true } },
			documentosFiscais: { columns: { id: true } },
			lancamentosContabeis: {
				columns: { id: true, origemTipo: true, anotacoes: true, dataInsercao: true },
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
			movimentacoesEstoque: { columns: { id: true }, limit: 1 },
			itens: {
				columns: { quantidadeReservada: true, quantidadeSeparada: true, quantidadeEntregue: true, quantidadeCancelada: true },
			},
		},
	});
	if (!sale) throw new createHttpError.NotFound("Venda não encontrada.");

	const entryIds = sale.lancamentosContabeis.map((entry) => entry.id);
	const saleTransactions = sale.lancamentosContabeis.flatMap((entry) => entry.transacoesFinanceiras);
	const transactionIds = saleTransactions.map((transaction) => transaction.id);
	const accountIds = [...new Set(saleTransactions.map((transaction) => transaction.contaFinanceiraId).filter((id): id is string => !!id))];

	const [tabPaymentRows, chargeRows, attemptRows, fiscalByEntryRows, purchaseRows, recurringRows, accounts, bankMatchRows] = await Promise.all([
		tx
			.select({ id: tabPayments.id })
			.from(tabPayments)
			.where(and(eq(tabPayments.vendaId, sale.id), eq(tabPayments.organizacaoId, orgId)))
			.limit(1),
		tx
			.select({ id: paymentCharges.id })
			.from(paymentCharges)
			.where(and(eq(paymentCharges.vendaId, sale.id), eq(paymentCharges.organizacaoId, orgId)))
			.limit(1),
		tx
			.select({ id: paymentAttempts.id })
			.from(paymentAttempts)
			.where(and(eq(paymentAttempts.vendaId, sale.id), eq(paymentAttempts.organizacaoId, orgId)))
			.limit(1),
		entryIds.length
			? tx
					.select({ id: fiscalOutboundDocuments.id })
					.from(fiscalOutboundDocuments)
					.where(inArray(fiscalOutboundDocuments.lancamentoContabilId, entryIds))
					.limit(1)
			: [],
		entryIds.length ? tx.select({ id: purchases.id }).from(purchases).where(inArray(purchases.lancamentoContabilId, entryIds)).limit(1) : [],
		entryIds.length
			? tx
					.select({ id: financialRecurringRules.id })
					.from(financialRecurringRules)
					.where(inArray(financialRecurringRules.lancamentoContabilOrigemId, entryIds))
					.limit(1)
			: [],
		accountIds.length
			? tx
					.select({ id: financialAccounts.id, nome: financialAccounts.nome })
					.from(financialAccounts)
					.where(and(inArray(financialAccounts.id, accountIds), eq(financialAccounts.organizacaoId, orgId)))
			: [],
		transactionIds.length
			? tx
					.select({ id: financialReconciliationMatches.id })
					.from(financialReconciliationMatches)
					.where(inArray(financialReconciliationMatches.transacaoFinanceiraId, transactionIds))
					.limit(1)
			: [],
	]);

	// Só os movimentos na sessão da própria venda entram no recálculo; os de outra sessão já bloqueiam.
	const sessionTransactions = sale.sessaoVendaId ? saleTransactions.filter((transaction) => transaction.sessaoVendaId === sale.sessaoVendaId) : [];
	const session =
		sale.sessaoVendaId && sessionTransactions.length > 0
			? await loadSessionDeletionImpact({ tx, orgId, sessionId: sale.sessaoVendaId, removedTransactions: sessionTransactions })
			: null;

	const bloqueios = resolveSaleDeletionBlockers({
		processamentoOrigem: sale.processamentoOrigem,
		statusVenda: sale.statusVenda,
		sessaoVendaId: sale.sessaoVendaId,
		lancamentosContabeis: sale.lancamentosContabeis,
		temDocumentoFiscal: sale.documentosFiscais.length > 0,
		temRecebimentoParcialConta: tabPaymentRows.length > 0,
		temCobrancaIntegrada: chargeRows.length > 0 || attemptRows.length > 0,
		temVinculoNoLancamento: fiscalByEntryRows.length > 0 || purchaseRows.length > 0 || recurringRows.length > 0,
		temContaFinanceiraDesconhecida: accounts.length !== accountIds.length,
		temConciliacaoBancaria: bankMatchRows.length > 0,
		temConferenciaSessaoDivergente: !!session && !session.conferenciaConsistente,
		temMovimentacaoEstoque: sale.movimentacoesEstoque.length > 0,
		temItemEmAtendimento: sale.itens.some(
			(item) => item.quantidadeReservada > 0 || item.quantidadeSeparada > 0 || item.quantidadeEntregue > 0 || item.quantidadeCancelada > 0,
		),
	});

	const accountNameById = new Map(accounts.map((account) => [account.id, account.nome]));
	const reversalEntry = sale.lancamentosContabeis.find((entry) => entry.origemTipo === "ESTORNO") ?? null;

	const preview = {
		podeExcluir: bloqueios.length === 0,
		bloqueios,
		consequencias: {
			recebimentos: saleTransactions.map((transaction) => ({
				id: transaction.id,
				metodo: transaction.metodo,
				tipo: transaction.tipo,
				valor: transaction.valor,
				situacao: resolveSaleDeletionTransactionSituation(transaction) satisfies TSaleDeletionTransactionSituation,
				contaNome: transaction.contaFinanceiraId ? (accountNameById.get(transaction.contaFinanceiraId) ?? null) : null,
				noCaixa: !!transaction.sessaoVendaId,
			})),
			sessao: session ? { dataAbertura: session.dataAbertura, status: session.status, ajustes: session.ajustes } : null,
			cancelamento:
				sale.statusVenda === "CANCELADA" ? { data: reversalEntry?.dataInsercao ?? null, motivo: reversalEntry?.anotacoes?.trim() || null } : null,
			cliente: sale.clienteId ? { nome: sale.cliente?.nome ?? null } : null,
		},
	};

	return { sale, saleTransactions, sessionTransactions, bloqueios, preview };
}
export type TSaleDeletionContext = Awaited<ReturnType<typeof loadSaleDeletionContext>>;
export type TSaleDeletionPreview = TSaleDeletionContext["preview"];

async function loadSessionDeletionImpact({
	tx,
	orgId,
	sessionId,
	removedTransactions,
}: {
	tx: DBTransaction;
	orgId: string;
	sessionId: string;
	removedTransactions: { metodo: string; tipo: string; valor: number }[];
}) {
	const [session] = await tx
		.select({
			status: salesSessions.status,
			dataAbertura: salesSessions.dataAbertura,
			saldoInicial: salesSessions.saldoInicial,
			totalEsperado: salesSessions.totalEsperado,
			diferencaTotal: salesSessions.diferencaTotal,
		})
		.from(salesSessions)
		.where(and(eq(salesSessions.id, sessionId), eq(salesSessions.organizacaoId, orgId)));
	if (!session) throw new createHttpError.NotFound("Sessão de venda não encontrada.");

	const deltas = resolveSessionExpectedDeltaByMethod(removedTransactions);
	// Caixa aberto: nada foi conferido ainda, o esperado só deixa de contar esses movimentos.
	if (session.status === "ABERTA") {
		return {
			status: session.status,
			dataAbertura: session.dataAbertura,
			conferenciaConsistente: true,
			ajustes: deltas.map(({ metodo, delta }) => ({ metodo, delta, esperadoAtual: null, esperadoNovo: null })),
		};
	}

	const [conferencias, esperadoAtual] = await Promise.all([
		tx
			.select({
				metodo: salesSessionReconciliations.metodo,
				valorEsperado: salesSessionReconciliations.valorEsperado,
				diferenca: salesSessionReconciliations.diferenca,
			})
			.from(salesSessionReconciliations)
			.where(and(eq(salesSessionReconciliations.sessaoVendaId, sessionId), eq(salesSessionReconciliations.organizacaoId, orgId))),
		computeSessionExpectedByMethod({ orgId, sessaoVendaId: sessionId, saldoInicial: session.saldoInicial, trx: tx }),
	]);
	const snapshotByMethod = new Map(conferencias.map((row) => [row.metodo as string, row.valorEsperado]));
	return {
		status: session.status,
		dataAbertura: session.dataAbertura,
		conferenciaConsistente: isSessionReconciliationConsistent({
			totalEsperado: session.totalEsperado,
			diferencaTotal: session.diferencaTotal,
			conferencias,
			esperadoAtual,
		}),
		ajustes: deltas.map(({ metodo, delta }) => {
			const current = snapshotByMethod.get(metodo) ?? null;
			return { metodo, delta, esperadoAtual: current, esperadoNovo: current === null ? null : Math.round((current + delta) * 100) / 100 };
		}),
	};
}
