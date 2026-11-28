import { appApiHandler } from "@/lib/app-api";
import { verifyPaymentChargeToken } from "@/lib/payment-charges/tokens";
import { archiveExternalEvent, runArchivedEventProcessing } from "@/lib/external-events/archive";
import { synchronizePaymentChargeOrder } from "@/lib/payment-charges/register";
import { db } from "@/services/drizzle";
import { integrations, paymentChargeOrders } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import { waitUntil } from "@vercel/functions";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const WebhookSchema = z.object({ ctitloCobrCdent: z.union([z.string().regex(/^\d{1,11}$/), z.number().int().positive().max(99_999_999_999)]) });
export type TBradescoWebhookInput = z.infer<typeof WebhookSchema>;
async function processWebhook(input: TBradescoWebhookInput, integrationId: string, organizationId: string) {
	const order = await db.query.paymentChargeOrders.findFirst({
		where: and(
			eq(paymentChargeOrders.integracaoId, integrationId),
			eq(paymentChargeOrders.organizacaoId, organizationId),
			eq(paymentChargeOrders.numeroProvedor, Number(input.ctitloCobrCdent)),
		),
	});
	if (!order) throw new Error("Título ainda não correlacionado. Reprocesse após registro.");
	await synchronizePaymentChargeOrder(organizationId, order.id);
}
export type TBradescoWebhookOutput = Awaited<ReturnType<typeof processWebhook>>;
async function webhookRoute(request: NextRequest) {
	const parts = request.nextUrl.pathname.split("/");
	const integrationId = parts.at(-2)!;
	const integration = await db.query.integrations.findFirst({
		where: and(eq(integrations.id, integrationId), eq(integrations.tipo, "BRADESCO_COBRANCA")),
	});
	const config = integration?.configuracao;
	if (config?.tipo !== "BRADESCO_COBRANCA" || !config.webhookSegredoHash || !verifyPaymentChargeToken(parts.at(-1)!, config.webhookSegredoHash))
		throw new createHttpError.Unauthorized("Webhook inválido.");
	const payload: unknown = await request.json();
	const input = WebhookSchema.parse(payload);
	const archived = await archiveExternalEvent({ origem: "BRADESCO", tipo: "TITULO_ATUALIZADO", payload });
	waitUntil(
		runArchivedEventProcessing({
			eventId: archived.id,
			resolveOrganizationId: async () => integration!.organizacaoId,
			run: () => processWebhook(input, integrationId, integration!.organizacaoId),
		}),
	);
	return NextResponse.json({ received: true });
}
export const POST = appApiHandler({ POST: webhookRoute });
export const runtime = "nodejs";
