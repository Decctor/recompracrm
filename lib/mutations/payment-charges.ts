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
