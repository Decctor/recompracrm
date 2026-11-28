import { runSaleSettlementEffects } from "./run-sale-settlement-effects";
import type { TFinancialTransactionSettlementOriginEnum, TPaymentMethodEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import { financialTransactions } from "@/services/drizzle/schema";
import { and, eq, isNull } from "drizzle-orm";
import createHttpError from "http-errors";

/**
 * Efetivação de uma transação financeira pendente — service compartilhado entre a rota
 * financial-transactions/effect e a conciliação bancária ("efetivar & conciliar").
 * Mantém os gatilhos pós-efetivação de vendas (cashback e emissão fiscal automática).
 */
export async function effectFinancialTransactionCore({
	transactionId,
	orgId,
	authorId,
	dataEfetivacao,
	contaFinanceiraId,
	metodo,
	origem = "MANUAL",
	cancelledChargeId,
}: {
	transactionId: string;
	orgId: string;
	authorId: string;
	dataEfetivacao?: Date | null;
	contaFinanceiraId?: string | null;
	metodo?: TPaymentMethodEnum | null;
	/** MANUAL no menu de efetivação; CONCILIACAO quando quem confirma é a conciliação bancária. */
	origem?: Extract<TFinancialTransactionSettlementOriginEnum, "MANUAL" | "CONCILIACAO">;
	cancelledChargeId?: string;
}) {
	const result = await db.transaction(async (tx) => {
		// Serialize executor creation/exchange and manual settlement on the pending transaction.
		await tx
			.select({ id: financialTransactions.id })
			.from(financialTransactions)
			.where(and(eq(financialTransactions.id, transactionId), eq(financialTransactions.organizacaoId, orgId)))
			.for("update");
		const transaction = await tx.query.financialTransactions.findFirst({
			where: (fields, { and, eq }) => and(eq(fields.id, transactionId), eq(fields.organizacaoId, orgId)),
			with: {
				lancamentoContabil: {
					columns: { vendaId: true },
				},
			},
		});

		if (!transaction) throw new createHttpError.NotFound("Transação financeira não encontrada.");
		if (transaction.dataEfetivacao) throw new createHttpError.BadRequest("Esta transação já está efetivada.");
		if (transaction.dataCancelamento) throw new createHttpError.BadRequest("Esta transação foi cancelada e não pode ser efetivada.");

		// While the terminal still owns the charge, only its approval settles it. Once the attempt has an
		// outcome, manual settlement stays available: it is the runbook for approvals that failed to
		// consume (lib/payment-attempts/README.md) and the path bank reconciliation uses.
		const inFlightAttempt = await tx.query.paymentAttempts.findFirst({
			where: (fields, { and, eq, inArray }) =>
				and(eq(fields.organizacaoId, orgId), eq(fields.transacaoFinanceiraId, transactionId), inArray(fields.status, ["CRIADA", "PROCESSANDO"])),
			columns: { id: true },
		});
		if (inFlightAttempt) throw new createHttpError.BadRequest("Esta cobrança está em andamento no terminal integrado. Aguarde a aprovação.");

		const liveCharge = await tx.query.paymentCharges.findFirst({
			where: (fields, { and, eq, inArray }) =>
				and(eq(fields.organizacaoId, orgId), eq(fields.transacaoFinanceiraId, transactionId), inArray(fields.status, ["ABERTA", "PAGA", "INCERTA"])),
			columns: { id: true },
		});
		if (liveCharge)
			throw new createHttpError.BadRequest(
				"Esta transação possui uma cobrança remota em aberto. Cancele ou concilie a cobrança antes de receber de outra forma.",
			);

		if (contaFinanceiraId) {
			const account = await tx.query.financialAccounts.findFirst({
				where: (fields, { and, eq }) => and(eq(fields.id, contaFinanceiraId), eq(fields.organizacaoId, orgId), eq(fields.ativo, true)),
				columns: { id: true },
			});

			if (!account) throw new createHttpError.NotFound("Conta financeira não encontrada para esta organização.");
		}

		const effectiveMethod = metodo ?? transaction.metodo;
		const cancelledCharge = cancelledChargeId
			? await tx.query.paymentCharges.findFirst({
					where: (fields, { and, eq }) =>
						and(
							eq(fields.id, cancelledChargeId),
							eq(fields.organizacaoId, orgId),
							eq(fields.transacaoFinanceiraId, transactionId),
							eq(fields.status, "CANCELADA"),
						),
					columns: { id: true },
				})
			: null;
		if (cancelledChargeId && !cancelledCharge) throw new createHttpError.Conflict("Cobrança ainda não cancelada para receber de outra forma.");
		if (!cancelledCharge && transaction.metodo !== "A_DEFINIR" && metodo && metodo !== transaction.metodo) {
			throw new createHttpError.BadRequest(`Somente transações com método "A DEFINIR" podem trocar o método na efetivação.`);
		}

		const [updated] = await tx
			.update(financialTransactions)
			.set({
				dataEfetivacao: dataEfetivacao ?? new Date(),
				efetivacaoAutorId: authorId,
				efetivacaoOrigem: origem,
				contaFinanceiraId: contaFinanceiraId ?? transaction.contaFinanceiraId,
				metodo: effectiveMethod,
				provedorStatus: "APROVADO",
			})
			// `data_efetivacao IS NULL` no próprio UPDATE: a leitura acima não trava a linha, e outra
			// efetivação concorrente (conciliação, recebimento) não pode ter a data e a auditoria sobrescritas.
			.where(
				and(
					eq(financialTransactions.id, transactionId),
					eq(financialTransactions.organizacaoId, orgId),
					isNull(financialTransactions.dataEfetivacao),
					isNull(financialTransactions.dataCancelamento),
				),
			)
			.returning({ id: financialTransactions.id });

		if (!updated) throw new createHttpError.Conflict("Esta transação acabou de ser efetivada por outro caminho. Atualize a tela.");

		return { transactionId: updated.id, saleId: transaction.lancamentoContabil?.vendaId };
	});

	if (result.saleId) await runSaleSettlementEffects({ organizationId: orgId, saleId: result.saleId, authorId });
	return { transactionId: result.transactionId };
}
