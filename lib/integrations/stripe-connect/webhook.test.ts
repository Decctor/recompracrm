import assert from "node:assert/strict";
import test from "node:test";
import Stripe from "stripe";
import { verifyStripeConnectWebhook } from "./webhook";
import { verifyStripeConnectState } from "./oauth";

test("Connect webhook verifies Stripe signature on raw body; altered body and wrong secret fail", () => {
	const payload = JSON.stringify({ id: "evt_test", type: "checkout.session.completed", account: "acct_test", data: { object: { id: "cs_test" } } });
	const secret = "whsec_offline_fixture";
	const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
	assert.equal(verifyStripeConnectWebhook(payload, signature, secret).account, "acct_test");
	assert.throws(() => verifyStripeConnectWebhook(`${payload} `, signature, secret));
	assert.throws(() => verifyStripeConnectWebhook(payload, signature, "whsec_other"));
	assert.throws(() => verifyStripeConnectWebhook(payload, "", secret));
});
test("OAuth state must match cookie and current organization", () => {
	assert.equal(verifyStripeConnectState("random", "random:org", "org"), true);
	for (const [state, expected, org] of [
		["wrong", "random:org", "org"],
		["random", "random:other", "org"],
		[null, "random:org", "org"],
		["random", undefined, "org"],
	] as const)
		assert.equal(verifyStripeConnectState(state, expected, org), false);
});
