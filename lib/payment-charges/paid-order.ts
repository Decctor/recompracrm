import "server-only";
import { and, asc, eq } from "drizzle-orm";
import type { DBTransaction } from "@/services/drizzle";
import { paymentChargeEvents, paymentChargeOrders } from "@/services/drizzle/schema";

/** The order that first moved ABERTA -> PAGA owns settlement/refund. Other paid orders are excess. */
export async function findPaidPaymentChargeOrder(tx: Pick<DBTransaction, "query">, organizationId: string, chargeId: string) {
	const payment = await tx.query.paymentChargeEvents.findFirst({
		where: and(
			eq(paymentChargeEvents.organizacaoId, organizationId),
			eq(paymentChargeEvents.cobrancaId, chargeId),
			eq(paymentChargeEvents.statusAnterior, "ABERTA"),
			eq(paymentChargeEvents.statusPosterior, "PAGA"),
		),
		orderBy: asc(paymentChargeEvents.dataInsercao),
		columns: { registroId: true },
	});
	if (!payment?.registroId) throw new Error("Registro responsável pelo pagamento não localizado. Conciliação necessária.");
	const order = await tx.query.paymentChargeOrders.findFirst({
		where: and(
			eq(paymentChargeOrders.id, payment.registroId),
			eq(paymentChargeOrders.cobrancaId, chargeId),
			eq(paymentChargeOrders.organizacaoId, organizationId),
		),
	});
	if (!order) throw new Error("Registro responsável pelo pagamento não encontrado.");
	return order;
}
