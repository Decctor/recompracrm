import type { TManualPaymentMethodEnum, TSubscriptionBillingModeEnum } from "@/schemas/enums";
import dayjs from "dayjs";

/**
 * Cobrança fora do Stripe e concessões de acesso — regras puras (sem banco), seguras no cliente.
 *
 * - **Cobrança manual** (`assinaturaCobranca = MANUAL`): a loja paga por boleto/PIX enviado pela
 *   nossa equipe. Cada pagamento é lançado no admin com o período que cobre; o maior `periodoFim`
 *   fica em `organizations.assinaturaManualPagoFim` (recalculado em lib/subscriptions/access.ts).
 *   Vencido o período, há a mesma carência do past_due do Stripe; depois, bloqueio. O checkout do
 *   Stripe é recusado, para a loja não acabar pagando boleto e cartão ao mesmo tempo.
 * - **Isenção** (`assinaturaIsenta`): acesso permanente, sem cobrança (conta interna, parceiro).
 * - **Cortesia** (`assinaturaCortesiaFim`): acesso até uma data, sem cobrança (brinde, negociação).
 *
 * Cobrança manual é uma loja que paga; cortesia e isenção não. Por isso só a primeira conta como
 * pagante para o Control e para o selo do plano, e as duas outras exigem um motivo registrado.
 *
 * A decisão de acesso continua única: resolveSubscriptionAccess, em @/config.
 */

export const SUBSCRIPTION_BILLING_MODE_LABELS: Record<TSubscriptionBillingModeEnum, string> = {
	STRIPE: "Stripe (cartão, boleto ou PIX pelo checkout)",
	MANUAL: "Manual (boleto ou PIX enviado pela equipe)",
};

export const MANUAL_PAYMENT_METHOD_LABELS: Record<TManualPaymentMethodEnum, string> = {
	BOLETO: "Boleto",
	PIX: "PIX",
	TRANSFERENCIA: "Transferência",
	OUTRO: "Outro",
};

/**
 * Período sugerido para o próximo pagamento: continua de onde o último parou (a loja paga a
 * competência seguinte, mesmo pagando atrasado) ou, no primeiro pagamento, começa no dia do
 * pagamento. Um mês, até o fim do dia anterior ao mesmo dia do mês seguinte. É só o ponto de
 * partida do formulário: o admin pode ajustar as duas datas.
 */
export function suggestManualPaymentPeriod({ currentPaidEnd, paymentDate }: { currentPaidEnd: Date | null; paymentDate: Date }) {
	const start = currentPaidEnd ? dayjs(currentPaidEnd).add(1, "day").startOf("day") : dayjs(paymentDate).startOf("day");
	const end = start.add(1, "month").subtract(1, "day").endOf("day");
	return { periodoInicio: start.toDate(), periodoFim: end.toDate() };
}

/** Isenção e cortesia exigem motivo: sem ele, ninguém sabe depois por que a loja não paga. */
export function grantRequiresReason({ assinaturaIsenta, assinaturaCortesiaFim }: { assinaturaIsenta: boolean; assinaturaCortesiaFim: Date | null }) {
	return assinaturaIsenta || assinaturaCortesiaFim !== null;
}
