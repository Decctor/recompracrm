import { attendanceStatusValues } from "@/lib/sales/sale-processing/attendance";
import { runShopOrderReleaseEffects } from "@/lib/shop/payment-lifecycle";
import "server-only";
import { and, eq, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import { db } from "@/services/drizzle";
import { paymentCharges, paymentChargeEvents, sales } from "@/services/drizzle/schema";
import { settleSalePendingTransaction } from "@/lib/finances/settle-sale-pending-transaction";
import { runSaleSettlementEffects } from "@/lib/finances/run-sale-settlement-effects";
import { findPaidPaymentChargeOrder } from "./paid-order";

export async function consumePaidPaymentCharge({ organizationId, chargeId }: { organizationId: string; chargeId: string }) {
	// Immutable routing snapshot only. Shop consumers serialize with commercial cancellation
	// on the sale before taking the existing executor -> transaction locks.
	const routing = await db.query.paymentCharges.findFirst({
		where: and(eq(paymentCharges.id, chargeId), eq(paymentCharges.organizacaoId, organizationId)),
		columns: { vendaId: true, origem: true },
	});
	const result = await db.transaction(async (tx) => {
		let shopSaleIsConfirmed = false;
		let shopSaleIsCancelled = false;
		if (routing?.origem === "LOJA") {
			const [sale] = await tx
				.select({ id: sales.id, statusVenda: sales.statusVenda })
				.from(sales)
				.where(and(eq(sales.id, routing.vendaId), eq(sales.organizacaoId, organizationId)))
				.for("update");
			shopSaleIsConfirmed = sale?.statusVenda === "CONFIRMADA";
			shopSaleIsCancelled = sale?.statusVenda === "CANCELADA";
		}
		const [charge] = await tx
			.select()
			.from(paymentCharges)
			.where(and(eq(paymentCharges.id, chargeId), eq(paymentCharges.organizacaoId, organizationId)))
			.for("update");
		if (!charge) throw new createHttpError.NotFound("Cobrança não encontrada.");
		if (charge.status === "CONSUMIDA") return { saleId: charge.vendaId, alreadyConsumed: true, released: false, conciliation: false };
		// Paid for an order that no longer exists. Retrying can never succeed: the money is the payer's,
		// so the charge goes to conciliation (admin lists INCERTA) for a refund in the portal.
		if (charge.origem === "LOJA" && shopSaleIsCancelled && charge.status === "PAGA") {
			await tx
				.update(paymentCharges)
				.set({ status: "INCERTA", versao: sql`${paymentCharges.versao} + 1` })
				.where(and(eq(paymentCharges.id, charge.id), eq(paymentCharges.versao, charge.versao)));
			await tx.insert(paymentChargeEvents).values({
				organizacaoId: organizationId,
				cobrancaId: charge.id,
				origem: "BACKEND",
				tipo: "PAGAMENTO_APOS_CANCELAMENTO",
				statusAnterior: "PAGA",
				statusPosterior: "INCERTA",
				descricao: "Pagamento recebido para um pedido já cancelado. Devolva pelo portal do provedor.",
			});
			return { saleId: charge.vendaId, alreadyConsumed: false, released: false, conciliation: true };
		}
		if (charge.origem === "LOJA" && !shopSaleIsConfirmed) throw new createHttpError.Conflict("O pedido não está disponível para recebimento.");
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
		let released = false;
		if (charge.origem === "LOJA") {
			const rows = await tx
				.update(sales)
				.set(attendanceStatusValues("NAO_INICIADO"))
				.where(
					and(
						eq(sales.id, charge.vendaId),
						eq(sales.organizacaoId, organizationId),
						eq(sales.statusVenda, "CONFIRMADA"),
						eq(sales.statusAtendimento, "AGUARDANDO_PAGAMENTO"),
					),
				)
				.returning({ id: sales.id });
			released = rows.length > 0;
		}
		return { saleId: charge.vendaId, alreadyConsumed: false, released, conciliation: false };
	});
	if (result.released) await runShopOrderReleaseEffects({ organizationId, saleId: result.saleId });
	if (!result.alreadyConsumed && !result.conciliation) await runSaleSettlementEffects({ organizationId, saleId: result.saleId });
	return result;
}
