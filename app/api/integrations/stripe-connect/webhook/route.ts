import type Stripe from "stripe";
import { appApiHandler } from "@/lib/app-api";
import { archiveExternalEvent, runArchivedEventProcessing } from "@/lib/external-events/archive";
import { createStripeConnectClient } from "@/lib/integrations/stripe-connect/client";
import { STRIPE_CONNECT_EVENTS, verifyStripeConnectWebhook } from "@/lib/integrations/stripe-connect/webhook";
import { loadPaymentChargeOrder } from "@/lib/payment-charges/register";
import { observePaymentCharge } from "@/lib/payment-charges/observe";
import { db } from "@/services/drizzle";
import { integrations, paymentChargeOrders } from "@/services/drizzle/schema";
import { and, eq, or } from "drizzle-orm";
import { waitUntil } from "@vercel/functions";
import createHttpError from "http-errors";
import { NextResponse, type NextRequest } from "next/server";

export type TStripeConnectWebhookInput = Stripe.Event;
async function processStripeConnectWebhook({
	input,
	integration,
}: {
	input: TStripeConnectWebhookInput;
	integration: typeof integrations.$inferSelect;
}) {
	if (input.type === "account.application.deauthorized") {
		await db.update(integrations).set({ ativo: false, dataDesativacao: new Date() }).where(eq(integrations.id, integration.id));
		return;
	}
	if (integration.configuracao?.tipo !== "STRIPE_CONNECT") return;
	const api = createStripeConnectClient(integration.configuracao.contaStripeId);
	let sessionId: string | undefined;
	if (input.type.startsWith("checkout.session.")) sessionId = (input.data.object as Stripe.Checkout.Session).id;
	else {
		const object = input.data.object as Stripe.Charge | Stripe.Dispute;
		const chargeId = object.object === "dispute" ? (typeof object.charge === "string" ? object.charge : object.charge.id) : object.id;
		const charge = await api.getCharge(chargeId);
		const intent = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
		if (!intent) return;
		const sessions = await api.listSessions({ payment_intent: intent, limit: 100 });
		sessionId = sessions.data[0]?.id;
	}
	if (!sessionId) return;
	// Correlation metadata is read from Stripe, never trusted from the event body.
	const session = await api.getSession(sessionId);
	const order = await db.query.paymentChargeOrders.findFirst({
		where: and(
			eq(paymentChargeOrders.integracaoId, integration.id),
			or(eq(paymentChargeOrders.provedorPedidoId, session.id), eq(paymentChargeOrders.id, session.metadata?.registroId ?? "")),
		),
	});
	if (!order) {
		if (session.metadata?.registroId) throw new Error("Registro Stripe ainda não correlacionado. Reprocesse o evento após sincronização.");
		return; // A Standard account also has payments unrelated to this application.
	}
	const { adapter, ref } = await loadPaymentChargeOrder(integration.organizacaoId, order.id);
	await observePaymentCharge({
		organizationId: integration.organizacaoId,
		orderId: order.id,
		observation: await adapter.fetch({ ...ref, provedorPedidoId: session.id }),
		origin: "WEBHOOK",
	});
}
export type TStripeConnectWebhookOutput = Awaited<ReturnType<typeof processStripeConnectWebhook>>;
async function webhookRoute(request: NextRequest) {
	const body = await request.text();
	let event: Stripe.Event;
	try {
		event = verifyStripeConnectWebhook(body, request.headers.get("stripe-signature") ?? "");
	} catch {
		throw new createHttpError.BadRequest("Assinatura do webhook inválida.");
	}
	if (!event.account || !STRIPE_CONNECT_EVENTS.has(event.type)) return NextResponse.json({ received: true });
	const integration = await db.query.integrations.findFirst({
		where: and(eq(integrations.tipo, "STRIPE_CONNECT"), eq(integrations.refExterno, event.account)),
	});
	if (!integration) return NextResponse.json({ received: true });
	const archived = await archiveExternalEvent({ origem: "STRIPE_CONNECT", tipo: event.type, payload: event });
	waitUntil(
		runArchivedEventProcessing({
			eventId: archived.id,
			resolveOrganizationId: async () => integration.organizacaoId,
			run: () => processStripeConnectWebhook({ input: event, integration }),
		}),
	);
	return NextResponse.json({ received: true });
}
export const POST = appApiHandler({ POST: webhookRoute });
export const runtime = "nodejs";
