import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/services/drizzle";
import { paymentChargeOrders, paymentCharges } from "@/services/drizzle/schema";
import { synchronizePaymentChargeOrder } from "./register";
/** Eager rows already exist at commit; failed immediate work remains available to cron. */
export async function synchronizeSaleBoletoOutbox(organizationId: string, saleId: string) {
	const rows = await db
		.select({ id: paymentChargeOrders.id })
		.from(paymentChargeOrders)
		.innerJoin(paymentCharges, eq(paymentCharges.id, paymentChargeOrders.cobrancaId))
		.where(
			and(eq(paymentCharges.organizacaoId, organizationId), eq(paymentCharges.vendaId, saleId), eq(paymentChargeOrders.status, "PENDENTE_REGISTRO")),
		)
		.limit(20);
	await Promise.allSettled(rows.map((row) => synchronizePaymentChargeOrder(organizationId, row.id)));
}
