import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/services/drizzle";
import { paymentChargeOrders, paymentCharges, paymentChargeEvents } from "@/services/drizzle/schema";
import { PaymentChargeObservationSchema, type TPaymentChargeObservation } from "@/schemas/payment-charges";
import { resolvePaymentChargeObservation, resolvePaymentChargeOrderObservation } from "./state-machine";
import { consumePaidPaymentCharge } from "./consume";
import { recordPaymentChargeRefund } from "./refund";
import { findPaidPaymentChargeOrder } from "./paid-order";

/** Only call with evidence fetched using the integration's credential. Webhook bodies never enter here. */
export async function observePaymentCharge({
	organizationId,
	orderId,
	observation,
	origin,
}: {
	organizationId: string;
	orderId: string;
	observation: TPaymentChargeObservation;
	origin: string;
}) {
	const evidence = PaymentChargeObservationSchema.parse(observation);
	const result = await db.transaction(async (tx) => {
		const initial = await tx.query.paymentChargeOrders.findFirst({
			where: and(eq(paymentChargeOrders.id, orderId), eq(paymentChargeOrders.organizacaoId, organizationId)),
		});
		if (!initial) throw new Error("Registro de cobrança não encontrado.");
		// Consistent lock order: charge before order.
		const [charge] = await tx
			.select()
			.from(paymentCharges)
			.where(and(eq(paymentCharges.id, initial.cobrancaId), eq(paymentCharges.organizacaoId, organizationId)))
			.for("update");
		const [order] = await tx.select().from(paymentChargeOrders).where(eq(paymentChargeOrders.id, orderId)).for("update");
		if (order.provedorPedidoId && evidence.provedorPedidoId !== order.provedorPedidoId) throw new Error("Pedido divergente da cobrança.");
		const repeated =
			order.resultadoSanitizado?.status === "PAGO" &&
			evidence.status === "PAGO" &&
			order.resultadoSanitizado.provedorPedidoId === evidence.provedorPedidoId &&
			order.resultadoSanitizado.valorPago === evidence.valorPago &&
			order.resultadoSanitizado.metodo === evidence.metodo;
		const excessRefund =
			evidence.status === "ESTORNADO" &&
			charge.status === "CONSUMIDA" &&
			(await findPaidPaymentChargeOrder(tx, organizationId, charge.id)).id !== order.id;
		let resolution = excessRefund
			? { kind: "NOOP" as const }
			: resolvePaymentChargeObservation({
					status: charge.status,
					valor: charge.valor,
					metodosAceitos: charge.metodosAceitos,
					observation: evidence,
					repeatedPayment: repeated,
				});
		const orderResolution = resolvePaymentChargeOrderObservation({ status: order.status, observation: evidence });
		if (orderResolution.kind === "CONFLICT" && resolution.kind === "TRANSITION")
			resolution = charge.status === "ABERTA" ? { kind: "TRANSITION", nextStatus: "INCERTA" } : { kind: "CONFLICT", pagamentoExcedente: false };
		if (orderResolution.kind !== "CONFLICT")
			await tx
				.update(paymentChargeOrders)
				.set({
					status: evidence.status,
					provedorPedidoId: evidence.provedorPedidoId,
					provedorStatus: evidence.provedorStatus,
					resultadoSanitizado: evidence,
					artefatos: evidence.artefatos,
					dataExpiracao: evidence.dataExpiracao ? new Date(evidence.dataExpiracao) : order.dataExpiracao,
					dataRegistro: order.dataRegistro ?? new Date(),
					bloqueadoEm: null,
					erroCodigo: null,
					erroMensagem: null,
					proximaSincronizacaoEm: new Date(Date.now() + 5 * 60_000),
					versao: sql`${paymentChargeOrders.versao} + 1`,
				})
				.where(and(eq(paymentChargeOrders.id, order.id), eq(paymentChargeOrders.versao, order.versao)));
		let next = charge.status;
		if (resolution.kind === "TRANSITION") {
			next = resolution.nextStatus;
			if (next === "ESTORNADA") await recordPaymentChargeRefund(tx, charge);
			await tx
				.update(paymentCharges)
				.set({
					status: next,
					...(next === "PAGA"
						? {
								metodoPago: evidence.metodo,
								parcelasPagas: evidence.parcelas,
								valorPago: evidence.valorPago,
								dataPagamento: evidence.dataPagamento ? new Date(evidence.dataPagamento) : null,
							}
						: {}),
					versao: sql`${paymentCharges.versao} + 1`,
				})
				.where(and(eq(paymentCharges.id, charge.id), eq(paymentCharges.versao, charge.versao)));
		}
		if (resolution.kind !== "NOOP" || orderResolution.kind === "TRANSITION")
			await tx.insert(paymentChargeEvents).values({
				organizacaoId: organizationId,
				cobrancaId: charge.id,
				registroId: order.id,
				origem: origin,
				tipo:
					resolution.kind === "CONFLICT" && resolution.pagamentoExcedente
						? "PAGAMENTO_EXCEDENTE"
						: resolution.kind === "CONFLICT" || orderResolution.kind === "CONFLICT"
							? "EVIDENCIA_CONFLITANTE"
							: "OBSERVACAO",
				statusAnterior: charge.status,
				statusPosterior: next,
				evidenciaSanitizada: evidence,
			});
		return { chargeId: charge.id, status: next };
	});
	if (result.status === "PAGA") await consumePaidPaymentCharge({ organizationId, chargeId: result.chargeId });
	return result;
}
