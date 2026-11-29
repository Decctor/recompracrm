import { appApiHandler } from "@/lib/app-api";
import { verifyPaymentChargeToken } from "@/lib/payment-charges/tokens";
import { archiveExternalEvent, runArchivedEventProcessing } from "@/lib/external-events/archive";
import { loadPaymentChargeOrder } from "@/lib/payment-charges/register";
import { observePaymentCharge } from "@/lib/payment-charges/observe";
import { db } from "@/services/drizzle";
import { integrations, paymentChargeOrders } from "@/services/drizzle/schema";
import { and, eq, or } from "drizzle-orm";
import { waitUntil } from "@vercel/functions";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const WebhookSchema = z.object({
	id: z.string(),
	event: z.string(),
	payment: z.object({ id: z.string(), externalReference: z.string().nullable().optional() }),
});
export type TAsaasWebhookInput = z.infer<typeof WebhookSchema>;
async function processAsaasWebhook(input: TAsaasWebhookInput, integrationId: string, organizationId: string) {
	const order = await db.query.paymentChargeOrders.findFirst({
		where: and(
			eq(paymentChargeOrders.integracaoId, integrationId),
			or(eq(paymentChargeOrders.provedorPedidoId, input.payment.id), eq(paymentChargeOrders.id, input.payment.externalReference ?? "")),
		),
	});
	if (!order) return; // The account can also issue unrelated payments.
	const { adapter, ref } = await loadPaymentChargeOrder(organizationId, order.id);
	if (ref.provedorPedidoId && ref.provedorPedidoId !== input.payment.id) throw new Error("Cobrança Asaas diferente do registro já associado.");
	await observePaymentCharge({
		organizationId,
		orderId: order.id,
		observation: await adapter.fetch({ ...ref, provedorPedidoId: input.payment.id }),
		origin: "WEBHOOK",
	});
}
export type TAsaasWebhookOutput = Awaited<ReturnType<typeof processAsaasWebhook>>;
async function webhookRoute(request: NextRequest) {
	const integrationId = request.nextUrl.pathname.split("/").at(-1)!;
	const integration = await db.query.integrations.findFirst({ where: and(eq(integrations.id, integrationId), eq(integrations.tipo, "ASAAS")) });
	if (
		integration?.configuracao?.tipo !== "ASAAS" ||
		!verifyPaymentChargeToken(request.headers.get("asaas-access-token") ?? "", integration.configuracao.webhookSegredoHash)
	)
		throw new createHttpError.Unauthorized("Webhook inválido.");
	const payload: unknown = await request.json();
	const input = WebhookSchema.parse(payload);
	const archived = await archiveExternalEvent({ origem: "ASAAS", tipo: input.event, payload });
	waitUntil(
		runArchivedEventProcessing({
			eventId: archived.id,
			resolveOrganizationId: async () => integration.organizacaoId,
			run: () => processAsaasWebhook(input, integrationId, integration.organizacaoId),
		}),
	);
	return NextResponse.json({ received: true });
}
export const POST = appApiHandler({ POST: webhookRoute });
export const runtime = "nodejs";
