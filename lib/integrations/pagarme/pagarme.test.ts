import assert from "node:assert/strict";
import test from "node:test";
import { buildPagarmeOrder, mapPagarmeOrder, pagarmeExpiration } from "./mapping";
import { createPagarmeClient, PagarmeRequestError } from "./client";
import { encryptIntegrationSecret } from "@/lib/integrations/secrets";
import { createPublicRequestLimiter } from "@/lib/http/rate-limit";
import type { TPagarmeIntegrationConfig } from "@/schemas/integrations";
import { isCheckoutPaymentSplitValid, getDefaultCheckoutPaymentSplit } from "@/lib/payments/schemas";

const config: TPagarmeIntegrationConfig = {
	tipo: "PAGARME",
	ambiente: "SANDBOX",
	contaPagarmeId: "acct",
	modeloConta: "CONTA_PROPRIA",
	recebedorId: null,
	chaveSecreta: { versao: 1, cifra: "fixture" },
	webhookSegredoHash: "hash",
	contaFinanceiraId: "clearing",
	cobranca: { metodos: ["PIX", "CARTAO_CREDITO"], parcelasMaximas: 3, parcelasSemJuros: 3, validadeRegistroMinutos: 60, validadeLinkHoras: null },
};
const order = {
	id: "or_order",
	code: "42",
	status: "paid",
	secret: "must not survive",
	customer: { document: "sensitive" },
	checkouts: [{ payment_url: "https://checkout.pagar.me/fixture", expires_at: "2026-12-01T00:00:00Z" }],
	charges: [
		{
			id: "ch_new_after_antifraud",
			status: "paid",
			amount: 12345,
			paid_amount: 12345,
			paid_at: "2026-11-28T15:00:00Z",
			payment_method: "credit_card",
			last_transaction: { installments: 3, card: { number: "sensitive" } },
		},
	],
};

test("Pagar.me observation uses order identity, cents and an explicit allowlist", () => {
	const observation = mapPagarmeOrder(order);
	assert.equal(observation.provedorPedidoId, "or_order");
	assert.equal(observation.status, "PAGO");
	assert.equal(observation.valorPago, 123.45);
	assert.equal(observation.metodo, "CARTAO_CREDITO");
	assert.equal(observation.parcelas, 3);
	assert.doesNotMatch(JSON.stringify(observation), /sensitive|ch_new|secret|customer/);
});
test("decline leaves the durable charge payable and full refund is observed distinctly", () => {
	assert.equal(mapPagarmeOrder({ ...order, status: "failed", charges: [{ ...order.charges[0], status: "failed" }] }).status, "REGISTRADO");
	assert.equal(mapPagarmeOrder({ ...order, status: "canceled", charges: [{ ...order.charges[0], status: "refunded" }] }).status, "ESTORNADO");
	assert.equal(mapPagarmeOrder({ ...order, status: "canceled", charges: [] }).status, "CANCELADO");
});
test("unknown payment methods remain null and cannot authorize consumption", () => {
	assert.equal(mapPagarmeOrder({ ...order, charges: [{ ...order.charges[0], payment_method: "new_method" }] }).metodo, null);
	assert.throws(() => mapPagarmeOrder({ ...order, id: "ch_wrong_identity" }));
});
test("checkout payload is a single exact-value order with installments and isolated expiry units", () => {
	const payload = buildPagarmeOrder({
		configuracao: config,
		integracaoId: "integration",
		registroId: "registry",
		numeroProvedor: 42,
		provedorPedidoId: null,
		cobrancaId: "charge",
		valor: 123.45,
		moeda: "BRL",
		metodosAceitos: ["PIX", "CARTAO_CREDITO"],
		parcelasMaximas: 3,
		pagador: { versao: 1, nome: "Maria", documento: "52998224725", email: "maria@example.test", telefone: "5511999998888", endereco: null },
		divisao: null,
		dataExpiracao: null,
		dataVencimento: null,
		urlRetorno: "https://example.test/pagamento/fixture",
	});
	assert.equal(payload.code, "42");
	assert.equal(payload.items[0].amount, 12345);
	assert.equal(payload.customer.phones.mobile_phone.area_code, "11");
	assert.deepEqual(payload.payments[0].checkout.credit_card.installments, [
		{ number: 1, total: 12345 },
		{ number: 2, total: 12345 },
		{ number: 3, total: 12345 },
	]);
	assert.equal(payload.payments[0].payment_method, "checkout");
	assert.equal(pagarmeExpiration(60, "checkout"), 60);
	assert.equal(pagarmeExpiration(60, "pix"), 3600);
});
test("transport fixture verifies Basic auth and environment without network or production env", async () => {
	const previous = process.env.INTEGRATION_SECRETS_KEY;
	process.env.INTEGRATION_SECRETS_KEY = Buffer.alloc(32, 7).toString("base64");
	try {
		let called = 0;
		const client = createPagarmeClient({ ...config, chaveSecreta: encryptIntegrationSecret("sk_test_fixture") }, async (url, init) => {
			called++;
			assert.equal(url, "https://sdx-api.pagar.me/core/v5/orders/or_fixture");
			assert.equal(new Headers(init?.headers).get("Authorization"), `Basic ${Buffer.from("sk_test_fixture:").toString("base64")}`);
			assert.equal(init?.cache, "no-store");
			return new Response(JSON.stringify({ id: "or_fixture" }), { status: 200 });
		});
		assert.deepEqual(await client.getOrder("or_fixture"), { id: "or_fixture" });
		assert.equal(called, 1);
		const failed = createPagarmeClient(
			{ ...config, chaveSecreta: encryptIntegrationSecret("secret") },
			async () => new Response("sensitive provider response", { status: 401 }),
		);
		await assert.rejects(
			failed.getOrder("or_fixture"),
			(error: unknown) => error instanceof PagarmeRequestError && !error.message.includes("sensitive"),
		);
	} finally {
		if (previous === undefined) delete process.env.INTEGRATION_SECRETS_KEY;
		else process.env.INTEGRATION_SECRETS_KEY = previous;
	}
});
test("public limiter rejects a burst and frees expired windows without unbounded growth", () => {
	const limiter = createPublicRequestLimiter({ limit: 2, windowMs: 100, maxKeys: 1 });
	assert.equal(limiter.allow("ip", 0), true);
	assert.equal(limiter.allow("ip", 1), true);
	assert.equal(limiter.allow("ip", 2), false);
	assert.equal(limiter.allow("other", 3), false);
	assert.equal(limiter.allow("other", 101), true);
});
test("remote checkout legs exclude terminals, immediate settlement and unsupported methods", () => {
	const payment = getDefaultCheckoutPaymentSplit({
		metodo: "A_DEFINIR",
		efetivacaoTipo: "PENDENTE",
		valor: 100,
		cobrancaRemota: { integracaoId: "integration", metodosAceitos: ["PIX", "CARTAO_CREDITO"] },
	});
	const context = { hasLinkedClient: false };
	assert.equal(isCheckoutPaymentSplitValid(payment, context), true);
	assert.equal(isCheckoutPaymentSplitValid({ ...payment, dispositivoId: "terminal" }, context), false);
	assert.equal(isCheckoutPaymentSplitValid({ ...payment, efetivacaoTipo: "IMEDIATA" }, context), false);
	assert.equal(
		isCheckoutPaymentSplitValid({ ...payment, cobrancaRemota: { integracaoId: "integration", metodosAceitos: ["DINHEIRO"] } }, context),
		false,
	);
	assert.equal(
		isCheckoutPaymentSplitValid({ ...payment, cobrancaRemota: { integracaoId: "integration", metodosAceitos: ["BOLETO"] } }, context),
		false,
	);
});
test("a payment with a different amount is observed as paid with the received value", () => {
	const underpaid = mapPagarmeOrder({ ...order, status: "pending", charges: [{ ...order.charges[0], status: "underpaid", paid_amount: 10000 }] });
	assert.equal(underpaid.status, "PAGO");
	assert.equal(underpaid.valorPago, 100);
	assert.equal(underpaid.provedorStatus, "underpaid");
	const overpaid = mapPagarmeOrder({ ...order, charges: [{ ...order.charges[0], status: "overpaid", paid_amount: 15000 }] });
	assert.equal(overpaid.status, "PAGO");
	assert.equal(overpaid.valorPago, 150);
	const chargeback = mapPagarmeOrder({ ...order, charges: [{ ...order.charges[0], status: "chargedback" }] });
	assert.equal(chargeback.status, "PAGO");
	assert.equal(chargeback.provedorStatus, "chargedback");
});
