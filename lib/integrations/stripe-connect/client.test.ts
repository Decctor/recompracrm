import assert from "node:assert/strict";
import test from "node:test";
import type Stripe from "stripe";
import { createStripeConnectClient, createStripeConnectOAuthClient } from "./client";
import { PaymentChargeProviderError } from "../../payment-charges/providers/errors";
import { stripeSession } from "./fixtures";

test("all store SDK calls carry stripeAccount and mutation idempotency keys", async () => {
	const calls: [string, any[]][] = [];
	const capture =
		(name: string, result: unknown = stripeSession()) =>
		async (...args: any[]) => {
			calls.push([name, args]);
			return result;
		};
	const sdk = {
		checkout: {
			sessions: {
				create: capture("create"),
				retrieve: capture("retrieve"),
				list: capture("list", { data: [], has_more: false }),
				expire: capture("expire"),
			},
		},
		paymentIntents: { cancel: capture("cancel") },
		refunds: { create: capture("refund") },
		charges: { retrieve: capture("charge") },
	} as unknown as Stripe;
	const client = createStripeConnectClient("acct_store", sdk);
	await client.createSession({ mode: "payment" }, "register-key");
	await client.getSession("cs_test");
	await client.listSessions({ limit: 100 });
	await client.expireSession("cs_test");
	await client.cancelIntent("pi_test");
	await client.refund("pi_test", 10000, "refund-key");
	await client.getCharge("ch_test");
	for (const [, args] of calls) assert.equal(args.at(-1).stripeAccount, "acct_store");
	assert.equal(calls[0][1].at(-1).idempotencyKey, "register-key");
	assert.equal(calls[5][1].at(-1).idempotencyKey, "refund-key");
	assert.deepEqual(calls[5][1][0], { payment_intent: "pi_test", amount: 10000 });
	assert.ok(calls[1][1][1].expand.includes("payment_intent.latest_charge.balance_transaction"));
});
test("invalid request is definitive, network, API errors and rate limits remain retryable", async () => {
	for (const type of ["StripeInvalidRequestError", "StripeConnectionError", "StripeAPIError", "StripeRateLimitError"]) {
		const sdk = {
			checkout: {
				sessions: {
					retrieve: async () => {
						throw { type, message: "sensitive provider body" };
					},
				},
			},
		} as unknown as Stripe;
		await assert.rejects(
			createStripeConnectClient("acct_store", sdk).getSession("cs_test"),
			(error) =>
				error instanceof PaymentChargeProviderError &&
				error.definitive === (type === "StripeInvalidRequestError") &&
				!error.message.includes("sensitive"),
		);
	}
});
test("OAuth exchanges the code with the platform SDK and deauthorizes the Standard account", async () => {
	const previous = process.env.STRIPE_RECOMPRACRM_CONNECT_CLIENT_ID;
	process.env.STRIPE_RECOMPRACRM_CONNECT_CLIENT_ID = "ca_test";
	try {
		const sdk = {
			oauth: {
				token: async (params: unknown) => {
					assert.deepEqual(params, { grant_type: "authorization_code", code: "code" });
					return { stripe_user_id: "acct_store", livemode: false };
				},
				deauthorize: async (params: unknown) => {
					assert.deepEqual(params, { client_id: "ca_test", stripe_user_id: "acct_store" });
					return {};
				},
			},
		} as unknown as Stripe;
		const client = createStripeConnectOAuthClient(sdk);
		assert.equal((await client.exchange("code")).stripe_user_id, "acct_store");
		await client.disconnect("acct_store");
	} finally {
		if (previous === undefined) delete process.env.STRIPE_RECOMPRACRM_CONNECT_CLIENT_ID;
		else process.env.STRIPE_RECOMPRACRM_CONNECT_CLIENT_ID = previous;
	}
});
