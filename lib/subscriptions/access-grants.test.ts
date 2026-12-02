import assert from "node:assert/strict";
import { test } from "node:test";
import { SUBSCRIPTION_GRACE_PERIOD_DAYS, hasAccessBeyondTrial, isTrialSubscriptionAccess, resolveSubscriptionAccess } from "@/config";
import { grantRequiresReason, suggestManualPaymentPeriod } from "@/lib/subscriptions/manual-billing";

/**
 * Isenção, cortesia e cobrança fora do Stripe (lib/subscriptions/manual-billing.ts) na decisão única
 * de acesso. O `now` é fixo: as regras de carência contam dias inteiros.
 */

const NOW = new Date("2026-12-02T15:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const days = (count: number) => new Date(NOW.getTime() + count * DAY_MS);

type TAccessInput = Parameters<typeof resolveSubscriptionAccess>[0];
const base: TAccessInput = {
	stripeStatus: null,
	stripeStatusChangedAt: null,
	trialStart: days(-90),
	trialEnd: days(-75),
	paidPeriodEnd: null,
	provisionalAccessEnd: null,
	billingMode: "STRIPE",
	manualPaidPeriodEnd: null,
	exempt: false,
	courtesyEnd: null,
};
const resolve = (overrides: Partial<TAccessInput>) => resolveSubscriptionAccess({ ...base, ...overrides }, NOW);

// ------------------------------------------------------------------ isenção e cortesia

test("isenção libera mesmo sem teste nem assinatura", () => {
	const access = resolve({ exempt: true });
	assert.equal(access.reason, "ISENTO");
	assert.equal(access.active, true);
	assert.equal(hasAccessBeyondTrial(access), true);
});

test("cortesia libera uma assinatura cancelada no Stripe até a data (caso Supermercado Ipiranga)", () => {
	const access = resolve({ stripeStatus: "canceled", courtesyEnd: days(29) });
	assert.equal(access.reason, "CORTESIA");
	assert.equal(access.active, true);
	assert.equal(access.daysRemaining, 29);
	assert.equal(access.mode, "success");
	assert.equal(isTrialSubscriptionAccess(access), false);
});

test("cortesia na última semana avisa", () => {
	assert.equal(resolve({ courtesyEnd: days(3) }).mode, "warn");
});

test("cortesia vencida não libera: volta à regra do Stripe", () => {
	const access = resolve({ stripeStatus: "canceled", courtesyEnd: days(-1) });
	assert.equal(access.reason, "BLOQUEADO");
});

test("cortesia vale sobre um past_due vencido", () => {
	const access = resolve({ stripeStatus: "past_due", stripeStatusChangedAt: days(-40), courtesyEnd: days(10) });
	assert.equal(access.reason, "CORTESIA");
});

test("quem paga pelo Stripe e tem cortesia aparece como pagante", () => {
	assert.equal(resolve({ stripeStatus: "active", courtesyEnd: days(10) }).reason, "PAGO");
});

// ------------------------------------------------------------------ cobrança manual

test("cobrança manual com período pago vigente: pagando", () => {
	const access = resolve({ billingMode: "MANUAL", manualPaidPeriodEnd: days(20) });
	assert.equal(access.reason, "PAGO");
	assert.equal(hasAccessBeyondTrial(access), true);
});

test("cobrança manual ignora o status de uma assinatura antiga do Stripe", () => {
	assert.equal(resolve({ billingMode: "MANUAL", stripeStatus: "canceled", manualPaidPeriodEnd: days(20) }).reason, "PAGO");
	// `active` deixado para trás não libera quem é cobrado à mão: vale o boleto.
	assert.equal(resolve({ billingMode: "MANUAL", stripeStatus: "active" }).reason, "BLOQUEADO");
});

test("cobrança manual vencida: carência com aviso, contada do fim do período pago", () => {
	const access = resolve({ billingMode: "MANUAL", manualPaidPeriodEnd: days(-5) });
	assert.equal(access.reason, "GRACE_COBRANCA_MANUAL");
	assert.equal(access.active, true);
	assert.equal(access.mode, "warn");
	assert.equal(access.daysRemaining, SUBSCRIPTION_GRACE_PERIOD_DAYS - 5);
	assert.equal(isTrialSubscriptionAccess(access), false);
});

test("cobrança manual vencida além da carência: bloqueio, sem voltar ao teste", () => {
	const access = resolve({ billingMode: "MANUAL", manualPaidPeriodEnd: days(-SUBSCRIPTION_GRACE_PERIOD_DAYS - 1), trialStart: days(-5), trialEnd: days(10) });
	assert.equal(access.reason, "BLOQUEADO");
	assert.equal(access.active, false);
});

test("cobrança manual sem pagamento registrado segue o teste e a carência dele (caso Famoso Pão)", () => {
	assert.equal(resolve({ billingMode: "MANUAL", trialStart: days(-20), trialEnd: days(-9) }).reason, "TRIAL_GRACE");
	assert.equal(resolve({ billingMode: "MANUAL" }).reason, "BLOQUEADO");
});

test("pagamento manual ainda vigente segue valendo depois de voltar ao Stripe", () => {
	assert.equal(resolve({ billingMode: "STRIPE", manualPaidPeriodEnd: days(10) }).reason, "PAGO");
});

// ------------------------------------------------------------------ helpers

test("período sugerido continua de onde o último parou", () => {
	const { periodoInicio, periodoFim } = suggestManualPaymentPeriod({
		currentPaidEnd: new Date(2026, 10, 30, 23, 59, 59, 999),
		paymentDate: new Date(2026, 11, 5, 10),
	});
	assert.deepEqual([periodoInicio.getFullYear(), periodoInicio.getMonth(), periodoInicio.getDate()], [2026, 11, 1]);
	assert.deepEqual([periodoFim.getFullYear(), periodoFim.getMonth(), periodoFim.getDate()], [2026, 11, 31]);
});

test("primeiro pagamento começa no dia do pagamento", () => {
	const { periodoInicio, periodoFim } = suggestManualPaymentPeriod({ currentPaidEnd: null, paymentDate: new Date(2026, 11, 10, 14) });
	assert.deepEqual([periodoInicio.getMonth(), periodoInicio.getDate(), periodoInicio.getHours()], [11, 10, 0]);
	assert.deepEqual([periodoFim.getFullYear(), periodoFim.getMonth(), periodoFim.getDate()], [2027, 0, 9]);
});

test("isenção e cortesia exigem motivo; cobrança sozinha não", () => {
	assert.equal(grantRequiresReason({ assinaturaIsenta: true, assinaturaCortesiaFim: null }), true);
	assert.equal(grantRequiresReason({ assinaturaIsenta: false, assinaturaCortesiaFim: days(5) }), true);
	assert.equal(grantRequiresReason({ assinaturaIsenta: false, assinaturaCortesiaFim: null }), false);
});
