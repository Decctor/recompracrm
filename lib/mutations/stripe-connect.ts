import axios from "axios";
import type {
	TDeleteStripeConnectIntegrationInput,
	TDeleteStripeConnectIntegrationOutput,
	TUpdateStripeConnectIntegrationInput,
	TUpdateStripeConnectIntegrationOutput,
} from "@/app/api/integrations/stripe-connect/route";

export async function deleteStripeConnectIntegration(input: TDeleteStripeConnectIntegrationInput) {
	return (await axios.delete<TDeleteStripeConnectIntegrationOutput>("/api/integrations/stripe-connect", { data: input })).data;
}
export async function updateStripeConnectIntegration(input: TUpdateStripeConnectIntegrationInput) {
	return (await axios.patch<TUpdateStripeConnectIntegrationOutput>("/api/integrations/stripe-connect", input)).data;
}
