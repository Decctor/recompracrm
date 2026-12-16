import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { SUBSCRIPTION_CHECKOUT_ORGANIZATION_COLUMNS, createOrganizationSubscriptionCheckout } from "@/lib/subscriptions/checkout";
import { SubscriptionAddonEnum, SubscriptionBasePlanEnum, SubscriptionCycleEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import z from "zod";

// Um plano-base e, opcionalmente, adicionais. Os tiers antigos não são mais aceitos aqui.
const GenerateCheckoutInputSchema = z.object({
	basePlan: SubscriptionBasePlanEnum,
	cycle: SubscriptionCycleEnum,
	addons: z.array(SubscriptionAddonEnum).optional().default([]),
});

export type TGenerateCheckoutInput = z.input<typeof GenerateCheckoutInputSchema>;

async function generateCheckoutRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");

	const userOrgId = session.membership?.organizacao.id;
	if (!userOrgId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");

	const payload = await request.json();
	const input = GenerateCheckoutInputSchema.parse(payload);

	const organization = await db.query.organizations.findFirst({
		where: (fields, { eq }) => eq(fields.id, userOrgId),
		columns: SUBSCRIPTION_CHECKOUT_ORGANIZATION_COLUMNS,
	});
	if (!organization) throw new createHttpError.NotFound("Organização não encontrada.");

	console.log("[INFO] [GENERATE_CHECKOUT] Starting checkout generation for org:", userOrgId);

	// Mesma montagem do link de assinatura (lib/subscriptions/checkout.ts): customer na conta de
	// vendas, itens, PIX/boleto e a marca MODULAR que o webhook lê.
	const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
	const checkout = await createOrganizationSubscriptionCheckout({
		organization,
		selection: { basePlan: input.basePlan, cycle: input.cycle, addons: input.addons },
		buyer: { email: session.user.email || null, phone: session.user.telefone || null },
		successUrl: `${baseUrl}/dashboard?checkout=success`,
		cancelUrl: `${baseUrl}/dashboard?checkout=cancelled`,
	});

	return NextResponse.json({
		data: {
			checkoutUrl: checkout.checkoutUrl,
		},
		message: "Sessão de checkout criada com sucesso.",
	});
}

export type TGenerateCheckoutOutput = {
	data: {
		checkoutUrl: string;
	};
	message: string;
};

export const POST = appApiHandler({
	POST: generateCheckoutRoute,
});
