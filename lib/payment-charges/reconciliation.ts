import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import createHttpError from "http-errors";
import { db } from "@/services/drizzle";
import { paymentCharges, paymentChargeOrders, integrations } from "@/services/drizzle/schema";
import { lookupPaymentChargeOrder, synchronizePaymentChargeOrder } from "./register";
import { consumePaidPaymentCharge } from "./consume";

/** Must run before reconciliation's financial transaction, never HTTP under a DB lock. */
export async function reconcileBradescoPaymentCharge(organizationId: string, transactionId: string) {
	const charge = await db.query.paymentCharges.findFirst({
		where: and(
			eq(paymentCharges.organizacaoId, organizationId),
			eq(paymentCharges.transacaoFinanceiraId, transactionId),
			inArray(paymentCharges.status, ["ABERTA", "PAGA", "INCERTA", "CONSUMIDA"]),
		),
	});
	if (!charge) return false;
	const integration = await db.query.integrations.findFirst({ where: eq(integrations.id, charge.integracaoId) });
	if (integration?.tipo !== "BRADESCO_COBRANCA") return false;
	if (charge.status === "CONSUMIDA") return true;
	if (charge.status === "PAGA") await consumePaidPaymentCharge({ organizationId, chargeId: charge.id });
	else {
		const order = await db.query.paymentChargeOrders.findFirst({
			where: and(eq(paymentChargeOrders.cobrancaId, charge.id), inArray(paymentChargeOrders.status, ["PENDENTE_REGISTRO", "REGISTRADO", "PAGO"])),
		});
		// Reconciliation checks the bank; it never registers a título that is still pending.
		if (order?.status === "PENDENTE_REGISTRO") await lookupPaymentChargeOrder(organizationId, order.id, "CONCILIACAO");
		else if (order) await synchronizePaymentChargeOrder(organizationId, order.id);
	}
	const current = await db.query.paymentCharges.findFirst({ where: eq(paymentCharges.id, charge.id) });
	if (current?.status !== "CONSUMIDA")
		throw new createHttpError.Conflict(
			"O Bradesco ainda não confirmou o pagamento deste título. Aguarde a confirmação no banco; a pendência não foi efetivada pelo extrato.",
		);
	return true;
}
