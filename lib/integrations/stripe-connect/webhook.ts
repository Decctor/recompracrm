import Stripe from "stripe";

export const STRIPE_CONNECT_EVENTS = new Set([
	"checkout.session.completed",
	"checkout.session.async_payment_succeeded",
	"checkout.session.async_payment_failed",
	"checkout.session.expired",
	"charge.refunded",
	"charge.dispute.created",
	"account.application.deauthorized",
]);

/** No transport or live SDK client: signature verification is safe in offline tests. */
export function verifyStripeConnectWebhook(body: string, signature: string, secret = process.env.STRIPE_RECOMPRACRM_CONNECT_WEBHOOK_SECRET) {
	if (!secret) throw new Error("Segredo do webhook Stripe Connect não configurado.");
	return Stripe.webhooks.constructEvent(body, signature, secret);
}
