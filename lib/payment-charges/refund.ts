import "server-only";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import type { DBTransaction } from "@/services/drizzle";
import {
	accountingEntries,
	financialTransactions,
	paymentChargeOrders,
	paymentChargeEvents,
	type TPaymentChargeEntity,
} from "@/services/drizzle/schema";
import { normalizeFinancialTransactionValue } from "@/lib/finances/financial-transaction-value";
import { loadChargeIntegration } from "./create";
import { getPaymentChargeProvider } from "./providers";
import { findPaidPaymentChargeOrder } from "./paid-order";

/** Same transaction as CONSUMIDA -> ESTORNADA; charge lock gives idempotency for the cash outflow. */
export async function recordPaymentChargeRefund(tx: DBTransaction, charge: TPaymentChargeEntity) {
	if (!charge.transacaoFinanceiraId) throw new Error("Transação do estorno não encontrada.");
	const original = await tx.query.financialTransactions.findFirst({ where: eq(financialTransactions.id, charge.transacaoFinanceiraId) });
	const reversal = await tx.query.accountingEntries.findFirst({
		where: and(
			eq(accountingEntries.organizacaoId, charge.organizacaoId),
			eq(accountingEntries.vendaId, charge.vendaId),
			eq(accountingEntries.origemTipo, "ESTORNO"),
		),
	});
	if (!original || !reversal) throw new Error("Cancele a venda antes de contabilizar o estorno remoto.");
	await tx.insert(financialTransactions).values({
		organizacaoId: charge.organizacaoId,
		lancamentoContabilId: reversal.id,
		contaFinanceiraId: original.contaFinanceiraId,
		titulo: "Devolução de cobrança remota",
		tipo: "SAIDA",
		...normalizeFinancialTransactionValue({ valor: charge.valor }),
		metodo: charge.metodoPago ?? original.metodo,
		dataPrevisao: new Date(),
		dataEfetivacao: new Date(),
		efetivacaoOrigem: "INTEGRACAO",
		provedorReferencia: original.provedorReferencia,
		provedorStatus: "APROVADO",
		autorId: null,
	});
}

export async function recordRefundRequestInTransaction(tx: DBTransaction, charge: TPaymentChargeEntity, authorId: string | null) {
	const { integration } = await loadChargeIntegration(tx, charge.organizacaoId, charge.integracaoId, false);
	if (!getPaymentChargeProvider(integration.tipo as "PAGARME" | "BRADESCO_COBRANCA").capabilities.estorno)
		throw new createHttpError.Conflict("Este provedor não permite estorno integrado. Concilie a devolução antes de cancelar.");
	const paidOrder = await findPaidPaymentChargeOrder(tx, charge.organizacaoId, charge.id);
	await tx
		.update(paymentChargeOrders)
		.set({ status: "ESTORNO_SOLICITADO", proximaSincronizacaoEm: new Date() })
		.where(and(eq(paymentChargeOrders.id, paidOrder.id), eq(paymentChargeOrders.status, "PAGO")));
	await tx.insert(paymentChargeEvents).values({
		organizacaoId: charge.organizacaoId,
		cobrancaId: charge.id,
		origem: "BACKEND",
		tipo: "ESTORNO_SOLICITADO",
		statusAnterior: charge.status,
		statusPosterior: charge.status,
		usuarioId: authorId,
	});
}
