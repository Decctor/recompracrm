import assert from "node:assert/strict";
import { test } from "node:test";
import { type TSubscriptionCheckoutLinkSituationInput, resolveSubscriptionCheckoutLinkSituation } from "@/lib/subscriptions/checkout-link-situation";

/**
 * O que o link de assinatura mostra (lib/subscriptions/checkout-links.ts). O ponto do link é nunca
 * oferecer um segundo checkout a quem já tem uma assinatura viva.
 */

const NOW = new Date("2026-12-16T15:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const days = (count: number) => new Date(NOW.getTime() + count * DAY_MS);

const baseLink: TSubscriptionCheckoutLinkSituationInput["link"] = { dataCancelamento: null, dataExpiracao: null };
const baseOrganization: TSubscriptionCheckoutLinkSituationInput["organization"] = {
	stripeSubscriptionStatus: null,
	assinaturaCobranca: "STRIPE",
	assinaturaIsenta: false,
	assinaturaAcessoProvisorioFim: null,
};
const resolve = ({
	link,
	organization,
}: {
	link?: Partial<TSubscriptionCheckoutLinkSituationInput["link"]>;
	organization?: Partial<TSubscriptionCheckoutLinkSituationInput["organization"]>;
}) => resolveSubscriptionCheckoutLinkSituation({ link: { ...baseLink, ...link }, organization: { ...baseOrganization, ...organization }, now: NOW });

test("loja em teste, sem assinatura, pode assinar", () => {
	assert.equal(resolve({}), "ASSINAR");
});

test("assinatura cancelada pode voltar a assinar", () => {
	assert.equal(resolve({ organization: { stripeSubscriptionStatus: "canceled" } }), "ASSINAR");
	assert.equal(resolve({ organization: { stripeSubscriptionStatus: "incomplete_expired" } }), "ASSINAR");
});

test("assinatura ativa ou em trial do Stripe não recebe outro checkout", () => {
	assert.equal(resolve({ organization: { stripeSubscriptionStatus: "active" } }), "ASSINATURA_ATIVA");
	assert.equal(resolve({ organization: { stripeSubscriptionStatus: "trialing" } }), "ASSINATURA_ATIVA");
});

test("isenta não tem o que pagar", () => {
	assert.equal(resolve({ organization: { assinaturaIsenta: true } }), "ASSINATURA_ATIVA");
});

test("em atraso vai regularizar, não assinar de novo", () => {
	assert.equal(resolve({ organization: { stripeSubscriptionStatus: "past_due" } }), "PAGAMENTO_PENDENTE");
	assert.equal(resolve({ organization: { stripeSubscriptionStatus: "unpaid" } }), "PAGAMENTO_PENDENTE");
});

test("boleto da primeira cobrança em aberto bloqueia um segundo checkout", () => {
	assert.equal(
		resolve({ organization: { stripeSubscriptionStatus: "incomplete", assinaturaAcessoProvisorioFim: days(3) } }),
		"PAGAMENTO_EM_PROCESSAMENTO",
	);
});

test("incomplete sem janela provisória (cartão recusado) pode tentar de novo", () => {
	assert.equal(resolve({ organization: { stripeSubscriptionStatus: "incomplete", assinaturaAcessoProvisorioFim: days(-1) } }), "ASSINAR");
	assert.equal(resolve({ organization: { stripeSubscriptionStatus: "incomplete" } }), "ASSINAR");
});

test("cobrança manual nunca abre o Stripe", () => {
	assert.equal(resolve({ organization: { assinaturaCobranca: "MANUAL" } }), "COBRANCA_MANUAL");
});

test("link cancelado fica indisponível mesmo para quem assina", () => {
	assert.equal(resolve({ link: { dataCancelamento: days(-1) }, organization: { stripeSubscriptionStatus: "active" } }), "INDISPONIVEL");
});

test("link vencido: quem já assina lê que está ativo; quem não assina lê expirado", () => {
	assert.equal(resolve({ link: { dataExpiracao: days(-1) }, organization: { stripeSubscriptionStatus: "active" } }), "ASSINATURA_ATIVA");
	assert.equal(resolve({ link: { dataExpiracao: days(-1) } }), "EXPIRADO");
	assert.equal(resolve({ link: { dataExpiracao: days(1) } }), "ASSINAR");
});

test("datas vindas como texto (JSON) valem igual", () => {
	assert.equal(resolve({ link: { dataExpiracao: days(-1).toISOString() } }), "EXPIRADO");
});
