import assert from "node:assert/strict";
import test from "node:test";
import { createStripePaymentChargeProvider } from "../../payment-charges/providers/stripe";
import { StripeConnectRequestError, type TStripeConnectClient } from "./client";
import { stripeInput, stripeSession, paidStripeSession } from "./fixtures";
import { PaymentChargeProviderError } from "../../payment-charges/providers/errors";

function adapter(api: Partial<Record<keyof TStripeConnectClient, unknown>>) {
	return createStripePaymentChargeProvider((account) => {
		assert.equal(account, "acct_store");
		return api as TStripeConnectClient;
	});
}
const ref = { ...stripeInput, provedorPedidoId: "cs_test_order" };
test("lookup by a known session returns null only for authoritative resource_missing, never transport failure", async () => {
	const missing = adapter({
		getSession: async () => {
			throw new StripeConnectRequestError(404, "resource_missing", true);
		},
	});
	assert.equal(await missing.lookup(ref), null);
	await assert.rejects(
		adapter({
			getSession: async () => {
				throw new StripeConnectRequestError(503, null, false);
			},
		}).lookup(ref),
	);
});
test("register recovers a lost response by lookup, never creates a second session", async () => {
	let stored = false;
	let creates = 0;
	const api = adapter({
		listSessions: async () => ({ data: stored ? [stripeSession()] : [], has_more: false }),
		getSession: async () => stripeSession(),
		createSession: async (_body: unknown, key: string) => {
			creates++;
			assert.equal(key, "payment-charge-order:registro");
			stored = true;
			throw new Error("lost response");
		},
	});
	await assert.rejects(api.register(stripeInput));
	assert.equal((await api.register(stripeInput)).status, "REGISTRADO");
	assert.equal(creates, 1);
});
test("lookup null paginates from insertion minus margin without creating", async () => {
	const calls: any[] = [];
	const api = adapter({
		listSessions: async (params: any) => {
			calls.push(params);
			return calls.length === 1
				? { data: [stripeSession({ id: "cs_other", client_reference_id: "99" })], has_more: true }
				: { data: [], has_more: false };
		},
	});
	assert.equal(await api.lookup(stripeInput), null);
	assert.equal(calls.length, 2);
	assert.equal(calls[0].created.gte, Math.floor(stripeInput.dataInsercao!.getTime() / 1000) - 300);
	assert.equal(calls[1].starting_after, "cs_other");
});
test("cancel open session expires and re-fetches", async () => {
	let expired = false;
	const api = adapter({
		getSession: async () => stripeSession({ status: expired ? "expired" : "open" }),
		expireSession: async () => {
			expired = true;
		},
	});
	assert.equal((await api.cancel(ref)).status, "EXPIRADO");
	assert.equal(expired, true);
});
test("cancel completed paid never cancels or refunds", async () => {
	assert.equal((await adapter({ getSession: async () => paidStripeSession() }).cancel(ref)).status, "PAGO");
});
test("expire losing the payment race re-fetches PAGO", async () => {
	let reads = 0;
	const api = adapter({
		getSession: async () => (++reads === 1 ? stripeSession() : paidStripeSession()),
		expireSession: async () => {
			throw new Error("already complete");
		},
	});
	assert.equal((await api.cancel(ref)).status, "PAGO");
	assert.equal(reads, 2);
});
test("cancel unpaid boleto cancels its intent, never refunds", async () => {
	let canceled = false;
	const api = adapter({
		getSession: async () => stripeSession({ status: "complete", payment_intent: { id: "pi_test", status: canceled ? "canceled" : "requires_action" } }),
		cancelIntent: async (id: string) => {
			assert.equal(id, "pi_test");
			canceled = true;
		},
	});
	assert.equal((await api.cancel(ref)).status, "CANCELADO");
	assert.equal(canceled, true);
});
test("boleto cancel refused after success returns the authenticated payment", async () => {
	let reads = 0;
	const api = adapter({
		getSession: async () =>
			++reads === 1 ? stripeSession({ status: "complete", payment_intent: { id: "pi_test", status: "processing" } }) : paidStripeSession(),
		cancelIntent: async () => {
			throw new Error("succeeded");
		},
	});
	assert.equal((await api.cancel(ref)).status, "PAGO");
});
test("refund requests exactly one full paid amount with a stable key", async () => {
	let refunded = false;
	const api = adapter({
		getSession: async () => paidStripeSession({}, refunded ? { refunded: true, amount_refunded: 10000 } : {}),
		refund: async (id: string, cents: number, key: string) => {
			assert.equal(id, "pi_test");
			assert.equal(cents, 10000);
			assert.equal(key, "charge-refund:registro:10000");
			refunded = true;
		},
	});
	assert.equal((await api.refund!(ref, 100)).status, "ESTORNADO");
});
test("divergent or partial payment refund fails definitively; pending refund is never duplicated", async () => {
	for (const session of [paidStripeSession({ amount_received: 9000 }), paidStripeSession({}, { amount_refunded: 1000 }), stripeSession()]) {
		await assert.rejects(
			adapter({ getSession: async () => session }).refund!(ref, 100),
			(error) => error instanceof PaymentChargeProviderError && error.definitive,
		);
	}
	const pending = await adapter({ getSession: async () => paidStripeSession({}, { refunds: { data: [{ status: "pending" }] } }) }).refund!(ref, 100);
	assert.equal(pending.provedorStatus, "refund_pending");
});
test("fees include processing plus application fee, and wait for the balance transaction", async () => {
	const fees = await adapter({ getSession: async () => paidStripeSession() }).fetchFees!(ref);
	assert.equal(fees[0].valor, 4);
	assert.equal(fees[0].referencia, "txn_test");
	assert.equal(fees[0].dataDisponibilidade?.getTime(), 1800000000000);
	assert.deepEqual(await adapter({ getSession: async () => paidStripeSession({}, { balance_transaction: null }) }).fetchFees!(ref), []);
});
