import { asaasPaymentChargeProvider } from "./asaas";
import { stripePaymentChargeProvider } from "./stripe";
import type { TPaymentChargeProviderAdapter, TChargeOrderRef } from "./types";
import { pagarmePaymentChargeProvider } from "./pagarme";
import { bradescoPaymentChargeProvider } from "./bradesco";

export type TPaymentChargeIntegrationType = "PAGARME" | "BRADESCO_COBRANCA" | "STRIPE_CONNECT" | "ASAAS";
export const ENABLED_PAYMENT_CHARGE_INTEGRATIONS: TPaymentChargeIntegrationType[] = ["PAGARME", "BRADESCO_COBRANCA", "STRIPE_CONNECT", "ASAAS"];
const PROVIDERS: Record<TPaymentChargeIntegrationType, () => TPaymentChargeProviderAdapter> = {
	ASAAS: () => asaasPaymentChargeProvider,
	STRIPE_CONNECT: () => stripePaymentChargeProvider,
	PAGARME: () => pagarmePaymentChargeProvider,
	BRADESCO_COBRANCA: () => bradescoPaymentChargeProvider,
};
export function getPaymentChargeProvider(
	integrationType: TPaymentChargeIntegrationType,
	config?: TChargeOrderRef["configuracao"],
): TPaymentChargeProviderAdapter {
	const adapter = PROVIDERS[integrationType]();
	return config?.tipo === "STRIPE_CONNECT" || config?.tipo === "ASAAS"
		? { ...adapter, capabilities: { ...adapter.capabilities, metodos: config.cobranca.metodos } }
		: adapter;
}
export type * from "./types";
