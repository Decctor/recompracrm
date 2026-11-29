import "server-only";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import type { DBTransaction } from "@/services/drizzle";
import {
	accountingEntries,
	financialTransactions,
	paymentChargeOrders,
	paymentChargeEvents,
	paymentCharges,
	financialAccounts,
	type TPaymentChargeEntity,
} from "@/services/drizzle/schema";
import { normalizeFinancialTransactionValue } from "@/lib/finances/financial-transaction-value";
import { loadChargeIntegration } from "./create";
import { getPaymentChargeProvider } from "./providers";
import { findPaidPaymentChargeOrder } from "./paid-order";
import type { TManualPaymentChargeRefund } from "@/schemas/payment-charge-refunds";

/** Same transaction as CONSUMIDA -> ESTORNADA; charge lock gives idempotency for the cash outflow. */
export async function recordPaymentChargeRefund(
	tx: DBTransaction,
	charge: TPaymentChargeEntity,
	manual?: TManualPaymentChargeRefund,
	authorId: string | null = null,
) {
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
		contaFinanceiraId: manual?.contaFinanceiraId ?? original.contaFinanceiraId,
		titulo: "Devolução de cobrança remota",
		tipo: "SAIDA",
		...normalizeFinancialTransactionValue({ valor: charge.valor }),
		metodo: manual?.metodo ?? charge.metodoPago ?? original.metodo,
		dataPrevisao: new Date(),
		dataEfetivacao: new Date(),
		efetivacaoOrigem: manual ? "MANUAL" : "INTEGRACAO",
		efetivacaoAutorId: manual ? authorId : null,
		provedorReferencia: original.provedorReferencia,
		provedorStatus: "APROVADO",
		autorId: manual ? authorId : null,
	});
}

/** Caller holds charge lock and has created sale reversal in this same transaction. */
export async function recordManualPaymentChargeRefund(
	tx: DBTransaction,
	charge: TPaymentChargeEntity,
	manual: TManualPaymentChargeRefund,
	authorId: string | null,
) {
	const bank = await tx.query.financialAccounts.findFirst({
		where: and(
			eq(financialAccounts.id, manual.contaFinanceiraId),
			eq(financialAccounts.organizacaoId, charge.organizacaoId),
			eq(financialAccounts.ativo, true),
		),
	});
	if (!bank || bank.chaveSistema) throw new createHttpError.BadRequest("Selecione uma conta ativa da empresa para a devolução manual.");
	if (charge.status !== "CONSUMIDA" || manual.cobrancaId !== charge.id)
		throw new createHttpError.Conflict("Cobrança indisponível para devolução manual.");
	const { integration } = await loadChargeIntegration(tx, charge.organizacaoId, charge.integracaoId, false);
	if (getPaymentChargeProvider(integration.tipo as "PAGARME" | "BRADESCO_COBRANCA" | "STRIPE_CONNECT" | "ASAAS").capabilities.estorno)
		throw new createHttpError.BadRequest("Esta cobrança usa estorno integrado.");
	await recordPaymentChargeRefund(tx, charge, manual, authorId);
	const order = await findPaidPaymentChargeOrder(tx, charge.organizacaoId, charge.id);
	await tx.update(paymentChargeOrders).set({ status: "ESTORNADO" }).where(eq(paymentChargeOrders.id, order.id));
	await tx.update(paymentCharges).set({ status: "ESTORNADA" }).where(eq(paymentCharges.id, charge.id));
	await tx.insert(paymentChargeEvents).values({
		organizacaoId: charge.organizacaoId,
		cobrancaId: charge.id,
		registroId: order.id,
		origem: "USUARIO",
		tipo: "DEVOLUCAO_MANUAL",
		statusAnterior: "CONSUMIDA",
		statusPosterior: "ESTORNADA",
		descricao: manual.comprovante,
		usuarioId: authorId,
	});
}

export async function recordRefundRequestInTransaction(tx: DBTransaction, charge: TPaymentChargeEntity, authorId: string | null) {
	const { integration } = await loadChargeIntegration(tx, charge.organizacaoId, charge.integracaoId, false);
	if (!getPaymentChargeProvider(integration.tipo as "PAGARME" | "BRADESCO_COBRANCA" | "STRIPE_CONNECT" | "ASAAS").capabilities.estorno)
		throw new createHttpError.Conflict("Este provedor não permite estorno integrado. Concilie a devolução antes de cancelar.");
	const paidOrder = await findPaidPaymentChargeOrder(tx, charge.organizacaoId, charge.id);
	await tx
		.update(paymentChargeOrders)
		.set({ status: "ESTORNO_SOLICITADO", proximaSincronizacaoEm: new Date(), tentativasSincronizacao: 0, erroCodigo: null, erroMensagem: null })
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
