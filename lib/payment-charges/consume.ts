import "server-only";
import { and, eq, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import { db } from "@/services/drizzle";
import { paymentCharges, paymentChargeEvents } from "@/services/drizzle/schema";
import { settleSalePendingTransaction } from "@/lib/finances/settle-sale-pending-transaction";
import { runSaleSettlementEffects } from "@/lib/finances/run-sale-settlement-effects";
import { findPaidPaymentChargeOrder } from "./paid-order";

export async function consumePaidPaymentCharge({ organizationId, chargeId }: { organizationId: string; chargeId: string }) {
	const result = await db.transaction(async (tx) => {
		const [charge] = await tx
			.select()
			.from(paymentCharges)
			.where(and(eq(paymentCharges.id, chargeId), eq(paymentCharges.organizacaoId, organizationId)))
			.for("update");
		if (!charge) throw new createHttpError.NotFound("Cobrança não encontrada.");
		if (charge.status === "CONSUMIDA") return { saleId: charge.vendaId, alreadyConsumed: true };
		if (charge.status !== "PAGA" || !charge.transacaoFinanceiraId || !charge.metodoPago)
			throw new createHttpError.Conflict("Cobrança indisponível para consumo.");
		const order = await findPaidPaymentChargeOrder(tx, organizationId, charge.id);
		if (order.status !== "PAGO" || !order.provedorPedidoId) throw new createHttpError.Conflict("Registro pago não localizado.");
		await settleSalePendingTransaction({
			tx,
			organizationId,
			transactionId: charge.transacaoFinanceiraId,
			expected: { valor: charge.valor, metodos: charge.metodosAceitos },
			settlement: { metodo: charge.metodoPago, provedorReferencia: order.provedorPedidoId, autorId: charge.autorId },
			executor: { cobrancaId: charge.id },
		});
		const [updated] = await tx
			.update(paymentCharges)
			.set({ status: "CONSUMIDA", dataConsumo: new Date(), versao: sql`${paymentCharges.versao} + 1` })
			.where(and(eq(paymentCharges.id, charge.id), eq(paymentCharges.versao, charge.versao)))
			.returning({ id: paymentCharges.id });
		if (!updated) throw new createHttpError.Conflict("Cobrança alterada concorrentemente.");
		await tx.insert(paymentChargeEvents).values({
			organizacaoId: organizationId,
			cobrancaId: charge.id,
			registroId: order.id,
			origem: "BACKEND",
			tipo: "CONSUMO",
			statusAnterior: "PAGA",
			statusPosterior: "CONSUMIDA",
		});
		return { saleId: charge.vendaId, alreadyConsumed: false };
	});
	if (!result.alreadyConsumed) await runSaleSettlementEffects({ organizationId, saleId: result.saleId });
	return result;
}
