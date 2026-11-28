import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import test from "node:test";
import Stripe from "stripe";
import { z } from "zod";
import { StripeConnectIntegrationConfigSchema } from "@/schemas/integrations";
import { verifyStripeConnectWebhook, STRIPE_CONNECT_EVENTS } from "./webhook";
import { verifyStripeConnectState, STRIPE_CONNECT_STATE_COOKIE } from "./oauth";
import { stripeInput, stripeSession } from "./fixtures";
import { mapStripeSession } from "./mapping";

const require = createRequire(import.meta.url);
function route(path: string, mocks: Record<string, unknown>) {
	const testModule = { exports: {} as any };
	runInNewContext(transformSync(readFileSync(path, "utf8"), { loader: "ts", format: "cjs" }).code, {
		module: testModule,
		exports: testModule.exports,
		URL,
		URLSearchParams,
		Date,
		crypto,
		process: { env: { NEXT_PUBLIC_APP_URL: "https://example.com" } },
		require: (id: string) => {
			if (id in mocks) return mocks[id];
			if (id === "@/lib/app-api") return { appApiHandler: (methods: Record<string, unknown>) => Object.values(methods)[0] };
			if (id === "next/server")
				return { NextResponse: { json: (data: unknown) => Response.json(data), redirect: (url: URL | string) => Response.redirect(url) } };
			if (id === "drizzle-orm") return { and: () => ({}), eq: () => ({}), or: () => ({}), inArray: () => ({}), sql: () => ({}) };
			if (id === "@/services/drizzle/schema") return { integrations: {}, paymentChargeOrders: {}, paymentCharges: {}, financialAccounts: {} };
			if (id === "@/schemas/integrations") return { StripeConnectIntegrationConfigSchema };
			if (id === "zod") return { z };
			if (id.startsWith("@/")) throw new Error(`Unmocked application import: ${id}`);
			return require(id);
		},
	});
	return testModule.exports;
}
const webhookPath = "app/api/integrations/stripe-connect/webhook/route.ts";
function webhookHarness(integration: unknown, type = "checkout.session.completed") {
	const pending: Promise<unknown>[] = [];
	let archived = 0,
		fetched = 0,
		observed = 0,
		deactivated = 0;
	const secret = "whsec_fixture";
	const body = JSON.stringify({
		id: "evt_test",
		type,
		account: "acct_store",
		data: { object: { id: "cs_test_order", payment_status: "paid", amount_total: 999999 } },
	});
	const signature = Stripe.webhooks.generateTestHeaderString({ payload: body, secret });
	const api = route(webhookPath, {
		"@/services/drizzle": {
			db: {
				query: { integrations: { findFirst: async () => integration }, paymentChargeOrders: { findFirst: async () => ({ id: "registro" }) } },
				update: () => ({
					set: () => ({
						where: async () => {
							deactivated++;
						},
					}),
				}),
			},
		},
		"@/lib/integrations/stripe-connect/webhook": {
			STRIPE_CONNECT_EVENTS,
			verifyStripeConnectWebhook: (raw: string, sig: string) => verifyStripeConnectWebhook(raw, sig, secret),
		},
		"@/lib/integrations/stripe-connect/client": {
			createStripeConnectClient: () => ({
				getSession: async () => {
					fetched++;
					return stripeSession();
				},
			}),
		},
		"@/lib/external-events/archive": {
			archiveExternalEvent: async () => {
				archived++;
				return { id: "archive" };
			},
			runArchivedEventProcessing: async ({ run }: { run: () => Promise<void> }) => run(),
		},
		"@/lib/payment-charges/register": {
			loadPaymentChargeOrder: async () => ({
				ref: stripeInput,
				adapter: {
					fetch: async () => {
						fetched++;
						return mapStripeSession(stripeSession());
					},
				},
			}),
		},
		"@/lib/payment-charges/observe": {
			observePaymentCharge: async ({ observation }: { observation: { status: string } }) => {
				observed++;
				assert.equal(observation.status, "REGISTRADO");
			},
		},
		"@vercel/functions": { waitUntil: (promise: Promise<unknown>) => pending.push(promise) },
	});
	return {
		api,
		request: { text: async () => body, headers: new Headers({ "stripe-signature": signature }) },
		pending,
		counts: () => ({ archived, fetched, observed, deactivated }),
	};
}
const integration = { id: "integration", organizacaoId: "org", configuracao: stripeInput.configuracao };
test("webhook route rejects invalid signature before touching the database or archive", async () => {
	const harness = webhookHarness(integration);
	await assert.rejects(harness.api.POST({ ...harness.request, headers: new Headers() }), (error: any) => error.statusCode === 400);
	assert.deepEqual(harness.counts(), { archived: 0, fetched: 0, observed: 0, deactivated: 0 });
});
test("unknown connected account acknowledges without archiving or provider work", async () => {
	const harness = webhookHarness(null);
	assert.equal((await harness.api.POST(harness.request)).status, 200);
	assert.equal(harness.pending.length, 0);
	assert.equal(harness.counts().archived, 0);
});
test("known webhook archives then re-fetches; paid event payload cannot mark an open session paid", async () => {
	const harness = webhookHarness(integration);
	await harness.api.POST(harness.request);
	await Promise.all(harness.pending);
	assert.deepEqual(harness.counts(), { archived: 1, fetched: 2, observed: 1, deactivated: 0 });
});
test("deauthorization deactivates and creates no charges", async () => {
	const harness = webhookHarness(integration, "account.application.deauthorized");
	await harness.api.POST(harness.request);
	await Promise.all(harness.pending);
	assert.deepEqual(harness.counts(), { archived: 1, fetched: 0, observed: 0, deactivated: 1 });
});
test("disabled integration list returns [] without a database query", async () => {
	const api = route("app/api/integrations/stripe-connect/route.ts", {
		"@/services/drizzle": { db: {} },
		"@/lib/integrations/stripe-connect/session": { requireStripeIntegrationSession: async () => ({ membership: { organizacao: { id: "org" } } }) },
		"@/lib/integrations/stripe-connect/client": {},
		"@/lib/payment-charges/release": { isPaymentChargesEnabled: () => false },
	});
	assert.deepEqual((await (await api.GET()).json()).data, []);
});
test("OAuth callback failures always redirect, consume state and never exchange when unauthorized", async () => {
	for (const reason of ["state", "session", "gate", "denied", "provider"]) {
		let exchanged = 0,
			cleared = 0;
		const api = route("app/api/integrations/stripe-connect/oauth/callback/route.ts", {
			"@/services/drizzle": { db: {} },
			"@/lib/finances/first-party-accounts": {},
			"@/lib/integrations/stripe-connect/session": {
				requireStripeIntegrationSession: async () => {
					if (reason === "session") throw new Error();
					return { membership: { organizacao: { id: "org" } } };
				},
			},
			"@/lib/integrations/stripe-connect/client": {
				createStripeConnectOAuthClient: () => ({
					exchange: async () => {
						exchanged++;
						throw new Error();
					},
				}),
			},
			"@/lib/integrations/stripe-connect/oauth": { verifyStripeConnectState, STRIPE_CONNECT_STATE_COOKIE },
			"@/lib/payment-charges/release": {
				assertPaymentChargesEnabled: () => {
					if (reason === "gate") throw new Error();
				},
			},
			"next/headers": {
				cookies: async () => ({
					get: () => ({ value: "state:org" }),
					set: () => {
						cleared++;
					},
				}),
			},
		});
		const response = await api.GET({
			nextUrl: new URL(
				`https://example.com/callback?state=${reason === "state" ? "wrong" : "state"}&code=code${reason === "denied" ? "&error=access_denied" : ""}`,
			),
		});
		assert.equal(response.status, 302);
		assert.ok(response.headers.get("location")?.startsWith("https://example.com/dashboard/integrations?stripe="));
		assert.equal(cleared, 1);
		assert.equal(exchanged, reason === "provider" ? 1 : 0);
	}
});
