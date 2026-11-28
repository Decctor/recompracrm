import assert from "node:assert/strict";
import { createHash, createHmac, hkdfSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { transformSync } from "esbuild";
import { PaymentChargePayerSchema } from "@/schemas/payment-charges";
import * as tokens from "./tokens";

function fixtureEnvironment(t: test.TestContext) {
	const previousKey = process.env.INTEGRATION_SECRETS_KEY;
	const previousUrl = process.env.NEXT_PUBLIC_APP_URL;
	process.env.INTEGRATION_SECRETS_KEY = Buffer.alloc(32, 7).toString("base64");
	process.env.NEXT_PUBLIC_APP_URL = "https://example.test";
	t.after(() => {
		if (previousKey === undefined) delete process.env.INTEGRATION_SECRETS_KEY;
		else process.env.INTEGRATION_SECRETS_KEY = previousKey;
		if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
		else process.env.NEXT_PUBLIC_APP_URL = previousUrl;
	});
}

function loadService(path: string, mocks: Record<string, unknown>) {
	const testModule = { exports: {} as any };
	const require = createRequire(import.meta.url);
	runInNewContext(transformSync(readFileSync(path, "utf8"), { loader: "ts", format: "cjs" }).code, {
		module: testModule,
		exports: testModule.exports,
		Date,
		require: (id: string) => {
			if (id === "server-only") return {};
			if (id in mocks) return mocks[id];
			if (id.startsWith("@/") || id.startsWith("./")) throw new Error(`Missing isolated mock: ${id}`);
			return require(id);
		},
	});
	return testModule.exports;
}

test("charge tokens use deterministic, domain-separated HKDF/HMAC and canonical public URLs", (t) => {
	fixtureEnvironment(t);
	const chargeId = "6fa2db2f-f023-4fa1-bb37-d0196569faaf";
	const token = tokens.getPaymentChargeToken(chargeId);
	const key = Buffer.from(hkdfSync("sha256", Buffer.alloc(32, 7), Buffer.alloc(0), "payment-charge-link-key:v1", 32));
	assert.equal(token, createHmac("sha256", key).update(`payment-charge-link:v1:${chargeId}`).digest("base64url"));
	assert.equal(tokens.getPaymentChargeToken(chargeId), token);
	assert.match(token, /^[A-Za-z0-9_-]{43}$/);
	assert.notEqual(tokens.getPaymentChargeToken("another-charge"), token);
	assert.notEqual(token, createHmac("sha256", Buffer.alloc(32, 7)).update(`payment-charge-link:v1:${chargeId}`).digest("base64url"));
	assert.equal(tokens.buildPaymentChargePublicUrl(chargeId), `https://example.test/pagamento/${token}`);
	const hash = createHash("sha256").update(token).digest("hex");
	assert.equal(tokens.hashPaymentChargeToken(token), hash);
	assert.equal(tokens.verifyPaymentChargeToken(token, hash), true);
	assert.equal(tokens.verifyPaymentChargeToken(tokens.getPaymentChargeToken("another-charge"), hash), false);
	assert.equal(tokens.verifyPaymentChargeToken(token, "bad"), false);
	process.env.INTEGRATION_SECRETS_KEY = Buffer.alloc(32, 8).toString("base64");
	assert.notEqual(tokens.getPaymentChargeToken(chargeId), token);
	delete process.env.INTEGRATION_SECRETS_KEY;
	assert.throws(() => tokens.getPaymentChargeToken(chargeId), /INTEGRATION_SECRETS_KEY/);
});

test("public API looks up the SHA-256 hash and rejects missing or mismatched tokens", async (t) => {
	fixtureEnvironment(t);
	const token = tokens.getPaymentChargeToken("charge");
	const hash = tokens.hashPaymentChargeToken(token);
	const charge = {
		id: "charge",
		tokenPublicoHash: hash,
		status: "ABERTA",
		dataExpiracao: null,
		organizacao: { nome: "Loja" },
		integracao: { configuracao: { tipo: "PAGARME" } },
		venda: { itens: [] },
	};
	let result: typeof charge | null = charge;
	let lookedUpHash: unknown;
	const route = loadService("app/api/payment-charges/public/[token]/route.ts", {
		"@/lib/app-api": { appApiHandler: ({ GET, POST }: any) => GET ?? POST },
		"@/lib/http/rate-limit": { createPublicRequestLimiter: () => ({ allow: () => true }) },
		"@/lib/payment-charges/tokens": tokens,
		"@/lib/payment-charges/register": {},
		"@/lib/validation": { isValidCPF: () => true },
		"@/schemas/payment-charges": { PaymentChargePayerSchema },
		"@/services/drizzle": { db: { query: { paymentCharges: { findFirst: async () => result } } } },
		"@/services/drizzle/schema": { paymentCharges: { tokenPublicoHash: "hash-column" } },
		"drizzle-orm": {
			eq: (_column: unknown, value: unknown) => {
				lookedUpHash = value;
				return value;
			},
		},
		"next/server": { NextResponse: { json: (value: unknown) => value } },
	});
	const request = (value: string) => ({ nextUrl: new URL(`https://example.test/api/payment-charges/public/${value}`), headers: new Headers() });
	assert.equal((await route.GET(request(token))).data.id, "charge");
	assert.equal(lookedUpHash, hash);
	result = null;
	await assert.rejects(route.GET(request(tokens.getPaymentChargeToken("wrong-charge"))), { statusCode: 404 });
	// Defense in depth: even an inconsistent query result must fail its constant-time hash check.
	result = charge;
	await assert.rejects(route.GET(request(tokens.getPaymentChargeToken("wrong-charge"))), { statusCode: 404 });
	process.env.INTEGRATION_SECRETS_KEY = Buffer.alloc(32, 8).toString("base64");
	// The old token still finds its stored hash, but rotation revokes the public bearer link.
	await assert.rejects(route.GET(request(token)), { statusCode: 404 });
});

test("registration resumed without a browser derives the checkout return URL from the charge", async (t) => {
	fixtureEnvironment(t);
	let registration: any;
	const service = loadService("lib/payment-charges/register.ts", {
		"@/services/drizzle": {
			db: {
				query: {
					paymentChargeOrders: {
						findFirst: async () => ({
							id: "order",
							cobrancaId: "charge",
							integracaoId: "integration",
							status: "PENDENTE_REGISTRO",
							cobranca: {},
						}),
					},
				},
			},
		},
		"@/services/drizzle/schema": { paymentCharges: {}, paymentChargeOrders: {} },
		"./providers": {
			getPaymentChargeProvider: () => ({
				register: async (input: unknown) => {
					registration = input;
					return {};
				},
			}),
		},
		"./create": { loadChargeIntegration: async () => ({ integration: { id: "integration", tipo: "PAGARME" }, config: {} }) },
		"./observe": { observePaymentCharge: async () => {} },
		"./providers/errors": {},
		"./tokens": tokens,
		"@/lib/integrations/bradesco/contracts": {},
	});
	await service.synchronizePaymentChargeOrder("org", "order");
	assert.equal(registration.cobrancaId, "charge");
	assert.equal(registration.urlRetorno, tokens.buildPaymentChargePublicUrl("charge"));
});
