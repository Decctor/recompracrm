import "server-only";
import { createPagarmeClient } from "@/lib/integrations/pagarme/client";
import { buildPagarmeOrder, isPagarmePaidChargeStatus, mapPagarmeOrder, PagarmeOrderSchema } from "@/lib/integrations/pagarme/mapping";
import { PaymentChargeProviderError } from "./errors";
import type { TChargeOrderRef, TPaymentChargeProviderAdapter } from "./types";
import { z } from "zod";

function client(ref: TChargeOrderRef) {
	if (ref.configuracao.tipo !== "PAGARME") throw new Error("Configuração Pagar.me inválida.");
	return createPagarmeClient(ref.configuracao);
}
async function read(ref: TChargeOrderRef) {
	if (ref.provedorPedidoId) return PagarmeOrderSchema.parse(await client(ref).getOrder(ref.provedorPedidoId));
	const result = z.object({ data: z.array(PagarmeOrderSchema) }).parse(await client(ref).findOrders(ref.numeroProvedor));
	// Never match an unrelated order if the provider ignores an unsupported code filter.
	return result.data.find((order) => order.code === String(ref.numeroProvedor)) ?? null;
}
export const PAGARME_REFUNDED_ON_CANCEL = "estornado_no_cancelamento";
export const pagarmePaymentChargeProvider: TPaymentChargeProviderAdapter = {
	provider: "PAGARME",
	capabilities: {
		metodos: ["PIX", "CARTAO_CREDITO", "BOLETO"],
		registroNaAbertura: true,
		alteraVencimento: false,
		estorno: true,
		webhook: "CONSULTAR",
		divisao: false,
	},
	async register(input) {
		const existing = await read(input);
		return mapPagarmeOrder(existing ?? (await client(input).createOrder(buildPagarmeOrder(input), `payment-charge-order:${input.registroId}`)));
	},
	async fetch(ref) {
		const order = await read(ref);
		if (!order) throw new Error("Pedido ainda não localizado na Pagar.me.");
		return mapPagarmeOrder(order);
	},
	async lookup(ref) {
		const order = await read(ref);
		return order ? mapPagarmeOrder(order) : null;
	},
	async cancel(ref) {
		const order = await read(ref);
		if (!order) throw new Error("Não foi possível confirmar o cancelamento do pedido na Pagar.me.");
		if (order.status === "paid" || order.charges.some((item) => isPagarmePaidChargeStatus(item.status))) return mapPagarmeOrder(order);
		// An authorization in progress may still turn paid. Cancelling under it would refund that payment:
		// report the order as still registered, and the caller interrupts and retries later.
		if (order.charges.some((item) => item.status === "processing")) return mapPagarmeOrder(order);
		// DELETE /charges cancels a pending charge but REFUNDS a paid one, and there is no conditional
		// form. Only charges seen pending are touched; a payment landing in between is caught below.
		const pending = order.charges.filter((item) => !["canceled", "refunded", "failed"].includes(item.status));
		for (const charge of pending) await client(ref).refundCharge(charge.id);
		await client(ref).cancelOrder(order.id);
		const after = PagarmeOrderSchema.parse(await client(ref).getOrder(order.id));
		const observation = mapPagarmeOrder(after);
		const pendingIds = new Set(pending.map((charge) => charge.id));
		// A charge we cancelled as pending that ends refunded was paid before our DELETE reached it. The
		// payer already has the money back: the order is closed, nothing is to be consumed, and the
		// provider status tells an admin what happened.
		const refundedByCancel = after.charges.some((charge) => pendingIds.has(charge.id) && ["refunded", "pending_refund"].includes(charge.status));
		if (refundedByCancel)
			return {
				...observation,
				status: "CANCELADO",
				provedorStatus: PAGARME_REFUNDED_ON_CANCEL,
				valorPago: null,
				metodo: null,
				parcelas: null,
				dataPagamento: null,
			};
		return observation;
	},
	async refund(ref, valor) {
		const order = await read(ref);
		if (!order) throw new Error("Pedido não localizado para estorno.");
		// A refund already in flight is not requested twice; the next sync observes its outcome.
		if (order.charges.some((charge) => charge.status === "pending_refund")) return mapPagarmeOrder(order);
		const paid = order.charges.filter((charge) => isPagarmePaidChargeStatus(charge.status));
		// Divergent amounts (underpaid/overpaid) and several paid legs are settled by a person in the portal.
		if (paid.length !== 1 || paid[0].status !== "paid" || Math.abs((paid[0].paid_amount ?? paid[0].amount) / 100 - valor) > 0.005)
			throw new PaymentChargeProviderError("Estorno requer conciliação do pagamento no portal Pagar.me.", true);
		await client(ref).refundCharge(paid[0].id, Math.round(valor * 100));
		return mapPagarmeOrder(await client(ref).getOrder(order.id));
	},
	async fetchFees(ref) {
		const order = await read(ref);
		if (!order) return [];
		const fees = [];
		for (const charge of order.charges.filter((item) => isPagarmePaidChargeStatus(item.status) || item.status === "refunded")) {
			let cursor: string | undefined;
			const seen = new Set<string>();
			do {
				const params = new URLSearchParams({ charge_id: charge.id, size: "100" });
				if (cursor) params.set("forward_cursor", cursor);
				const page = z
					.object({
						data: z.array(
							z.object({
								id: z.union([z.string(), z.number()]),
								fee: z.number().default(0),
								anticipation_fee: z.number().default(0),
								fraud_coverage_fee: z.number().default(0),
								payment_date: z.string().nullable().optional(),
								status: z.string(),
							}),
						),
						paging: z.object({ next: z.string().nullable().optional(), forward_cursor: z.string().nullable().optional() }).optional(),
					})
					.parse(await client(ref).request(`/payables?${params}`));
				for (const payable of page.data) {
					if (payable.status === "canceled") continue;
					fees.push({
						referencia: String(payable.id),
						valor: (payable.fee + payable.anticipation_fee + payable.fraud_coverage_fee) / 100,
						dataDisponibilidade: payable.payment_date ? new Date(payable.payment_date) : null,
					});
				}
				cursor =
					page.paging?.forward_cursor ?? (page.paging?.next ? (new URL(page.paging.next).searchParams.get("forward_cursor") ?? undefined) : undefined);
				if (cursor && seen.has(cursor)) throw new Error("Cursor repetido na consulta de recebíveis.");
				if (cursor) seen.add(cursor);
			} while (cursor);
		}
		return [...new Map(fees.map((fee) => [fee.referencia, fee])).values()];
	},
	async resolveWebhook(request) {
		const payload = z.object({ data: z.object({ id: z.string(), order: z.object({ id: z.string() }).optional() }) }).parse(await request.json());
		const parts = new URL(request.url).pathname.split("/");
		return { integrationId: parts.at(-2)!, providerOrderId: payload.data.order?.id ?? (payload.data.id.startsWith("or_") ? payload.data.id : null) };
	},
};
