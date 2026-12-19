import assert from "node:assert/strict";
import test from "node:test";
import { shouldReconcileAfterPaymentObservation, shouldWritePaymentObservation } from "./payment-observation";

const MINUTE = 60 * 1000;

test("reconciles when the payment status changes, even inside the window", () => {
	assert.equal(shouldReconcileAfterPaymentObservation({ previousStatus: "VERIFICADO", payment: "PENDENTE", lastReconcileAt: 0, now: MINUTE }), true);
	assert.equal(shouldReconcileAfterPaymentObservation({ previousStatus: undefined, payment: "VERIFICADO", lastReconcileAt: 0, now: MINUTE }), true);
});

test("reconciles an unchanged status the first time this instance sees the organization", () => {
	assert.equal(shouldReconcileAfterPaymentObservation({ previousStatus: "VERIFICADO", payment: "VERIFICADO", lastReconcileAt: undefined, now: 0 }), true);
});

test("skips an unchanged status inside the window and reconciles once it elapses", () => {
	assert.equal(shouldReconcileAfterPaymentObservation({ previousStatus: "VERIFICADO", payment: "VERIFICADO", lastReconcileAt: 0, now: 9 * MINUTE }), false);
	assert.equal(shouldReconcileAfterPaymentObservation({ previousStatus: "VERIFICADO", payment: "VERIFICADO", lastReconcileAt: 0, now: 10 * MINUTE }), true);
});

test("writes the payment when the status changes or has no timestamp", () => {
	assert.equal(shouldWritePaymentObservation({ previousStatus: "PENDENTE", previousUpdatedAt: new Date(0).toISOString(), payment: "VERIFICADO", observedAt: MINUTE }), true);
	assert.equal(shouldWritePaymentObservation({ previousStatus: undefined, previousUpdatedAt: undefined, payment: "VERIFICADO", observedAt: 0 }), true);
	assert.equal(shouldWritePaymentObservation({ previousStatus: "VERIFICADO", previousUpdatedAt: "invalid", payment: "VERIFICADO", observedAt: 0 }), true);
});

test("skips an unchanged payment inside the refresh window and writes once it elapses", () => {
	const previousUpdatedAt = new Date(0).toISOString();
	assert.equal(shouldWritePaymentObservation({ previousStatus: "VERIFICADO", previousUpdatedAt, payment: "VERIFICADO", observedAt: MINUTE }), false);
	assert.equal(shouldWritePaymentObservation({ previousStatus: "VERIFICADO", previousUpdatedAt, payment: "VERIFICADO", observedAt: 2 * MINUTE }), true);
	// Status mais velho que o gravado (fora de ordem) não regrava.
	assert.equal(shouldWritePaymentObservation({ previousStatus: "VERIFICADO", previousUpdatedAt: new Date(5 * MINUTE).toISOString(), payment: "VERIFICADO", observedAt: MINUTE }), false);
});
