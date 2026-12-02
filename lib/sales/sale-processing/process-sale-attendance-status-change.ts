import { processSalePreparationTicketAutoPrintIfEligible } from "@/lib/desktop-agent/auto-print";
import { resolveSaleAmountDue } from "@/lib/sales/amount-due";
import { db } from "@/services/drizzle";
import { financialTransactions, saleItems, sales } from "@/services/drizzle/schema";
import type { TOrganizationEntity } from "@/services/drizzle/schema";
import type { TPaymentMethodEnum, TSaleAttendanceStatusEnum } from "@/schemas/enums";
import { and, eq, isNull } from "drizzle-orm";
import createHttpError from "http-errors";
import { attendanceStatusRequiresPhysicalOut, isValidAttendanceTransition } from "./attendance";
import { resolveDeliveryPaymentCoverage } from "@/lib/sales/delivery-payment-coverage";
import { processSaleAutomaticFiscalEmissionIfEligible } from "./process-sale-automatic-fiscal-emission";
import { processSaleCashbackAccumulationIfEligible } from "./process-sale-cashback-accumulation";
import { processStockDeduction } from "./process-stock-deduction";
import { attachSettledReceiptsToSession, lockOpenSalesSessionForReceipt } from "@/lib/sales-sessions/attach-settled-receipts";
import { attendanceStatusValues } from "@/lib/sales/sale-processing/attendance";

type ProcessSaleAttendanceStatusChangeInput = {
	organization: TOrganizationEntity;
	saleId: string;
	targetStatus: TSaleAttendanceStatusEnum;
	/** null = ator de sistema (transições disparadas por ingestão/eventos de integração). */
	authorId: string | null;
	settlePendingPayment?: boolean;
	allowUnpaidDelivery?: boolean;
	paymentMethod?: TPaymentMethodEnum | null;
	financialAccountId?: string | null;
	/** Caixa que recebeu o pagamento da entrega (o dinheiro que o entregador devolve entra nesta gaveta). */
	salesSessionId?: string | null;
	/** Política de canal: desligar baixa de estoque para vendas de integração sem `estoque`. */
	enableStockDeduction?: boolean;
	/** Política de canal: desligar emissão fiscal automática para vendas de integração sem `fiscal`. */
	enableAutomaticFiscalEmission?: boolean;
};

/**
 * Aplica uma transicao de status de atendimento (fulfillment) a uma venda.
 *
 * Responsabilidades:
 * - validar a transicao de `statusAtendimento`;
 * - executar baixa fisica de estoque somente quando a transicao exigir saida fisica (entrega);
 * - evitar baixa duplicada verificando transacoes de estoque ja existentes para a venda;
 * - atualizar quantidades operacionais dos itens quando aplicavel.
 */
export async function processSaleAttendanceStatusChange(input: ProcessSaleAttendanceStatusChangeInput) {
	const sale = await db.query.sales.findFirst({
		where: (fields, { and, eq }) => and(eq(fields.id, input.saleId), eq(fields.organizacaoId, input.organization.id)),
		with: {
			itens: {
				with: {
					adicionais: true,
				},
			},
			lancamentosContabeis: {
				columns: { id: true },
				with: {
					transacoesFinanceiras: true,
				},
			},
		},
	});

	if (!sale) throw new createHttpError.NotFound("Venda nao encontrada.");

	if (sale.statusVenda !== "CONFIRMADA") {
		throw new createHttpError.BadRequest("Somente vendas confirmadas podem ter o atendimento atualizado.");
	}

	const currentStatus = sale.statusAtendimento;
	if (currentStatus === "AGUARDANDO_PAGAMENTO")
		throw new createHttpError.BadRequest("Este pedido aguarda pagamento. Pague ou cancele a venda antes de alterar o atendimento.");
	if (!isValidAttendanceTransition(currentStatus, input.targetStatus)) {
		throw new createHttpError.BadRequest(`Transicao de atendimento invalida: ${currentStatus} -> ${input.targetStatus}.`);
	}

	const requiresPhysicalOut = attendanceStatusRequiresPhysicalOut(input.targetStatus);
	// Fiado em aberto cobre a entrega e nunca é efetivado por ela: sai pelo recebimento de fiado.
	const coverage = requiresPhysicalOut
		? resolveDeliveryPaymentCoverage({
				transactions: sale.lancamentosContabeis.flatMap((entry) => entry.transacoesFinanceiras),
				saleTotal: resolveSaleAmountDue(sale),
			})
		: null;
	const needsSettlement = coverage != null && !coverage.isCovered;
	if (needsSettlement && !input.settlePendingPayment && !input.allowUnpaidDelivery) {
		throw new createHttpError.BadRequest("Confirme o pagamento antes de entregar o pedido.");
	}

	await db.transaction(async (tx) => {
		if (coverage && !coverage.isCovered && input.settlePendingPayment) {
			const pendingTransactions = coverage.transacoesAReceber;

			// A charge still running on the terminal is settled only by its approval.
			const inFlightAttempt =
				pendingTransactions.length === 0
					? null
					: await tx.query.paymentAttempts.findFirst({
							where: (fields, { and, eq, inArray }) =>
								and(
									eq(fields.organizacaoId, input.organization.id),
									inArray(
										fields.transacaoFinanceiraId,
										pendingTransactions.map((transaction) => transaction.id),
									),
									inArray(fields.status, ["CRIADA", "PROCESSANDO"]),
								),
							columns: { id: true },
						});
			if (inFlightAttempt) throw new createHttpError.BadRequest("Confirme a cobrança no terminal integrado antes de efetivar os pagamentos da entrega.");
			if (pendingTransactions.length === 0) throw new createHttpError.BadRequest("Não há pagamento pendente para efetivar.");
			if (!coverage.isCoverableBySettling) throw new createHttpError.BadRequest("Os pagamentos registrados não cobrem o total da venda.");

			// Dinheiro recebido na entrega vai para uma gaveta. Com caixa obrigatório, a gaveta precisa
			// ser dita — a mesma regra do PDV e do recebimento em contas. Um pagamento que já nasceu num
			// caixa (pedido de entrega confirmado no PDV) não pede outro.
			const sessionsConfig = input.organization.configuracao.preferencias.sessoesVenda;
			const settlesUnattachedCash = pendingTransactions.some(
				(transaction) => !transaction.sessaoVendaId && (input.paymentMethod ?? transaction.metodo) === "DINHEIRO",
			);
			if (!input.salesSessionId && settlesUnattachedCash && sessionsConfig?.habilitado && sessionsConfig.obrigatorio) {
				throw new createHttpError.BadRequest("Selecione o caixa que recebeu o dinheiro da entrega.");
			}
			const receivingSession = input.salesSessionId
				? await lockOpenSalesSessionForReceipt(tx, { orgId: input.organization.id, sessionId: input.salesSessionId })
				: null;

			const settledTransactionIds: string[] = [];
			for (const transaction of pendingTransactions) {
				// Só efetiva o que continua pendente: a lista veio de uma leitura sem trava, e um
				// pagamento efetivado nesse meio-tempo mantém a data e a auditoria de quem o efetivou.
				const settled = await tx
					.update(financialTransactions)
					.set({
						dataEfetivacao: new Date(),
						efetivacaoAutorId: input.authorId,
						efetivacaoOrigem: input.authorId ? "MANUAL" : "SISTEMA",
						contaFinanceiraId: input.financialAccountId ?? transaction.contaFinanceiraId,
						metodo: input.paymentMethod ?? transaction.metodo,
						provedorStatus: "APROVADO",
					})
					.where(and(eq(financialTransactions.id, transaction.id), isNull(financialTransactions.dataEfetivacao)))
					.returning({ id: financialTransactions.id });
				settledTransactionIds.push(...settled.map((row) => row.id));
			}

			if (receivingSession) {
				await attachSettledReceiptsToSession(tx, {
					orgId: input.organization.id,
					saleId: input.saleId,
					saleSellerId: sale.vendedorId,
					session: receivingSession,
					transactionIds: settledTransactionIds,
				});
			}
		}

		if (requiresPhysicalOut && input.organization.configuracao.preferencias.rastreamentoEstoque && (input.enableStockDeduction ?? true)) {
			// A deduplicacao (item ja com saida / delta por item) vive dentro de processStockDeduction.
			await processStockDeduction(tx, {
				organizationId: input.organization.id,
				saleId: input.saleId,
				saleItems: sale.itens,
				saleAuthorId: input.authorId,
			});
		}

		await tx.update(sales).set(attendanceStatusValues(input.targetStatus)).where(eq(sales.id, input.saleId));

		// Ao entregar totalmente, registra a quantidade entregue de cada item.
		if (input.targetStatus === "ENTREGUE") {
			for (const item of sale.itens) {
				await tx.update(saleItems).set({ quantidadeEntregue: item.quantidade }).where(eq(saleItems.id, item.id));
			}
		}
	});

	// Entrada em EM_PREPARO por transição manual (NAO_INICIADO -> EM_PREPARO): mesma via de
	// cozinha da confirmação. Pós-commit, nunca lança; a chave por venda absorve repetições.
	if (input.targetStatus === "EM_PREPARO") {
		await processSalePreparationTicketAutoPrintIfEligible({
			organizacaoId: input.organization.id,
			saleId: input.saleId,
			configuracao: input.organization.configuracao,
			solicitadoPorId: input.authorId,
		});
	}

	if (input.targetStatus === "ENTREGUE") {
		await processSaleCashbackAccumulationIfEligible({
			organizationId: input.organization.id,
			saleId: input.saleId,
			authorId: input.authorId,
		});
		if (input.enableAutomaticFiscalEmission ?? true) {
			await processSaleAutomaticFiscalEmissionIfEligible({
				organization: input.organization,
				saleId: input.saleId,
				authorId: input.authorId,
			});
		}
	}

	return {
		saleId: input.saleId,
		statusAtendimentoAnterior: currentStatus,
		statusAtendimento: input.targetStatus,
	};
}
