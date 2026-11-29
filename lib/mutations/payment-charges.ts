import axios from "axios";
import type {
	TCreatePagarmeIntegrationInput,
	TCreatePagarmeIntegrationOutput,
	TDeletePagarmeIntegrationInput,
	TDeletePagarmeIntegrationOutput,
} from "@/app/api/integrations/pagarme/route";
import type { TPaymentChargeActionInput, TPaymentChargeActionOutput } from "@/app/api/pos/sales/payment-charges/route";

export async function createPagarmeIntegration(input: TCreatePagarmeIntegrationInput) {
	return (await axios.post<TCreatePagarmeIntegrationOutput>("/api/integrations/pagarme", input)).data;
}
export async function deletePagarmeIntegration(input: TDeletePagarmeIntegrationInput) {
	return (await axios.delete<TDeletePagarmeIntegrationOutput>("/api/integrations/pagarme", { data: input })).data;
}
export async function runPaymentChargeAction(input: TPaymentChargeActionInput) {
	return (await axios.post<TPaymentChargeActionOutput>("/api/pos/sales/payment-charges", input)).data;
}

export async function createAsaasIntegration(input: import("@/app/api/integrations/asaas/route").TCreateAsaasIntegrationInput) {
	return (await axios.post<import("@/app/api/integrations/asaas/route").TCreateAsaasIntegrationOutput>("/api/integrations/asaas", input)).data;
}
export async function deleteAsaasIntegration(input: import("@/app/api/integrations/asaas/route").TDeleteAsaasIntegrationInput) {
	return (await axios.delete<import("@/app/api/integrations/asaas/route").TDeleteAsaasIntegrationOutput>("/api/integrations/asaas", { data: input }))
		.data;
}
