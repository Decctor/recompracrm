import assert from "node:assert/strict";
import test from "node:test";
import { PaymentChargeStatusEnum, PaymentChargeOrderStatusEnum } from "@/schemas/enums";
import type { TPaymentChargeObservation } from "@/schemas/payment-charges";
import {
	canTransitionPaymentCharge,
	canTransitionPaymentChargeOrder,
	resolvePaymentChargeObservation,
	resolvePaymentChargeOrderObservation,
	isOpenPaymentChargeStatus,
	isOpenPaymentChargeOrderStatus,
} from "./state-machine";

const paid: TPaymentChargeObservation = {
	versao: 1,
	status: "PAGO",
	provedorStatus: "paid",
	provedorPedidoId: "order-1",
	valorPago: 10,
	metodo: "PIX",
	parcelas: 1,
	dataPagamento: "2026-11-28T12:00:00Z",
	artefatos: null,
};

test("all charge and order transitions are explicit, monotonic and never self-transitions", () => {
	for (const status of PaymentChargeStatusEnum.options) {
		assert.equal(canTransitionPaymentCharge(status, status), false);
		assert.equal(isOpenPaymentChargeStatus(status), ["ABERTA", "PAGA", "INCERTA"].includes(status));
	}
	for (const status of PaymentChargeOrderStatusEnum.options) {
		assert.equal(canTransitionPaymentChargeOrder(status, status), false);
		assert.equal(isOpenPaymentChargeOrderStatus(status), ["PENDENTE_REGISTRO", "REGISTRADO"].includes(status));
	}
	assert.equal(canTransitionPaymentCharge("PAGA", "CONSUMIDA"), true);
	assert.equal(canTransitionPaymentCharge("CONSUMIDA", "ESTORNADA"), true);
	assert.equal(canTransitionPaymentCharge("INCERTA", "PAGA"), false);
});

test("every observation in every order state resolves according to the transition graph", () => {
	for (const status of PaymentChargeOrderStatusEnum.options) {
		for (const next of PaymentChargeOrderStatusEnum.options) {
			const result = resolvePaymentChargeOrderObservation({ status, observation: { ...paid, status: next } });
			assert.equal(result.kind, status === next ? "NOOP" : canTransitionPaymentChargeOrder(status, next) ? "TRANSITION" : "CONFLICT");
		}
	}
});

test("every observation in every charge state: refusals and order expiration leave charge open", () => {
	for (const status of PaymentChargeStatusEnum.options) {
		for (const next of PaymentChargeOrderStatusEnum.options) {
			const result = resolvePaymentChargeObservation({ status, valor: 10, metodosAceitos: ["PIX"], observation: { ...paid, status: next } });
			if (next !== "PAGO" && next !== "ESTORNADO") assert.deepEqual(result, { kind: "NOOP" });
			if (next === "ESTORNADO") assert.equal(result.kind, status === "CONSUMIDA" ? "TRANSITION" : status === "ESTORNADA" ? "NOOP" : "CONFLICT");
		}
	}
});

test("matching paid query settles only an open charge; mismatches require reconciliation", () => {
	const resolve = (observation: TPaymentChargeObservation) =>
		resolvePaymentChargeObservation({ status: "ABERTA", valor: 10, metodosAceitos: ["PIX"], observation });
	assert.deepEqual(resolve(paid), { kind: "TRANSITION", nextStatus: "PAGA" });
	for (const observation of [
		{ ...paid, valorPago: 11 },
		{ ...paid, valorPago: null },
		{ ...paid, metodo: "BOLETO" as const },
		{ ...paid, metodo: null },
		{ ...paid, valorPago: Number.NaN },
	]) {
		assert.deepEqual(resolve(observation), { kind: "TRANSITION", nextStatus: "INCERTA" });
	}
});

test("late and second payments are excess; same order replay is a no-op", () => {
	for (const status of ["PAGA", "CONSUMIDA", "CANCELADA", "EXPIRADA", "ESTORNADA"] as const) {
		assert.deepEqual(resolvePaymentChargeObservation({ status, valor: 10, metodosAceitos: ["PIX"], observation: paid }), {
			kind: "CONFLICT",
			pagamentoExcedente: true,
		});
		assert.deepEqual(resolvePaymentChargeObservation({ status, valor: 10, metodosAceitos: ["PIX"], observation: paid, repeatedPayment: true }), {
			kind: "NOOP",
		});
	}
	assert.equal(canTransitionPaymentChargeOrder("EXPIRADO", "PAGO"), true);
	assert.equal(canTransitionPaymentChargeOrder("PENDENTE_REGISTRO", "PAGO"), true);
});
