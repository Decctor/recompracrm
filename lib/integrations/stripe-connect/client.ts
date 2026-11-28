import "server-only";
import type Stripe from "stripe";
import { getStripeClient } from "@/services/stripe";
import { PaymentChargeProviderError } from "@/lib/payment-charges/providers/errors";

export class StripeConnectRequestError extends PaymentChargeProviderError {
	constructor(
		public readonly status: number | null,
		public readonly code: string | null,
		definitive: boolean,
	) {
		super("Não foi possível concluir a solicitação na Stripe.", definitive);
	}
}
export function stripeRequestError(error: unknown): never {
	const details = error && typeof error === "object" ? error : {};
	const type = "type" in details ? details.type : null;
	const status = "statusCode" in details && typeof details.statusCode === "number" ? details.statusCode : null;
	const code = "code" in details && typeof details.code === "string" ? details.code : null;
	throw new StripeConnectRequestError(status, code, type === "StripeInvalidRequestError" && (status === null || status < 500));
}
/** Every store operation carries the connected account. The SDK is injectable; no keys in tests. */
export function createStripeConnectClient(account: string, sdk = getStripeClient("RECOMPRACRM")) {
	const options = { stripeAccount: account };
	const expand = ["payment_intent.latest_charge.balance_transaction", "payment_intent.latest_charge.refunds"];
	async function request<T>(run: () => Promise<T>) {
		try {
			return await run();
		} catch (error) {
			return stripeRequestError(error);
		}
	}
	return {
		createSession: (params: Stripe.Checkout.SessionCreateParams, key: string) =>
			request(() => sdk.checkout.sessions.create(params, { ...options, idempotencyKey: key })),
		getSession: (id: string) => request(() => sdk.checkout.sessions.retrieve(id, { expand }, options)),
		listSessions: (params: Stripe.Checkout.SessionListParams) => request(() => sdk.checkout.sessions.list(params, options)),
		getCharge: (id: string) => request(() => sdk.charges.retrieve(id, {}, options)),
		expireSession: (id: string) => request(() => sdk.checkout.sessions.expire(id, {}, options)),
		cancelIntent: (id: string) => request(() => sdk.paymentIntents.cancel(id, {}, options)),
		refund: (intent: string, amount: number, key: string) =>
			request(() => sdk.refunds.create({ payment_intent: intent, amount }, { ...options, idempotencyKey: key })),
	};
}
export type TStripeConnectClient = ReturnType<typeof createStripeConnectClient>;

export function createStripeConnectOAuthClient(sdk = getStripeClient("RECOMPRACRM")) {
	return {
		exchange: (code: string) => sdk.oauth.token({ grant_type: "authorization_code", code }),
		disconnect: (account: string) => {
			const clientId = process.env.STRIPE_RECOMPRACRM_CONNECT_CLIENT_ID;
			if (!clientId) throw new Error("Client ID Stripe Connect não configurado.");
			return sdk.oauth.deauthorize({ client_id: clientId, stripe_user_id: account });
		},
	};
}
