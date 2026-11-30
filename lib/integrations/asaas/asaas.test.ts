import assert from "node:assert/strict";
import test from "node:test";
import { createAsaasPaymentChargeProvider } from "../../payment-charges/providers/asaas";
import { AsaasPaymentSchema, buildAsaasPayment, mapAsaasPayment } from "./mapping";
import { createAsaasClient, AsaasRequestError } from "./client";
import { encryptIntegrationSecret } from "../secrets";
import { resolvePaymentChargeObservation } from "../../payment-charges/state-machine";
import { PaymentChargeProviderError } from "../../payment-charges/providers/errors";
import type { TRegisterChargeOrderInput } from "../../payment-charges/providers/types";

const payment = {
	id: "pay_test",
	externalReference: "registro",
	status: "PENDING",
	value: 100,
	netValue: 98,
	billingType: "PIX",
	invoiceUrl: "https://www.asaas.com/i/test",
	creditDate: "2026-12-01",
};
const input: TRegisterChargeOrderInput = {
	integracaoId: "integration",
	registroId: "registro",
	numeroProvedor: 42,
	provedorPedidoId: null,
	dataInsercao: new Date("2026-11-29T12:00:00Z"),
	valor: 100,
	moeda: "BRL",
	cobrancaId: "charge",
	metodosAceitos: ["PIX"],
	parcelasMaximas: 1,
	pagador: { versao: 1, nome: "Cliente", documento: "12345678901", email: null, telefone: null, endereco: null },
	divisao: null,
	dataVencimento: null,
	dataExpiracao: null,
	urlRetorno: "https://example.com/return",
	configuracao: {
		tipo: "ASAAS",
		ambiente: "SANDBOX",
		contaAsaasId: "wallet",
		contaFinanceiraId: "clearing",
		chaveSecreta: { versao: 1, cifra: "fixture" },
		webhookSegredoHash: "hash",
		cobranca: { metodos: ["PIX", "BOLETO", "CARTAO_CREDITO"], prazoVencimentoDias: 3 },
	},
};
input.reserveMutation = async () => {};
const ref = { ...input, provedorPedidoId: payment.id };
function provider(request: (path: string, method?: string, body?: unknown) => Promise<unknown>) {
	return createAsaasPaymentChargeProvider(() => ({ request }));
}
test("mapping distinguishes pending/overdue, confirmed/received, deleted and refunded", () => {
	for (const status of ["PENDING", "OVERDUE", "AWAITING_RISK_ANALYSIS"]) assert.equal(mapAsaasPayment({ ...payment, status }).status, "REGISTRADO");
	for (const status of [
		"CONFIRMED",
		"RECEIVED",
		"REFUND_REQUESTED",
		"REFUND_IN_PROGRESS",
		"CHARGEBACK_REQUESTED",
		"CHARGEBACK_DISPUTE",
		"AWAITING_CHARGEBACK_REVERSAL",
	])
		assert.equal(mapAsaasPayment({ ...payment, status }).status, "PAGO");
	assert.equal(mapAsaasPayment({ ...payment, deleted: true }).status, "CANCELADO");
	assert.equal(mapAsaasPayment({ ...payment, status: "REFUNDED" }).status, "ESTORNADO");
	assert.equal(mapAsaasPayment({ ...payment, status: "RECEIVED", deleted: true }).status, "PAGO");
	assert.throws(() => mapAsaasPayment({ ...payment, status: "RECEIVED_IN_CASH" }), /conciliação/);
	assert.throws(() => mapAsaasPayment({ ...payment, status: "RECEIVED", billingType: "RECEIVED_IN_CASH" }), /conciliação/);
	assert.throws(() => mapAsaasPayment({ ...payment, status: "UNKNOWN_STATE" }));
});
test("gross payment and actual method reach shared divergence checks; no made-up date", () => {
	for (const [billingType, method] of [
		["PIX", "PIX"],
		["BOLETO", "BOLETO"],
		["CREDIT_CARD", "CARTAO_CREDITO"],
	]) {
		const observation = mapAsaasPayment({ ...payment, status: "RECEIVED", value: 99, billingType });
		assert.equal(observation.metodo, method);
		assert.equal(observation.valorPago, 99);
		assert.equal(observation.dataPagamento, null);
		assert.deepEqual(
			resolvePaymentChargeObservation({ status: "ABERTA", valor: 100, metodosAceitos: ["PIX", "BOLETO", "CARTAO_CREDITO"], observation }),
			{ kind: "TRANSITION", nextStatus: "INCERTA" },
		);
	}
	assert.equal(mapAsaasPayment({ ...payment, status: "RECEIVED", refunds: [{ status: "DONE", value: 20 }] }).provedorStatus, "PARTIALLY_REFUNDED");
});
test("registration is one-off, disables inherited interest and uses stable local reference", () => {
	const body = buildAsaasPayment({ ...input, urlRetorno: "https://www.recompracrm.com.br/pagamento/token" }, "cus_test");
	// Asaas rejects a successUrl outside the store account's registered domain.
	assert.equal("callback" in body, false);
	assert.equal(body.externalReference, "registro");
	assert.equal(body.value, 100);
	assert.equal(body.dueDate, "2026-12-02");
	assert.equal(buildAsaasPayment({ ...input, dataInsercao: new Date("2026-11-30T02:00:00Z") }, "cus_test").dueDate, "2026-12-02");
	assert.equal(body.customer, "cus_test");
	assert.deepEqual(body.interest, { value: 0 });
	assert.throws(() => buildAsaasPayment({ ...input, metodosAceitos: ["PIX", "CARTAO_CREDITO"] }, "cus_test"), PaymentChargeProviderError);
});

test("pending refund authorization remains paid, surfaces its status and never submits twice", async () => {
	for (const status of ["PENDING", "AWAITING_CRITICAL_ACTION_AUTHORIZATION"]) {
		const payload = { ...payment, status: "RECEIVED", refunds: [{ status, value: 100 }] };
		const observation = mapAsaasPayment(payload);
		assert.equal(observation.status, "PAGO");
		assert.equal(observation.provedorStatus, status === "PENDING" ? "REFUND_IN_PROGRESS" : status);
		const api = provider(async (_path, method) => {
			assert.equal(method, undefined);
			return payload;
		});
		assert.equal((await api.refund!({ ...ref, estornoEnviadoEm: new Date() }, 100)).status, "PAGO");
	}
});
test("lookup paginates and rejects ignored filters and duplicate references without writes", async () => {
	let reads = 0;
	const api = provider(async (path, method) => {
		assert.equal(method, undefined);
		reads++;
		return reads === 1 ? { hasMore: true, data: [{ ...payment, externalReference: "other" }] } : { hasMore: false, data: [payment] };
	});
	assert.equal((await api.lookup(input))?.provedorPedidoId, payment.id);
	assert.equal(reads, 2);
	assert.equal(await provider(async () => ({ hasMore: false, data: [] })).lookup(input), null);
	await assert.rejects(provider(async () => ({ hasMore: false, data: [payment, { ...payment, id: "pay_other" }] })).lookup(input));
});
test("registration recovers lost response and refuses blind repeat after an ambiguous attempt", async () => {
	assert.equal(
		(await provider(async () => ({ hasMore: false, data: [payment] })).register({ ...input, registroEnviadoEm: new Date() })).status,
		"REGISTRADO",
	);
	const missing = provider(async () => ({ hasMore: false, data: [] }));
	await assert.rejects(missing.register({ ...input, registroEnviadoEm: new Date() }));
	await assert.rejects(missing.lookup({ ...input, registroEnviadoEm: new Date() }));
});
test("register reuses matching customer and issues a single payment", async () => {
	const writes: unknown[] = [];
	const api = provider(async (path, method, body) => {
		if (path.startsWith("/payments?")) return { hasMore: false, data: [] };
		if (path.startsWith("/customers?")) return { data: [{ id: "cus_test", cpfCnpj: input.pagador!.documento }] };
		assert.equal(path, "/payments");
		assert.equal(method, "POST");
		writes.push(body);
		return payment;
	});
	assert.equal((await api.register(input)).status, "REGISTRADO");
	assert.equal(writes.length, 1);
});
test("known payment must belong to the local registration", async () => {
	await assert.rejects(provider(async () => ({ ...payment, externalReference: "other" })).fetch(ref));
});
test("cancel never refunds, re-fetches and lets payment win the race", async () => {
	for (const paid of [false, true]) {
		let removed = false;
		const api = provider(async (path, method) => {
			if (method === "DELETE") {
				removed = true;
				return { deleted: true };
			}
			return { ...payment, deleted: removed && !paid, status: removed && paid ? "RECEIVED" : "PENDING" };
		});
		assert.equal((await api.cancel(ref)).status, paid ? "PAGO" : "CANCELADO");
		assert.equal(removed, true);
	}
	assert.equal(
		(
			await provider(async (_path, method) => {
				assert.equal(method, undefined);
				return { ...payment, status: "RECEIVED" };
			}).cancel(ref)
		).status,
		"PAGO",
	);
});
test("refund accepts only exact paid amount and avoids duplicate pending or ambiguous refunds", async () => {
	let refunded = false;
	const api = provider(async (_path, method, body) => {
		if (method === "POST") {
			assert.deepEqual(body, { value: 100 });
			refunded = true;
		}
		return { ...payment, status: refunded ? "REFUNDED" : "RECEIVED" };
	});
	assert.equal((await api.refund!(ref, 100)).status, "ESTORNADO");
	for (const patch of [{ value: 90 }, { billingType: "BOLETO" }, { refunds: [{ status: "DONE", value: 10 }] }])
		await assert.rejects(provider(async () => ({ ...payment, status: "RECEIVED", ...patch })).refund!(ref, 100), PaymentChargeProviderError);
	assert.equal((await provider(async () => ({ ...payment, status: "REFUND_IN_PROGRESS" })).refund!(ref, 100)).status, "PAGO");
	await assert.rejects(provider(async () => ({ ...payment, status: "RECEIVED" })).refund!({ ...ref, estornoEnviadoEm: new Date() }, 100));
});

test("durable reservations precede writes, survive lost responses and reject concurrent creates", async () => {
	let registrationSent: Date | null = null,
		refundSent: Date | null = null,
		writes = 0;
	const reserveMutation = async (operation: "REGISTRO" | "ESTORNO") => {
		if (operation === "REGISTRO") {
			if (registrationSent) throw new Error("reserved");
			registrationSent = new Date();
		} else {
			if (refundSent) throw new Error("reserved");
			refundSent = new Date();
		}
	};
	const api = provider(async (path, method) => {
		if (path.startsWith("/payments?")) return { hasMore: false, data: [] };
		if (path.startsWith("/customers?")) return { data: [{ id: "cus_test", cpfCnpj: input.pagador!.documento }] };
		if (method === "POST") {
			assert.ok(path.endsWith("/refund") ? refundSent : registrationSent);
			writes++;
			throw new Error("lost response");
		}
		return { ...payment, status: "RECEIVED" };
	});
	await Promise.allSettled([api.register({ ...input, reserveMutation }), api.register({ ...input, reserveMutation })]);
	assert.equal(writes, 1);
	await assert.rejects(api.register({ ...input, registroEnviadoEm: registrationSent, reserveMutation }));
	assert.equal(writes, 1);
	await assert.rejects(api.refund!({ ...ref, reserveMutation }, 100));
	assert.equal(writes, 2);
	await assert.rejects(api.refund!({ ...ref, estornoEnviadoEm: refundSent, reserveMutation }, 100));
	assert.equal(writes, 2);
});
test("fees wait for available funds/netValue and use gross minus net", async () => {
	for (const p of [
		{ ...payment, status: "CONFIRMED" },
		{ ...payment, status: "RECEIVED", netValue: null },
	])
		assert.deepEqual(await provider(async () => p).fetchFees!(ref), []);
	const fees = await provider(async () => ({ ...payment, status: "RECEIVED" })).fetchFees!(ref);
	assert.equal(fees[0].valor, 2);
	assert.equal(fees[0].referencia, payment.id);
});
test("HTTP wrapper uses correct host, encrypted token and safe error classification", async () => {
	process.env.INTEGRATION_SECRETS_KEY = Buffer.alloc(32, 7).toString("base64");
	const secret = encryptIntegrationSecret("fixture-api-key");
	for (const ambiente of ["SANDBOX", "PRODUCAO"] as const) {
		const api = createAsaasClient({ ambiente, chaveSecreta: secret }, async (url, options) => {
			assert.ok(String(url).startsWith(ambiente === "SANDBOX" ? "https://api-sandbox.asaas.com/v3" : "https://api.asaas.com/v3"));
			assert.ok(options);
			assert.equal((options.headers as Record<string, string>).access_token, "fixture-api-key");
			return Response.json({ data: [] });
		});
		await api.request("/wallets/");
	}
	for (const status of [400, 401, 429, 500])
		await assert.rejects(
			createAsaasClient({ ambiente: "SANDBOX", chaveSecreta: secret }, async () => new Response("sensitive body", { status })).request("/payments"),
			(error) => error instanceof AsaasRequestError && error.definitive === (status === 400) && !error.message.includes("sensitive"),
		);
	await assert.rejects(
		createAsaasClient({ ambiente: "SANDBOX", chaveSecreta: secret }, async () =>
			Response.json(
				{ errors: [{ code: "invalid_billingType", description: "CPF 52998224725 sensitive" }, { code: "bad code <script>" }] },
				{ status: 400 },
			),
		).request("/customers?cpfCnpj=52998224725", "POST", {}),
		(error) =>
			error instanceof AsaasRequestError &&
			error.message === "Solicitação Asaas não concluída (POST /customers · 400: invalid_billingType)." &&
			!error.message.includes("sensitive") &&
			!error.message.includes("52998224725"),
	);
});
test("sanitization drops provider secrets", () => {
	assert.equal("secret" in AsaasPaymentSchema.parse({ ...payment, secret: "never persist" }), false);
});
