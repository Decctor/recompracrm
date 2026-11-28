import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import { db } from "@/services/drizzle";
import { paymentCharges, paymentChargeOrders, paymentChargeEvents } from "@/services/drizzle/schema";
import { loadPaymentChargeOrder } from "./register";
import { observePaymentCharge } from "./observe";

/** Close the local gate before HTTP. A claimed registration must finish/reconcile before cancellation. */
export async function cancelPaymentCharge({
	organizationId,
	chargeId,
	authorId,
	expired = false,
}: {
	organizationId: string;
	chargeId: string;
	authorId: string | null;
	expired?: boolean;
}) {
	const active = await db.transaction(async (tx) => {
		const [charge] = await tx
			.select()
			.from(paymentCharges)
			.where(and(eq(paymentCharges.id, chargeId), eq(paymentCharges.organizacaoId, organizationId)))
			.for("update");
		if (!charge) throw new createHttpError.NotFound("Cobrança não encontrada.");
		if (["CANCELADA", "EXPIRADA"].includes(charge.status)) return null;
		if (charge.status !== "ABERTA") throw new createHttpError.Conflict("Concilie ou consuma o pagamento antes de cancelar a cobrança.");
		const order = await tx.query.paymentChargeOrders.findFirst({
			where: and(eq(paymentChargeOrders.cobrancaId, charge.id), inArray(paymentChargeOrders.status, ["PENDENTE_REGISTRO", "REGISTRADO"])),
		});
		if (order?.bloqueadoEm && order.bloqueadoEm > new Date(Date.now() - 5 * 60_000))
			throw new createHttpError.Conflict("Registro em processamento. Aguarde antes de cancelar.");
		// Expiration gates new opens immediately, including if HTTP cancellation fails. Status stays open until confirmation.
		await tx
			.update(paymentCharges)
			.set({ dataExpiracao: new Date(), versao: sql`${paymentCharges.versao} + 1` })
			.where(eq(paymentCharges.id, charge.id));
		if (order) await tx.update(paymentChargeOrders).set({ bloqueadoEm: new Date() }).where(eq(paymentChargeOrders.id, order.id));
		return order;
	});
	if (active) {
		try {
			const { adapter, ref, order } = await loadPaymentChargeOrder(organizationId, active.id);
			if (active.status === "PENDENTE_REGISTRO") {
				// Resolve a lost registration with the SAME idempotency key before cancellation.
				// Even if it was never submitted, this creates only the one order and then closes it.
				const registered = await adapter.register({
					...ref,
					cobrancaId: order.cobrancaId,
					valor: order.valor,
					moeda: order.cobranca.moeda,
					metodosAceitos: order.cobranca.metodosAceitos,
					parcelasMaximas: order.cobranca.parcelasMaximas,
					pagador: order.cobranca.pagador,
					divisao: order.cobranca.divisao,
					dataVencimento: order.dataVencimento,
					dataExpiracao: order.dataExpiracao,
				});
				await observePaymentCharge({ organizationId, orderId: order.id, observation: registered, origin: "CANCELAMENTO" });
				if (registered.status === "PAGO") throw new createHttpError.Conflict("Pagamento recebido. O cancelamento foi interrompido.");
				ref.provedorPedidoId = registered.provedorPedidoId;
			}
			// Even pending orders may have been accepted after a timeout. Resolve by our number, never assume not registered.
			const observation = await adapter.cancel(ref);
			await observePaymentCharge({ organizationId, orderId: active.id, observation, origin: "CANCELAMENTO" });
			if (!["CANCELADO", "EXPIRADO"].includes(observation.status))
				throw new createHttpError.Conflict("Pagamento recebido ou em processamento. O cancelamento foi interrompido.");
		} finally {
			await db.update(paymentChargeOrders).set({ bloqueadoEm: null }).where(eq(paymentChargeOrders.id, active.id));
		}
	}
	await db.transaction(async (tx) => {
		const [charge] = await tx
			.select()
			.from(paymentCharges)
			.where(and(eq(paymentCharges.id, chargeId), eq(paymentCharges.organizacaoId, organizationId)))
			.for("update");
		if (["CANCELADA", "EXPIRADA"].includes(charge.status)) return;
		if (charge.status !== "ABERTA") throw new createHttpError.Conflict("O pagamento foi recebido durante o cancelamento.");
		const status = expired ? "EXPIRADA" : "CANCELADA";
		await tx
			.update(paymentCharges)
			.set({ status, dataEncerramento: new Date(), versao: sql`${paymentCharges.versao} + 1` })
			.where(eq(paymentCharges.id, charge.id));
		await tx.insert(paymentChargeEvents).values({
			organizacaoId: organizationId,
			cobrancaId: charge.id,
			origem: "BACKEND",
			tipo: status,
			statusAnterior: "ABERTA",
			statusPosterior: status,
			usuarioId: authorId,
		});
	});
}
