import type { TPaymentChargeProviderAdapter } from "./types";
import { pagarmePaymentChargeProvider } from "./pagarme";

export type TPaymentChargeIntegrationType = "PAGARME" | "BRADESCO_COBRANCA";
export const ENABLED_PAYMENT_CHARGE_INTEGRATIONS: TPaymentChargeIntegrationType[] = ["PAGARME"];
const PROVIDERS: Record<TPaymentChargeIntegrationType, () => TPaymentChargeProviderAdapter> = {
	PAGARME: () => pagarmePaymentChargeProvider,
	BRADESCO_COBRANCA: () => {
		throw new Error("Adaptador Bradesco Cobrança não implementado.");
	},
};
export function getPaymentChargeProvider(integrationType: TPaymentChargeIntegrationType): TPaymentChargeProviderAdapter {
	return PROVIDERS[integrationType]();
}
export type * from "./types";
