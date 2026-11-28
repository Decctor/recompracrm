import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import { db, type DBTransaction } from "@/services/drizzle";
import { paymentCharges, paymentChargeOrders, paymentChargeEvents } from "@/services/drizzle/schema";
import { closePaymentChargeOrder } from "./register";

/**
 * Close the local gate before HTTP. A claimed registration must finish/reconcile before cancellation.
 * If the provider call fails, the link stays closed and the cron (expired: true) finishes the job;
 * the recorded request makes that end CANCELADA.
 */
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
		const now = new Date();
		if (!charge.dataExpiracao || charge.dataExpiracao > now)
			await tx
				.update(paymentCharges)
				.set({ dataExpiracao: now, versao: sql`${paymentCharges.versao} + 1` })
				.where(eq(paymentCharges.id, charge.id));
		// The closed gate alone reads as expiry. A person's cancellation is recorded first, so a provider
		// failure that the cron finishes later still ends CANCELADA (with its author), never EXPIRADA.
		if (!expired && !(await findCancellationRequest(tx, charge.id)))
			await tx.insert(paymentChargeEvents).values({
				organizacaoId: organizationId,
				cobrancaId: charge.id,
				origem: "BACKEND",
				tipo: CANCELLATION_REQUEST_EVENT,
				statusAnterior: "ABERTA",
				statusPosterior: "ABERTA",
				usuarioId: authorId,
			});
		if (order) await tx.update(paymentChargeOrders).set({ bloqueadoEm: new Date() }).where(eq(paymentChargeOrders.id, order.id));
		return order;
	});
	if (active) {
		try {
			// A pending registration is resolved by our number without registering: creating a provider
			// order (or a bank título, with its fee) only to close it is never the way to cancel.
			const status = await closePaymentChargeOrder(organizationId, active.id, "CANCELAMENTO");
			if (status === "PAGO") throw new createHttpError.Conflict("Pagamento recebido. O cancelamento foi interrompido.");
			if (!["CANCELADO", "EXPIRADO"].includes(status))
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
		const request = expired ? await findCancellationRequest(tx, charge.id) : null;
		const status = expired && !request ? "EXPIRADA" : "CANCELADA";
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
			usuarioId: authorId ?? request?.usuarioId ?? null,
		});
	});
}

export const CANCELLATION_REQUEST_EVENT = "CANCELAMENTO_SOLICITADO";

async function findCancellationRequest(tx: DBTransaction, chargeId: string) {
	return (
		(await tx.query.paymentChargeEvents.findFirst({
			where: and(eq(paymentChargeEvents.cobrancaId, chargeId), eq(paymentChargeEvents.tipo, CANCELLATION_REQUEST_EVENT)),
			columns: { usuarioId: true },
		})) ?? null
	);
}
