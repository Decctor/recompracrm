import type { TOpenSubscriptionCheckoutLinkInput, TOpenSubscriptionCheckoutLinkOutput } from "@/app/api/public/subscription-checkout-links/route";
import axios from "axios";

export async function openSubscriptionCheckoutLink(input: TOpenSubscriptionCheckoutLinkInput) {
	const response = await axios.post<TOpenSubscriptionCheckoutLinkOutput>("/api/public/subscription-checkout-links", input);
	return response.data;
}
