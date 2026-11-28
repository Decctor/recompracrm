import type { TPaymentChargeProviderAdapter } from "./types";
import { pagarmePaymentChargeProvider } from "./pagarme";
import { bradescoPaymentChargeProvider } from "./bradesco";

export type TPaymentChargeIntegrationType = "PAGARME" | "BRADESCO_COBRANCA";
export const ENABLED_PAYMENT_CHARGE_INTEGRATIONS: TPaymentChargeIntegrationType[] = ["PAGARME", "BRADESCO_COBRANCA"];
const PROVIDERS: Record<TPaymentChargeIntegrationType, () => TPaymentChargeProviderAdapter> = {
	PAGARME: () => pagarmePaymentChargeProvider,
	BRADESCO_COBRANCA: () => bradescoPaymentChargeProvider,
};
export function getPaymentChargeProvider(integrationType: TPaymentChargeIntegrationType): TPaymentChargeProviderAdapter {
	return PROVIDERS[integrationType]();
}
export type * from "./types";
