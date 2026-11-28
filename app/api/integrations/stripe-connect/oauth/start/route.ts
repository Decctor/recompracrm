import { randomBytes } from "node:crypto";
import { appApiHandler } from "@/lib/app-api";
import { requireStripeIntegrationSession } from "@/lib/integrations/stripe-connect/session";
import { STRIPE_CONNECT_STATE_COOKIE } from "@/lib/integrations/stripe-connect/oauth";
import { assertPaymentChargesEnabled } from "@/lib/payment-charges/release";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

function buildStripeConnectAuthorization(state: string) {
	const clientId = process.env.STRIPE_RECOMPRACRM_CONNECT_CLIENT_ID;
	if (!clientId) throw new Error("Client ID Stripe Connect não configurado.");
	const url = new URL("https://connect.stripe.com/oauth/authorize");
	url.search = new URLSearchParams({
		response_type: "code",
		client_id: clientId,
		scope: "read_write",
		state,
		redirect_uri: `${process.env.NEXT_PUBLIC_APP_URL}/api/integrations/stripe-connect/oauth/callback`,
	}).toString();
	return url.toString();
}
export type TCreateStripeConnectAuthorizationOutput = ReturnType<typeof buildStripeConnectAuthorization>;
async function startRoute() {
	const session = await requireStripeIntegrationSession(true);
	assertPaymentChargesEnabled(session.membership!.organizacao.id);
	const state = randomBytes(32).toString("base64url");
	const url = buildStripeConnectAuthorization(state);
	(await cookies()).set(STRIPE_CONNECT_STATE_COOKIE, `${state}:${session.membership!.organizacao.id}`, {
		httpOnly: true,
		secure: process.env.NODE_ENV === "production",
		sameSite: "lax",
		path: "/api/integrations/stripe-connect/oauth",
		maxAge: 600,
	});
	return NextResponse.redirect(url);
}
export const GET = appApiHandler({ GET: startRoute });
