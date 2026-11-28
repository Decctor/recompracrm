import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import test from "node:test";
import { z } from "zod";
import { buildPagarmeOrder, mapPagarmeOrder, PagarmeOrderSchema } from "./mapping";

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
					? { buildPagarmeOrder, mapPagarmeOrder, PagarmeOrderSchema }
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
