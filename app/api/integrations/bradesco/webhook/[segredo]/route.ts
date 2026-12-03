import { appApiHandler } from "@/lib/app-api";
import { hashPaymentChargeToken } from "@/lib/payment-charges/tokens";
import { archiveExternalEvent, runArchivedEventProcessing } from "@/lib/external-events/archive";
import { synchronizePaymentChargeOrder } from "@/lib/payment-charges/register";
import { negotiationParts } from "@/lib/integrations/bradesco/contracts";
import { db } from "@/services/drizzle";
import { integrations, paymentChargeOrders } from "@/services/drizzle/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { waitUntil } from "@vercel/functions";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const bankNumber = (max: number) => z.union([z.string().regex(/^\d{1,11}$/), z.number().int().positive().max(max)]).transform(Number);
/** Payment notice (manual 1.0.6, "Payment Notifications"): only the title's address is read.
 * Amounts and dates are unauthenticated here; the authenticated query decides everything. */
const WebhookInputSchema = z.object({
	tipoEvento: z.string().optional(),
	negociacao: bankNumber(99_999_999_999).optional(),
	nossoNumero: bankNumber(99_999_999_999),
});
export type TBradescoWebhookInput = z.infer<typeof WebhookInputSchema>;

async function processBradescoWebhook({
	input,
	organizationId,
	integrationId,
}: {
	input: TBradescoWebhookInput;
	organizationId: string;
	integrationId: string;
}) {
	// One URL per beneficiary document: the notice may belong to another negotiation of this org.
	const candidates = await db.query.integrations.findMany({
		where: and(eq(integrations.organizacaoId, organizationId), eq(integrations.tipo, "BRADESCO_COBRANCA")),
		columns: { id: true, configuracao: true },
	});
	const matching = candidates.filter((row) => {
		if (row.configuracao?.tipo !== "BRADESCO_COBRANCA" || input.negociacao === undefined) return false;
		try {
			return negotiationParts(row.configuracao.negociacao).contaProduto === input.negociacao;
		} catch {
			return false;
		}
	});
	const integrationIds = matching.length ? matching.map((row) => row.id) : [integrationId];
	const order = await db.query.paymentChargeOrders.findFirst({
		where: and(
			inArray(paymentChargeOrders.integracaoId, integrationIds),
			eq(paymentChargeOrders.organizacaoId, organizationId),
			eq(paymentChargeOrders.numeroProvedor, input.nossoNumero),
		),
	});
	if (!order) throw new Error("Título ainda não correlacionado. Reprocesse após registro.");
	await synchronizePaymentChargeOrder(organizationId, order.id);
	return { orderId: order.id };
}
export type TBradescoWebhookOutput = Awaited<ReturnType<typeof processBradescoWebhook>>;

async function bradescoWebhookRoute(request: NextRequest) {
	const secret = request.nextUrl.pathname.split("/").at(-1) ?? "";
	if (!/^[A-Za-z0-9_-]{32,64}$/.test(secret)) throw new createHttpError.Unauthorized("Webhook inválido.");
	// SHA-256 of a 192-bit random token: equality on the stored hash is the lookup and the check.
	const integration = await db.query.integrations.findFirst({
		where: and(
			eq(integrations.tipo, "BRADESCO_COBRANCA"),
			sql`${integrations.configuracao}->>'webhookSegredoHash' = ${hashPaymentChargeToken(secret)}`,
		),
		columns: { id: true, organizacaoId: true },
	});
	if (!integration) throw new createHttpError.Unauthorized("Webhook inválido.");
	const payload: unknown = await request.json();
	const input = WebhookInputSchema.parse(payload);
	const archived = await archiveExternalEvent({ origem: "BRADESCO", tipo: "TITULO_ATUALIZADO", payload });
	waitUntil(
		runArchivedEventProcessing({
			eventId: archived.id,
			resolveOrganizationId: async () => integration.organizacaoId,
			run: async () => {
				await processBradescoWebhook({ input, organizationId: integration.organizacaoId, integrationId: integration.id });
			},
		}),
	);
	return NextResponse.json({ received: true });
}
export const POST = appApiHandler({ POST: bradescoWebhookRoute });
export const runtime = "nodejs";
