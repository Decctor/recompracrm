import { cancelExpiredShopOrders } from "@/lib/shop/payment-lifecycle";
import "server-only";
import { and, asc, eq, inArray, isNull, lt, lte, ne, or } from "drizzle-orm";
import { db } from "@/services/drizzle";
import { paymentCharges, paymentChargeOrders, integrations } from "@/services/drizzle/schema";
import { synchronizePaymentChargeOrder } from "./register";
import { consumePaidPaymentCharge } from "./consume";
import { cancelPaymentCharge } from "./cancel";
import { FEES_UNAVAILABLE_ERROR, fetchPaymentChargeFees } from "./fees";
import { ENABLED_PAYMENT_CHARGE_INTEGRATIONS } from "./providers";

/** Bounded batches with expiring leases. No HTTP inside the claim transaction. */
export async function processPaymentCharges() {
	const now = new Date();
	const orders = await db.transaction(async (tx) => {
		const rows = await tx
			.select({ order: paymentChargeOrders })
			.from(paymentChargeOrders)
			.innerJoin(integrations, eq(integrations.id, paymentChargeOrders.integracaoId))
			.innerJoin(paymentCharges, eq(paymentCharges.id, paymentChargeOrders.cobrancaId))
			.where(
				and(
					inArray(integrations.tipo, ENABLED_PAYMENT_CHARGE_INTEGRATIONS),
					or(
						inArray(paymentChargeOrders.status, ["PENDENTE_REGISTRO", "REGISTRADO"]),
						// A refund that gave up waits for a person (admin "Cobranças" → tentar de novo).
						and(
							eq(paymentChargeOrders.status, "ESTORNO_SOLICITADO"),
							or(isNull(paymentChargeOrders.erroCodigo), ne(paymentChargeOrders.erroCodigo, "ESTORNO_FALHOU")),
						),
						and(
							inArray(paymentChargeOrders.status, ["PAGO", "ESTORNADO"]),
							inArray(paymentCharges.status, ["CONSUMIDA", "ESTORNADA"]),
							isNull(paymentCharges.valorTaxasProvedor),
							// Fees the provider never reported stop being polled (admin shows them).
							or(isNull(paymentChargeOrders.erroCodigo), ne(paymentChargeOrders.erroCodigo, FEES_UNAVAILABLE_ERROR)),
						),
					),
					or(isNull(paymentChargeOrders.proximaSincronizacaoEm), lte(paymentChargeOrders.proximaSincronizacaoEm, now)),
					or(isNull(paymentChargeOrders.bloqueadoEm), lt(paymentChargeOrders.bloqueadoEm, new Date(Date.now() - 5 * 60_000))),
				),
			)
			.orderBy(asc(paymentChargeOrders.proximaSincronizacaoEm), asc(paymentChargeOrders.dataInsercao))
			.limit(30)
			.for("update", { of: paymentChargeOrders, skipLocked: true });
		for (const { order } of rows)
			await tx
				.update(paymentChargeOrders)
				.set({ bloqueadoEm: now, proximaSincronizacaoEm: new Date(Date.now() + 5 * 60_000) })
				.where(eq(paymentChargeOrders.id, order.id));
		return rows.map(({ order }) => order);
	});
	let failed = 0;
	for (const order of orders) {
		try {
			const charge = await db.query.paymentCharges.findFirst({ where: eq(paymentCharges.id, order.cobrancaId) });
			if (charge?.dataExpiracao && charge.dataExpiracao <= now && charge.status === "ABERTA") {
				await db.update(paymentChargeOrders).set({ bloqueadoEm: null }).where(eq(paymentChargeOrders.id, order.id));
				await cancelPaymentCharge({ organizationId: order.organizacaoId, chargeId: charge.id, authorId: null, expired: true });
			} else if (["PAGO", "ESTORNADO"].includes(order.status) && charge && ["CONSUMIDA", "ESTORNADA"].includes(charge.status))
				await fetchPaymentChargeFees({ organizationId: order.organizacaoId, orderId: order.id });
			else await synchronizePaymentChargeOrder(order.organizacaoId, order.id);
		} catch {
			failed++;
		} finally {
			await db.update(paymentChargeOrders).set({ bloqueadoEm: null }).where(eq(paymentChargeOrders.id, order.id));
		}
	}
	const charges = await db.query.paymentCharges.findMany({
		where: or(eq(paymentCharges.status, "PAGA"), and(eq(paymentCharges.status, "ABERTA"), lte(paymentCharges.dataExpiracao, now))),
		limit: 30,
		orderBy: asc(paymentCharges.dataAtualizacao),
	});
	for (const charge of charges) {
		try {
			if (charge.status === "PAGA") await consumePaidPaymentCharge({ organizationId: charge.organizacaoId, chargeId: charge.id });
			else await cancelPaymentCharge({ organizationId: charge.organizacaoId, chargeId: charge.id, authorId: null, expired: true });
		} catch {
			failed++;
			await db.update(paymentCharges).set({ dataAtualizacao: new Date() }).where(eq(paymentCharges.id, charge.id));
		}
	}
	const expiredShopOrders = await cancelExpiredShopOrders();
	return { processados: orders.length + charges.length + expiredShopOrders.processed, falhas: failed + expiredShopOrders.failed };
}
