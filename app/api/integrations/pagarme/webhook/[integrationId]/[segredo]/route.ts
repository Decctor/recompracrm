import { appApiHandler } from "@/lib/app-api";
import { verifyPaymentChargeToken } from "@/lib/payment-charges/tokens";
import { archiveExternalEvent, runArchivedEventProcessing } from "@/lib/external-events/archive";
import { loadPaymentChargeOrder } from "@/lib/payment-charges/register";
import { observePaymentCharge } from "@/lib/payment-charges/observe";
import { db } from "@/services/drizzle";
import { integrations, paymentChargeOrders, paymentChargeEvents } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import { waitUntil } from "@vercel/functions";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const WebhookSchema = z.object({
	type: z.string(),
	account: z.object({ id: z.string() }),
	data: z.object({ id: z.string(), order: z.object({ id: z.string() }).optional() }),
});
export type TPagarmeWebhookInput = z.infer<typeof WebhookSchema>;

async function processWebhook({
	input,
	integrationId,
	organizationId,
}: {
	input: TPagarmeWebhookInput;
	integrationId: string;
	organizationId: string;
}) {
	const providerOrderId = input.data.order?.id ?? (input.data.id.startsWith("or_") ? input.data.id : null);
	if (!providerOrderId) return; // Checkout/chargeback notifications without correlation cannot authorize anything.
	const order = await db.query.paymentChargeOrders.findFirst({
		where: and(eq(paymentChargeOrders.integracaoId, integrationId), eq(paymentChargeOrders.provedorPedidoId, providerOrderId)),
	});
	if (!order) throw new Error("Pedido do webhook ainda não correlacionado. Reprocesse o evento após sincronização.");
	const { adapter, ref } = await loadPaymentChargeOrder(organizationId, order.id);
	await observePaymentCharge({ organizationId, orderId: order.id, observation: await adapter.fetch(ref), origin: "WEBHOOK" });
	if (input.type === "chargeback.received") {
		await db.insert(paymentChargeEvents).values({
			organizacaoId: organizationId,
			cobrancaId: order.cobrancaId,
			registroId: order.id,
			origem: "WEBHOOK",
			tipo: "CONTESTADA",
			statusPosterior: order.cobrancaId
				? (await db.query.paymentCharges.findFirst({ where: (fields, { eq }) => eq(fields.id, order.cobrancaId) }))!.status
				: "INCERTA",
			descricao: "Consulte a contestação no portal Pagar.me e concilie a devolução.",
		});
	}
}
export type TPagarmeWebhookOutput = Awaited<ReturnType<typeof processWebhook>>;
async function webhookRoute(request: NextRequest) {
	const parts = request.nextUrl.pathname.split("/");
	const integrationId = parts.at(-2)!;
	const secret = parts.at(-1)!;
	const integration = await db.query.integrations.findFirst({ where: and(eq(integrations.id, integrationId), eq(integrations.tipo, "PAGARME")) });
	if (integration?.configuracao?.tipo !== "PAGARME" || !verifyPaymentChargeToken(secret, integration.configuracao.webhookSegredoHash))
		throw new createHttpError.Unauthorized("Webhook inválido.");
	const payload: unknown = await request.json();
	const input = WebhookSchema.parse(payload);
	if (input.account.id !== integration.refExterno) throw new createHttpError.Unauthorized("Conta do webhook inválida.");
	const archived = await archiveExternalEvent({ origem: "PAGARME", tipo: input.type, payload });
	waitUntil(
		runArchivedEventProcessing({
			eventId: archived.id,
			resolveOrganizationId: async () => integration.organizacaoId,
			run: () => processWebhook({ input, integrationId, organizationId: integration.organizacaoId }),
		}),
	);
	return NextResponse.json({ received: true });
}
export const POST = appApiHandler({ POST: webhookRoute });
export const runtime = "nodejs";
