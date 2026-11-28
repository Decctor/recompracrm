import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import test from "node:test";
import { z } from "zod";
import { buildPagarmeOrder, isPagarmePaidChargeStatus, mapPagarmeOrder, PagarmeOrderSchema } from "./mapping";
import { PaymentChargeProviderError } from "../../payment-charges/providers/errors";

function adapter(client: any) {
	const testModule = { exports: {} as any };
	runInNewContext(transformSync(readFileSync("lib/payment-charges/providers/pagarme.ts", "utf8"), { loader: "ts", format: "cjs" }).code, {
		module: testModule,
		exports: testModule.exports,
		URL,
		URLSearchParams,
		Set,
		Map,
		require: (id: string) =>
			id === "zod"
				? { z }
				: id.endsWith("/mapping")
					? { buildPagarmeOrder, isPagarmePaidChargeStatus, mapPagarmeOrder, PagarmeOrderSchema }
					: id.endsWith("/errors")
						? { PaymentChargeProviderError }
						: id.endsWith("/client")
							? { createPagarmeClient: () => client }
							: {},
	});
	return testModule.exports.pagarmePaymentChargeProvider;
}
const ref = { configuracao: { tipo: "PAGARME" }, numeroProvedor: 42, registroId: "registry", provedorPedidoId: "or_order" };
const paidOrder = {
	id: "or_order",
	code: "42",
	status: "paid",
	checkouts: [],
	charges: [{ id: "ch_new", amount: 10000, status: "paid", payment_method: "pix", paid_at: "2026-11-28T12:00:00Z" }],
};
test("registration after lost response queries by our number and does not duplicate the order", async () => {
	const provider = adapter({
		findOrders: async () => ({ data: [paidOrder] }),
		createOrder: async () => {
			throw new Error("must not create again");
		},
	});
	const result = await provider.register({ ...ref, provedorPedidoId: null });
	assert.equal(result.provedorPedidoId, "or_order");
	assert.equal(result.status, "PAGO");
});
test("cancel seeing payment never calls DELETE refund or closes the paid order", async () => {
	const provider = adapter({
		getOrder: async () => paidOrder,
		cancelOrder: async () => {
			throw new Error("must not cancel");
		},
		refundCharge: async () => {
			throw new Error("must not refund");
		},
	});
	assert.equal((await provider.cancel(ref)).status, "PAGO");
});
test("payables follow cursors and the current charge id after antifraud, aggregate cent fees and deduplicate", async () => {
	const paths: string[] = [];
	const provider = adapter({
		getOrder: async () => paidOrder,
		request: async (path: string) => {
			paths.push(path);
			return paths.length === 1
				? {
						data: [
							{ id: "payable-1", fee: 100, anticipation_fee: 50, fraud_coverage_fee: 10, payment_date: "2026-12-01T00:00:00Z", status: "waiting_funds" },
						],
						paging: { next: "https://api.pagar.me/core/v5/payables?forward_cursor=next" },
					}
				: { data: [{ id: "payable-2", fee: 200, payment_date: "2026-12-02T00:00:00Z", status: "paid" }] };
		},
	});
	const fees = await provider.fetchFees(ref);
	assert.equal(paths.length, 2);
	assert.match(paths[0], /charge_id=ch_new/);
	assert.match(paths[1], /forward_cursor=next/);
	assert.equal(
		fees.reduce((sum: number, fee: { valor: number }) => sum + fee.valor, 0),
		3.6,
	);
	assert.equal(fees[1].dataDisponibilidade.toISOString(), "2026-12-02T00:00:00.000Z");
});
test("an absent remote order cannot be assumed canceled after a timeout", async () => {
	const provider = adapter({ findOrders: async () => ({ data: [] }) });
	await assert.rejects(provider.cancel({ ...ref, provedorPedidoId: null }), /confirmar o cancelamento/);
});
test("lookup returns null for an order the provider never received, without creating one", async () => {
	const provider = adapter({
		findOrders: async () => ({ data: [] }),
		createOrder: async () => {
			throw new Error("must not create");
		},
	});
	assert.equal(await provider.lookup({ ...ref, provedorPedidoId: null }), null);
});
test("cancel seeing an underpaid charge keeps the money and never refunds it", async () => {
	const provider = adapter({
		getOrder: async () => ({ ...paidOrder, status: "pending", charges: [{ ...paidOrder.charges[0], status: "underpaid", paid_amount: 9000 }] }),
		cancelOrder: async () => {
			throw new Error("must not cancel");
		},
		refundCharge: async () => {
			throw new Error("must not refund");
		},
	});
	const observation = await provider.cancel(ref);
	assert.equal(observation.status, "PAGO");
	assert.equal(observation.valorPago, 90);
});
test("refund of a divergent payment is definitive and left to the portal", async () => {
	const provider = adapter({
		getOrder: async () => ({ ...paidOrder, charges: [{ ...paidOrder.charges[0], status: "overpaid", paid_amount: 11000 }] }),
		refundCharge: async () => {
			throw new Error("must not refund");
		},
	});
	await assert.rejects(provider.refund(ref, 100), (error: any) => error.definitive === true);
});
test("cancel never touches a charge still being authorized", async () => {
	const provider = adapter({
		getOrder: async () => ({ ...paidOrder, status: "pending", charges: [{ ...paidOrder.charges[0], status: "processing" }] }),
		cancelOrder: async () => {
			throw new Error("must not cancel");
		},
		refundCharge: async () => {
			throw new Error("must not refund");
		},
	});
	assert.equal((await provider.cancel(ref)).status, "REGISTRADO");
});
test("a payment that lands between the read and the cancellation closes the order as refunded on cancel", async () => {
	let reads = 0;
	const deleted: string[] = [];
	const provider = adapter({
		getOrder: async () =>
			++reads === 1
				? { ...paidOrder, status: "pending", charges: [{ ...paidOrder.charges[0], status: "pending" }] }
				: { ...paidOrder, status: "canceled", charges: [{ ...paidOrder.charges[0], status: "refunded" }] },
		refundCharge: async (id: string) => deleted.push(id),
		cancelOrder: async () => undefined,
	});
	const observation = await provider.cancel(ref);
	assert.deepEqual(deleted, ["ch_new"]);
	assert.equal(observation.status, "CANCELADO");
	assert.equal(observation.provedorStatus, "estornado_no_cancelamento");
	assert.equal(observation.valorPago, null);
});
test("a plain pending cancellation is observed as cancelled", async () => {
	let reads = 0;
	const provider = adapter({
		getOrder: async () =>
			++reads === 1
				? { ...paidOrder, status: "pending", charges: [{ ...paidOrder.charges[0], status: "pending" }] }
				: { ...paidOrder, status: "canceled", charges: [{ ...paidOrder.charges[0], status: "canceled" }] },
		refundCharge: async () => undefined,
		cancelOrder: async () => undefined,
	});
	const observation = await provider.cancel(ref);
	assert.equal(observation.status, "CANCELADO");
	assert.equal(observation.provedorStatus, "canceled");
});
