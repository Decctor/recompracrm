import type { TPaymentMethodEnum } from "@/schemas/enums";
import type { DBTransaction } from "@/services/drizzle";
import { financialTransactions } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";

export class SaleSettlementError extends Error {
	constructor(
		public readonly status: 409 | 422,
		public readonly code: "INVALID_TRANSITION" | "RESULT_MISMATCH",
		message: string,
	) {
		super(message);
	}
}

/** Caller locks its executor first, and commits its consumption in this same transaction. */
export async function settleSalePendingTransaction({
	tx,
	organizationId,
	transactionId,
	expected,
	settlement,
	executor,
}: {
	tx: DBTransaction;
	organizationId: string;
	transactionId: string;
	expected: { valor: number; metodos: TPaymentMethodEnum[] };
	settlement: { metodo: TPaymentMethodEnum; provedorReferencia: string | null; autorId: string | null };
	executor: { tentativaPagamentoId: string; cobrancaId?: never } | { cobrancaId: string; tentativaPagamentoId?: never };
}) {
	const [transaction] = await tx
		.select()
		.from(financialTransactions)
		.where(and(eq(financialTransactions.id, transactionId), eq(financialTransactions.organizacaoId, organizationId)))
		.for("update");
	if (!transaction) throw new SaleSettlementError(409, "INVALID_TRANSITION", "A transação financeira vinculada à cobrança não existe mais.");
	const sameExecutor = executor.tentativaPagamentoId
		? transaction.tentativaPagamentoId === executor.tentativaPagamentoId && !transaction.cobrancaId
		: transaction.cobrancaId === executor.cobrancaId && !transaction.tentativaPagamentoId;
	if (transaction.dataCancelamento || ["CANCELADO", "ESTORNADO"].includes(transaction.provedorStatus ?? "")) {
		throw new SaleSettlementError(409, "INVALID_TRANSITION", "A transação financeira foi cancelada e não pode ser efetivada.");
	}
	if ((transaction.dataEfetivacao || transaction.tentativaPagamentoId || transaction.cobrancaId) && !sameExecutor) {
		throw new SaleSettlementError(409, "INVALID_TRANSITION", "A transação financeira já foi efetivada por outro meio. Conciliação manual necessária.");
	}
	if (
		!Number.isFinite(expected.valor) ||
		Math.abs(transaction.valor - expected.valor) > 0.005 ||
		!expected.metodos.includes(settlement.metodo) ||
		(executor.tentativaPagamentoId && transaction.metodo !== settlement.metodo) ||
		(transaction.metodo !== "A_DEFINIR" && !expected.metodos.includes(transaction.metodo))
	) {
		throw new SaleSettlementError(422, "RESULT_MISMATCH", "Valor ou método da transação pendente divergem da tentativa aprovada.");
	}
	if (!transaction.dataEfetivacao) {
		await tx
			.update(financialTransactions)
			.set({
				dataEfetivacao: new Date(),
				efetivacaoAutorId: settlement.autorId,
				efetivacaoOrigem: "INTEGRACAO",
				provedorReferencia: settlement.provedorReferencia,
				provedorStatus: "APROVADO",
				metodo: transaction.metodo === "A_DEFINIR" ? settlement.metodo : transaction.metodo,
				...executor,
			})
			.where(and(eq(financialTransactions.id, transaction.id), eq(financialTransactions.organizacaoId, organizationId)));
	}
	return { id: transaction.id, alreadySettled: !!transaction.dataEfetivacao };
}
