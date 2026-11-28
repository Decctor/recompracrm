import { runSaleSettlementEffects } from "@/lib/finances/run-sale-settlement-effects";
import { SaleSettlementError, settleSalePendingTransaction } from "@/lib/finances/settle-sale-pending-transaction";
import { db } from "@/services/drizzle";
import { paymentAttemptEvents, paymentAttempts } from "@/services/drizzle/schema";
import { and, eq, sql } from "drizzle-orm";
import { PaymentTerminalError } from "./errors";
import { recordPaymentAttemptEvent } from "./events";

export type TConsumeApprovedPaymentAttemptParams = {
	organizationId: string;
	paymentAttemptId: string;
	principalId?: string | null;
	actorUserId?: string | null;
};

export type TConsumeApprovedPaymentAttemptResult = {
	attemptId: string;
	saleId: string;
	financialTransactionId: string;
	alreadyConsumed: boolean;
};

// Consumo = efetivação da transação financeira pendente vinculada, na MESMA transação PostgreSQL
// que marca a tentativa como CONSUMIDA (docs/03 "Consumo", docs/05 "Ordem transacional" §2).
// Bloqueia a tentativa (FOR UPDATE), relê a transação, valida valor/método/vínculo, seta
// `dataEfetivacao` + referências do provedor e grava o evento. Falhar aqui preserva a aprovação:
// a tentativa continua APROVADA_EFETIVACAO_PENDENTE e qualquer consulta/outcome repetido retoma.
// Nenhum rollback PostgreSQL desfaz a adquirente.
export async function consumeApprovedPaymentAttempt(params: TConsumeApprovedPaymentAttemptParams): Promise<TConsumeApprovedPaymentAttemptResult> {
	const { organizationId, paymentAttemptId } = params;

	const result = await db.transaction(async (tx) => {
		const [attempt] = await tx
			.select()
			.from(paymentAttempts)
			.where(and(eq(paymentAttempts.id, paymentAttemptId), eq(paymentAttempts.organizacaoId, organizationId)))
			.for("update");
		if (!attempt)
			throw new PaymentTerminalError(404, "PAYMENT_ATTEMPT_NOT_FOUND", "Tentativa de pagamento não encontrada.", { attemptId: paymentAttemptId });

		if (attempt.status === "CONSUMIDA") {
			return { attemptId: attempt.id, saleId: attempt.vendaId, financialTransactionId: attempt.transacaoFinanceiraId ?? "", alreadyConsumed: true };
		}
		if (attempt.status !== "APROVADA_EFETIVACAO_PENDENTE") {
			throw new PaymentTerminalError(409, "PAYMENT_ATTEMPT_INVALID_TRANSITION", "Somente tentativas aprovadas podem ser consumidas.", {
				attemptId: attempt.id,
			});
		}

		if (!attempt.transacaoFinanceiraId) {
			throw new PaymentTerminalError(
				409,
				"PAYMENT_ATTEMPT_INVALID_TRANSITION",
				"A tentativa aprovada perdeu o vínculo com a transação financeira. Conciliação manual necessária.",
				{
					attemptId: attempt.id,
				},
			);
		}
		const settlementAuthorId =
			params.actorUserId ??
			(
				await tx
					.select({ usuarioId: paymentAttemptEvents.usuarioId })
					.from(paymentAttemptEvents)
					.where(and(eq(paymentAttemptEvents.tentativaId, attempt.id), eq(paymentAttemptEvents.tipo, "CRIACAO")))
					.limit(1)
			)[0]?.usuarioId ??
			null;
		const transaction = await settleSalePendingTransaction({
			tx,
			organizationId,
			transactionId: attempt.transacaoFinanceiraId,
			expected: { valor: attempt.valor, metodos: [attempt.metodo] },
			settlement: { metodo: attempt.metodo, provedorReferencia: attempt.atkProvedor ?? attempt.itkProvedor ?? null, autorId: settlementAuthorId },
			executor: { tentativaPagamentoId: attempt.id },
		}).catch((error: unknown) => {
			if (error instanceof SaleSettlementError)
				throw new PaymentTerminalError(
					error.status,
					error.code === "RESULT_MISMATCH" ? "PAYMENT_RESULT_MISMATCH" : "PAYMENT_ATTEMPT_INVALID_TRANSITION",
					error.message,
					{ attemptId: attempt.id },
				);
			throw error;
		});
		const now = new Date();

		const [consumed] = await tx
			.update(paymentAttempts)
			.set({ status: "CONSUMIDA", dataConsumo: now, dataConclusao: attempt.dataConclusao ?? now, versao: sql`${paymentAttempts.versao} + 1` })
			.where(and(eq(paymentAttempts.id, attempt.id), eq(paymentAttempts.versao, attempt.versao)))
			.returning({ id: paymentAttempts.id });
		if (!consumed) {
			throw new PaymentTerminalError(409, "PAYMENT_ATTEMPT_INVALID_TRANSITION", "A tentativa foi alterada concorrentemente.", { attemptId: attempt.id });
		}

		await recordPaymentAttemptEvent({
			tx,
			organizationId,
			attemptId: attempt.id,
			origem: "BACKEND",
			tipo: "CONSUMO",
			statusAnterior: "APROVADA_EFETIVACAO_PENDENTE",
			statusPosterior: "CONSUMIDA",
			principalId: params.principalId ?? null,
			usuarioId: params.actorUserId ?? null,
			descricao: `Transação financeira ${transaction.id} efetivada.`,
		});

		return { attemptId: attempt.id, saleId: attempt.vendaId, financialTransactionId: transaction.id, alreadyConsumed: false };
	});

	// Efeitos pós-commit, idênticos aos da efetivação manual (lib/finances/effect-financial-transaction.ts):
	// ambos são idempotentes e nunca podem derrubar o consumo já persistido.
	if (!result.alreadyConsumed) await runSaleSettlementEffects({ organizationId, saleId: result.saleId });

	return result;
}
