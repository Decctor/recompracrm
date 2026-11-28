import type { TPaymentChargeProviderAdapter } from "./types";

export type TPaymentChargeIntegrationType = "PAGARME" | "BRADESCO_COBRANCA";
const PROVIDERS: Record<TPaymentChargeIntegrationType, () => TPaymentChargeProviderAdapter> = {
	PAGARME: () => {
		throw new Error("Adaptador Pagar.me não implementado.");
	},
	BRADESCO_COBRANCA: () => {
		throw new Error("Adaptador Bradesco Cobrança não implementado.");
	},
};
export function getPaymentChargeProvider(integrationType: TPaymentChargeIntegrationType): TPaymentChargeProviderAdapter {
	return PROVIDERS[integrationType]();
}
export type * from "./types";
