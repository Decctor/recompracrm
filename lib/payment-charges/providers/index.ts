import { stripePaymentChargeProvider } from "./stripe";
import type { TPaymentChargeProviderAdapter, TChargeOrderRef } from "./types";
import { pagarmePaymentChargeProvider } from "./pagarme";
import { bradescoPaymentChargeProvider } from "./bradesco";

export type TPaymentChargeIntegrationType = "PAGARME" | "BRADESCO_COBRANCA" | "STRIPE_CONNECT";
export const ENABLED_PAYMENT_CHARGE_INTEGRATIONS: TPaymentChargeIntegrationType[] = ["PAGARME", "BRADESCO_COBRANCA", "STRIPE_CONNECT"];
const PROVIDERS: Record<TPaymentChargeIntegrationType, () => TPaymentChargeProviderAdapter> = {
	STRIPE_CONNECT: () => stripePaymentChargeProvider,
	PAGARME: () => pagarmePaymentChargeProvider,
	BRADESCO_COBRANCA: () => bradescoPaymentChargeProvider,
};
export function getPaymentChargeProvider(
	integrationType: TPaymentChargeIntegrationType,
	config?: TChargeOrderRef["configuracao"],
): TPaymentChargeProviderAdapter {
	const adapter = PROVIDERS[integrationType]();
	return config?.tipo === "STRIPE_CONNECT" ? { ...adapter, capabilities: { ...adapter.capabilities, metodos: config.cobranca.metodos } } : adapter;
}
export type * from "./types";
