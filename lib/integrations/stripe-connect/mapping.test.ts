import assert from "node:assert/strict";
import test from "node:test";
import { buildStripeSession, mapStripeSession } from "./mapping";
import { stripeInput, stripeSession, paidStripeSession } from "./fixtures";
import { resolvePaymentChargeObservation } from "../../payment-charges/state-machine";
import { PaymentChargeProviderError } from "../../payment-charges/providers/errors";

test("open and expired sessions map without payment evidence", () => {
	assert.equal(mapStripeSession(stripeSession()).status, "REGISTRADO");
	assert.equal(mapStripeSession(stripeSession({ status: "expired" })).status, "EXPIRADO");
	assert.equal(mapStripeSession(stripeSession()).valorPago, null);
});
test("paid uses expanded amount_received and actual charge method", () => {
	for (const [type, method] of [
		["card", "CARTAO_CREDITO"],
		["pix", "PIX"],
		["boleto", "BOLETO"],
	]) {
		const observed = mapStripeSession(paidStripeSession({}, { payment_method_details: { type } }));
		assert.equal(observed.status, "PAGO");
		assert.equal(observed.valorPago, 100);
		assert.equal(observed.metodo, method);
		assert.equal(observed.parcelas, 1);
	}
});
test("complete unpaid boleto remains registered, exposes voucher and clears Checkout expiry", () => {
	const observed = mapStripeSession(
		stripeSession({
			status: "complete",
			url: null,
			payment_intent: {
				status: "requires_action",
				next_action: { boleto_display_details: { hosted_voucher_url: "https://payments.stripe.com/voucher/test" } },
			},
		}),
	);
	assert.equal(observed.status, "REGISTRADO");
	assert.equal(observed.artefatos?.urlPagamento, "https://payments.stripe.com/voucher/test");
	assert.equal(observed.dataExpiracao, null);
});
test("fully refunded becomes ESTORNADO, partial and pending refunds remain PAGO", () => {
	assert.equal(mapStripeSession(paidStripeSession({}, { refunded: true, amount_refunded: 10000 })).status, "ESTORNADO");
	const partial = mapStripeSession(paidStripeSession({}, { amount_refunded: 1000 }));
	assert.equal(partial.status, "PAGO");
	assert.equal(partial.provedorStatus, "partially_refunded");
	const pending = mapStripeSession(paidStripeSession({}, { refunds: { data: [{ status: "pending" }] } }));
	assert.equal(pending.status, "PAGO");
	assert.equal(pending.provedorStatus, "refund_pending");
});
test("disputed remains paid and marks the admin warning", () => {
	const observed = mapStripeSession(paidStripeSession({}, { disputed: true }));
	assert.equal(observed.status, "PAGO");
	assert.equal(observed.provedorStatus, "disputed");
});
test("divergent or missing paid amount becomes INCERTA in the shared state machine", () => {
	for (const intent of [{ amount_received: 9000 }, { amount_received: 11000 }, { amount_received: undefined }]) {
		const observation = mapStripeSession(paidStripeSession(intent));
		assert.equal(observation.status, "PAGO");
		assert.deepEqual(resolvePaymentChargeObservation({ status: "ABERTA", valor: 100, metodosAceitos: ["CARTAO_CREDITO"], observation }), {
			kind: "TRANSITION",
			nextStatus: "INCERTA",
		});
	}
});
test("registration includes BRL cents, references, return URLs, upfront card and optional payer", () => {
	const body = buildStripeSession(
		{ ...stripeInput, pagador: { versao: 1, nome: "Cliente", documento: null, email: "cliente@example.com", telefone: null, endereco: null } },
		1800000000000,
	);
	assert.equal(body.client_reference_id, "42");
	assert.deepEqual(body.metadata, { registroId: "registro", cobrancaId: "cobranca" });
	assert.equal(body.line_items?.[0].price_data?.unit_amount, 10000);
	assert.equal(body.line_items?.[0].price_data?.currency, "brl");
	assert.equal(body.success_url, stripeInput.urlRetorno);
	assert.equal(body.cancel_url, stripeInput.urlRetorno);
	assert.equal(body.customer_email, "cliente@example.com");
	assert.equal(body.payment_method_options?.card?.installments?.enabled, false);
	assert.equal(body.payment_intent_data?.application_fee_amount, undefined);
});
test("expiry clamps to 30 minutes–24 hours; nonzero platform fee is in cents", () => {
	if (stripeInput.configuracao.tipo !== "STRIPE_CONNECT") throw new Error();
	for (const [minutes, seconds] of [
		[1, 1800],
		[3000, 86400],
	]) {
		const body = buildStripeSession(
			{
				...stripeInput,
				configuracao: {
					...stripeInput.configuracao,
					cobranca: { ...stripeInput.configuracao.cobranca, validadeRegistroMinutos: minutes },
					taxaPlataformaBps: 100,
				},
			},
			1800000000000,
		);
		assert.equal(body.expires_at, 1800000000 + seconds);
		assert.equal(body.payment_intent_data?.application_fee_amount, 100);
	}
});
test("boleto limits fail definitively before transport", () => {
	for (const valor of [4.99, 50000])
		assert.throws(
			() => buildStripeSession({ ...stripeInput, valor, metodosAceitos: ["BOLETO"] }),
			(error) => error instanceof PaymentChargeProviderError && error.definitive,
		);
	for (const valor of [5, 49999.99]) assert.doesNotThrow(() => buildStripeSession({ ...stripeInput, valor, metodosAceitos: ["BOLETO"] }));
});
