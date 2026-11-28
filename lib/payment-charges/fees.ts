import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/services/drizzle";
import { accountingEntries, financialTransactions, paymentChargeOrders, paymentCharges } from "@/services/drizzle/schema";
import { resolveAccountingDefaultAccountIds } from "@/lib/finances/resolve-accounting-default-accounts";
import { writeDefaultAccountingEntryLines } from "@/lib/finances/accounting-entry-lines";
import { normalizeFinancialTransactionValue } from "@/lib/finances/financial-transaction-value";
import { loadPaymentChargeOrder } from "./register";
import { findPaidPaymentChargeOrder } from "./paid-order";

export const FEES_UNAVAILABLE_ERROR = "TAXAS_INDISPONIVEIS";
const FEES_GIVE_UP_MS = 7 * 86_400_000;

/** Next fee query: a quarter of the payment's age, between 5 minutes and 6 hours; none after 7 days. */
export function resolveFeesRetry(paidAt: Date, now = new Date()) {
	const age = Math.max(0, now.getTime() - paidAt.getTime());
	if (age > FEES_GIVE_UP_MS) return { nextAt: null };
	return { nextAt: new Date(now.getTime() + Math.min(6 * 3_600_000, Math.max(5 * 60_000, age / 4))) };
}

export async function fetchPaymentChargeFees({ organizationId, orderId }: { organizationId: string; orderId: string }) {
	const { order, adapter, ref } = await loadPaymentChargeOrder(organizationId, orderId);
	if (!adapter.fetchFees || !["CONSUMIDA", "ESTORNADA"].includes(order.cobranca.status) || order.cobranca.valorTaxasProvedor !== null) return;
	if ((await findPaidPaymentChargeOrder(db, organizationId, order.cobrancaId)).id !== order.id) return;
	const fees = await adapter.fetchFees(ref);
	// Payables can lag behind payment. An empty result is not proof of zero fees, so it is never
	// booked as zero: ask again less often as the payment ages, and stop after a week.
	if (!fees.length) {
		const paidAt = order.cobranca.dataPagamento ?? order.cobranca.dataConsumo ?? order.dataInsercao;
		const schedule = resolveFeesRetry(paidAt);
		await db
			.update(paymentChargeOrders)
			.set({
				proximaSincronizacaoEm: schedule.nextAt,
				erroCodigo: schedule.nextAt ? null : FEES_UNAVAILABLE_ERROR,
				erroMensagem: schedule.nextAt ? null : "O provedor não informou as taxas desta cobrança.",
			})
			.where(eq(paymentChargeOrders.id, order.id));
		return;
	}
	const total = Math.round(fees.reduce((sum, fee) => sum + fee.valor, 0) * 100) / 100;
	if (!Number.isFinite(total) || total < 0) throw new Error("Taxas inválidas retornadas pelo provedor.");
	const dates = fees.map((fee) => fee.dataDisponibilidade?.getTime()).filter((date): date is number => date !== undefined && Number.isFinite(date));
	await db.transaction(async (tx) => {
		const [charge] = await tx
			.select()
			.from(paymentCharges)
			.where(and(eq(paymentCharges.id, order.cobrancaId), eq(paymentCharges.organizacaoId, organizationId)))
			.for("update");
		if (!["CONSUMIDA", "ESTORNADA"].includes(charge.status) || charge.valorTaxasProvedor !== null) return;
		const key = `taxas-cobranca:${charge.id}`;
		const existing = await tx.query.accountingEntries.findFirst({
			where: and(eq(accountingEntries.organizacaoId, organizationId), eq(accountingEntries.chaveIdempotencia, key)),
		});
		if (!existing && total > 0) {
			const { debitAccountId, creditAccountId } = await resolveAccountingDefaultAccountIds({
				trx: tx,
				orgId: organizationId,
				kind: "taxasCobranca",
				autoProvisionFromSeed: true,
			});
			const [entry] = await tx
				.insert(accountingEntries)
				.values({
					organizacaoId: organizationId,
					vendaId: charge.vendaId,
					origemTipo: "VENDA",
					titulo: "Taxas de cobrança",
					idContaDebito: debitAccountId,
					idContaCredito: creditAccountId,
					valor: total,
					dataCompetencia: charge.dataPagamento ?? new Date(),
					chaveIdempotencia: key,
					autorId: null,
				})
				.returning();
			await writeDefaultAccountingEntryLines({
				trx: tx,
				organizationId,
				accountingEntryId: entry.id,
				entryValue: total,
				debitAccountId,
				creditAccountId,
			});
			await tx.insert(financialTransactions).values({
				organizacaoId: organizationId,
				lancamentoContabilId: entry.id,
				contaFinanceiraId: ref.configuracao.contaFinanceiraId,
				titulo: "Taxas de cobrança",
				tipo: "SAIDA",
				...normalizeFinancialTransactionValue({ valor: total }),
				metodo: "OUTRO",
				dataPrevisao: new Date(),
				dataEfetivacao: new Date(),
				efetivacaoOrigem: "INTEGRACAO",
				provedorReferencia: order.provedorPedidoId,
				provedorStatus: "APROVADO",
				autorId: null,
			});
		}
		await tx
			.update(paymentCharges)
			.set({ valorTaxasProvedor: total, dataDisponibilidade: dates.length ? new Date(Math.max(...dates)) : null })
			.where(eq(paymentCharges.id, charge.id));
	});
}
