import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { z } from "zod";
import { AsaasIntegrationConfigSchema } from "@/schemas/integrations";
import { PaymentChargeEnvironmentEnum } from "@/schemas/enums";
import { hashPaymentChargeToken, verifyPaymentChargeToken } from "@/lib/payment-charges/tokens";
const require = createRequire(import.meta.url);
function load(file: string, mocks: Record<string, unknown>) {
	const testModule = { exports: {} as any };
	runInNewContext(transformSync(readFileSync(file, "utf8"), { loader: "ts", format: "cjs" }).code, {
		module: testModule,
		exports: testModule.exports,
		Date,
		URL,
		crypto,
		require: (id: string) => {
			if (id in mocks) return mocks[id];
			if (id === "@/lib/app-api") return { appApiHandler: (methods: Record<string, unknown>) => Object.values(methods)[0] };
			if (id === "next/server") return { NextResponse: { json: (body: unknown) => Response.json(body) } };
			if (id === "drizzle-orm") return { and: () => ({}), eq: () => ({}), or: () => ({}), inArray: () => ({}) };
			if (id === "@/services/drizzle/schema") return { integrations: {}, paymentChargeOrders: {}, paymentCharges: {} };
			if (id === "@/schemas/integrations") return { AsaasIntegrationConfigSchema };
			if (id === "@/schemas/enums") return { PaymentChargeEnvironmentEnum };
			if (id === "zod") return { z };
			if (id.startsWith("@/")) throw new Error(`Unmocked import ${id}`);
			return require(id);
		},
	});
	return testModule.exports;
}
test("webhook rejects wrong token before parsing or archiving, fetches authenticated evidence before observing", async () => {
	let archived = 0,
		observed = 0,
		fetched = 0;
	let boundPaymentId: string | null = null;
	let knownOrder = true;
	const pending: Promise<void>[] = [];
	const api = load("app/api/integrations/asaas/webhook/[integrationId]/route.ts", {
		"@/lib/payment-charges/tokens": { verifyPaymentChargeToken },
		"@/services/drizzle": {
			db: {
				query: {
					integrations: {
						findFirst: async () => ({
							id: "integration",
							organizacaoId: "org",
							configuracao: { tipo: "ASAAS", webhookSegredoHash: hashPaymentChargeToken("fixture") },
						}),
					},
					paymentChargeOrders: { findFirst: async () => (knownOrder ? { id: "registro" } : undefined) },
				},
			},
		},
		"@/lib/external-events/archive": {
			archiveExternalEvent: async () => {
				archived++;
				return { id: "event" };
			},
			runArchivedEventProcessing: async ({ run }: { run: () => Promise<void> }) => run(),
		},
		"@/lib/payment-charges/register": {
			loadPaymentChargeOrder: async () => ({
				ref: { provedorPedidoId: boundPaymentId },
				adapter: {
					fetch: async () => {
						fetched++;
						return { status: "REGISTRADO" };
					},
				},
			}),
		},
		"@/lib/payment-charges/observe": {
			observePaymentCharge: async ({ observation }: { observation: { status: string } }) => {
				assert.equal(observation.status, "REGISTRADO");
				observed++;
			},
		},
		"@vercel/functions": { waitUntil: (promise: Promise<void>) => pending.push(promise) },
	});
	const req = {
		nextUrl: new URL("https://example.com/api/integrations/asaas/webhook/integration"),
		headers: new Headers(),
		json: async () => {
			throw new Error("must reject first");
		},
	};
	await assert.rejects(api.POST(req), (error: any) => error.statusCode === 401);
	assert.equal(archived, 0);
	const response = await api.POST({
		...req,
		headers: new Headers({ "asaas-access-token": "fixture" }),
		json: async () => ({ id: "evt", event: "PAYMENT_RECEIVED", payment: { id: "pay_test", status: "RECEIVED", externalReference: "registro" } }),
	});
	assert.equal(response.status, 200);
	await Promise.all(pending);
	assert.equal(archived, 1);
	assert.equal(fetched, 1);
	assert.equal(observed, 1);
	boundPaymentId = "pay_original";
	await api.POST({
		...req,
		headers: new Headers({ "asaas-access-token": "fixture" }),
		json: async () => ({ id: "evt_other", event: "PAYMENT_RECEIVED", payment: { id: "pay_other", externalReference: "registro" } }),
	});
	await assert.rejects(pending.at(-1)!, /diferente/);
	assert.equal(observed, 1);
	knownOrder = false;
	await api.POST({
		...req,
		headers: new Headers({ "asaas-access-token": "fixture" }),
		json: async () => ({ id: "evt_unknown", event: "PAYMENT_RECEIVED", payment: { id: "pay_unrelated", externalReference: "unrelated" } }),
	});
	await pending.at(-1);
	assert.equal(fetched, 1);
});

test("connection discovers the authenticated wallet and only returns a dedicated webhook token", async () => {
	let saved: any;
	const api = load("app/api/integrations/asaas/route.ts", {
		"@/services/drizzle": {
			db: {
				transaction: async (run: (tx: unknown) => Promise<unknown>) =>
					run({
						query: { integrations: { findFirst: async () => null } },
						insert: () => ({
							values: async (values: unknown) => {
								saved = values;
							},
						}),
					}),
			},
		},
		"@/lib/authentication/session": {
			getCurrentSessionUncached: async () => ({ membership: { organizacao: { id: "org" }, permissoes: {} }, user: { id: "user" } }),
		},
		"@/lib/integrations/mask": { canManageIntegrations: () => true },
		"@/lib/integrations/secrets": {
			encryptIntegrationSecret: (value: string) => {
				assert.equal(value, "fixture-api-key");
				return { versao: 1, cifra: "encrypted-fixture" };
			},
		},
		"@/lib/integrations/asaas/client": {
			createAsaasClient: (config: any) => {
				assert.equal(config.chaveSecreta.cifra, "encrypted-fixture");
				return {
					request: async (path: string) => {
						assert.equal(path, "/wallets/");
						return { data: [{ id: "wallet" }] };
					},
				};
			},
		},
		"@/lib/finances/first-party-accounts": {
			FIRST_PARTY_ACCOUNT_KEYS: { ASAAS: (id: string) => `ASAAS:${id}` },
			ensureFirstPartyFinancialAccount: async (_tx: unknown, options: any) => {
				assert.ok(options.key.startsWith("ASAAS:"));
				return { id: "clearing" };
			},
		},
		"@/lib/payment-charges/tokens": { hashPaymentChargeToken },
		"@/lib/payment-charges/release": { assertPaymentChargesEnabled: () => {} },
	});
	const response = await api.POST({
		json: async () => ({
			chaveSecreta: "fixture-api-key",
			ambiente: "SANDBOX",
			apelido: "Asaas",
			cobranca: { metodos: ["PIX"], prazoVencimentoDias: 3 },
		}),
	});
	const payload = await response.json();
	assert.equal(saved.configuracao.contaAsaasId, "wallet");
	assert.equal(saved.configuracao.contaFinanceiraId, "clearing");
	assert.equal(verifyPaymentChargeToken(payload.data.webhookToken, saved.configuracao.webhookSegredoHash), true);
	assert.equal(JSON.stringify(payload).includes("fixture-api-key"), false);
	assert.equal(JSON.stringify(saved).includes(payload.data.webhookToken), false);
});
test("disabled integration list and gated create/delete never access a database or provider", async () => {
	const api = load("app/api/integrations/asaas/route.ts", {
		"@/services/drizzle": { db: {} },
		"@/lib/authentication/session": {
			getCurrentSessionUncached: async () => ({ membership: { organizacao: { id: "org" }, permissoes: {} }, user: { id: "user" } }),
		},
		"@/lib/integrations/mask": { canManageIntegrations: () => true, canViewIntegrations: () => true },
		"@/lib/integrations/secrets": {},
		"@/lib/integrations/asaas/client": {},
		"@/lib/finances/first-party-accounts": {},
		"@/lib/payment-charges/tokens": {},
		"@/lib/payment-charges/release": {
			isPaymentChargesEnabled: () => false,
			assertPaymentChargesEnabled: () => {
				throw new Error("gate off");
			},
		},
	});
	assert.deepEqual((await (await api.GET()).json()).data, []);
	await assert.rejects(api.POST({ json: async () => ({}) }), /gate off/);
	await assert.rejects(api.DELETE({ json: async () => ({}) }), /gate off/);
});
