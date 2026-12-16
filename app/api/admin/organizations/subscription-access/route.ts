import { SUBSCRIPTION_ACCESS_ORGANIZATION_COLUMNS, resolveOrganizationSubscriptionAccess } from "@/config";
import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { syncControlLifecycleSafely } from "@/lib/control/sync";
import { getActiveSubscriptionCheckoutLinkSummary } from "@/lib/subscriptions/checkout-links";
import { grantRequiresReason } from "@/lib/subscriptions/manual-billing";
import { hasChargeableStripeSubscription } from "@/lib/subscriptions/stripe-status";
import { OrganizationSubscriptionAccessSchema } from "@/schemas/subscription-access";
import { db } from "@/services/drizzle";
import { organizations } from "@/services/drizzle/schema";
import { waitUntil } from "@vercel/functions";
import { eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import z from "zod";

/**
 * Acesso e cobrança de uma organização, no admin: isenção, cortesia, cobrança fora do Stripe e os
 * pagamentos manuais lançados (lib/subscriptions/manual-billing.ts). Os pagamentos em si são
 * incluídos e excluídos em ../manual-payments.
 */

// Get

const GetOrganizationSubscriptionAccessInputSchema = z.object({
	id: z.string({
		required_error: "ID da organização não informado.",
		invalid_type_error: "Tipo inválido para ID da organização.",
	}),
});
export type TGetOrganizationSubscriptionAccessInput = z.infer<typeof GetOrganizationSubscriptionAccessInputSchema>;

async function getOrganizationSubscriptionAccess({ input }: { input: TGetOrganizationSubscriptionAccessInput }) {
	const organization = await db.query.organizations.findFirst({
		where: (fields, { eq }) => eq(fields.id, input.id),
		columns: {
			...SUBSCRIPTION_ACCESS_ORGANIZATION_COLUMNS,
			id: true,
			nome: true,
			assinaturaPlano: true,
			stripeCustomerId: true,
			stripeSubscriptionId: true,
			dealId: true,
			assinaturaConcessaoMotivo: true,
			assinaturaConcessaoAutorId: true,
			assinaturaConcessaoData: true,
		},
	});
	if (!organization) throw new createHttpError.NotFound("Organização não encontrada.");

	const [pagamentos, concessaoAutor, linkAssinatura] = await Promise.all([
		db.query.organizationManualPayments.findMany({
			where: (fields, { eq }) => eq(fields.organizacaoId, organization.id),
			with: { autor: { columns: { id: true, nome: true } } },
			orderBy: (fields, { desc }) => [desc(fields.periodoFim), desc(fields.dataInsercao)],
		}),
		organization.assinaturaConcessaoAutorId
			? db.query.users.findFirst({
					where: (fields, { eq }) => eq(fields.id, organization.assinaturaConcessaoAutorId as string),
					columns: { id: true, nome: true },
				})
			: null,
		getActiveSubscriptionCheckoutLinkSummary({ organizationId: organization.id }),
	]);

	const access = resolveOrganizationSubscriptionAccess(organization);

	return {
		data: {
			organizacao: { ...organization, concessaoAutor: concessaoAutor ?? null },
			// A mesma decisão que a sessão e o paywall usam, para o admin ver o efeito do que configura.
			acesso: { ativo: access.active, modo: access.mode, motivo: access.reason, diasRestantes: access.daysRemaining },
			pagamentos,
			// O link de assinatura vivo (lib/subscriptions/checkout-links.ts), para copiar ou cancelar.
			linkAssinatura,
		},
		message: "Acesso e cobrança da organização obtidos com sucesso.",
	};
}
export type TGetOrganizationSubscriptionAccessOutput = Awaited<ReturnType<typeof getOrganizationSubscriptionAccess>>;

async function getOrganizationSubscriptionAccessRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.user.admin) throw new createHttpError.Forbidden("Acesso restrito a administradores.");

	const input = GetOrganizationSubscriptionAccessInputSchema.parse({ id: request.nextUrl.searchParams.get("id") });
	const result = await getOrganizationSubscriptionAccess({ input });
	return NextResponse.json(result);
}

// Update

const UpdateOrganizationSubscriptionAccessInputSchema = z.object({
	organizationId: z.string({
		required_error: "ID da organização não informado.",
		invalid_type_error: "Tipo inválido para ID da organização.",
	}),
	access: OrganizationSubscriptionAccessSchema,
});
export type TUpdateOrganizationSubscriptionAccessInput = z.infer<typeof UpdateOrganizationSubscriptionAccessInputSchema>;

async function updateOrganizationSubscriptionAccess({
	input,
	session,
}: {
	input: TUpdateOrganizationSubscriptionAccessInput;
	session: TAuthUserSession;
}) {
	const { organizationId, access } = input;

	const organization = await db.query.organizations.findFirst({
		where: (fields, { eq }) => eq(fields.id, organizationId),
		columns: {
			id: true,
			stripeSubscriptionStatus: true,
			assinaturaCobranca: true,
			assinaturaIsenta: true,
			assinaturaCortesiaFim: true,
			assinaturaConcessaoMotivo: true,
		},
	});
	if (!organization) throw new createHttpError.NotFound("Organização não encontrada.");

	// Passar para cobrança manual com uma assinatura que ainda cobra no Stripe faria a loja pagar duas vezes.
	if (
		access.assinaturaCobranca === "MANUAL" &&
		organization.assinaturaCobranca !== "MANUAL" &&
		hasChargeableStripeSubscription(organization.stripeSubscriptionStatus)
	) {
		throw new createHttpError.Conflict(
			`A organização ainda tem uma assinatura cobrando no Stripe (${organization.stripeSubscriptionStatus}). Cancele-a antes de passar para cobrança manual.`,
		);
	}

	if (grantRequiresReason(access) && !access.assinaturaConcessaoMotivo) {
		throw new createHttpError.BadRequest("Informe o motivo da isenção ou da cortesia.");
	}

	const grantChanged =
		access.assinaturaIsenta !== organization.assinaturaIsenta ||
		(access.assinaturaCortesiaFim?.getTime() ?? null) !== (organization.assinaturaCortesiaFim?.getTime() ?? null) ||
		access.assinaturaConcessaoMotivo !== organization.assinaturaConcessaoMotivo;

	await db
		.update(organizations)
		.set({
			assinaturaCobranca: access.assinaturaCobranca,
			assinaturaIsenta: access.assinaturaIsenta,
			assinaturaCortesiaFim: access.assinaturaCortesiaFim,
			assinaturaConcessaoMotivo: access.assinaturaConcessaoMotivo,
			// Quem mexeu na concessão por último, e quando: o motivo sozinho não diz quem decidiu.
			...(grantChanged ? { assinaturaConcessaoAutorId: session.user.id, assinaturaConcessaoData: new Date() } : {}),
		})
		.where(eq(organizations.id, organizationId));

	console.log("[INFO] [ADMIN_SUBSCRIPTION_ACCESS] Acesso e cobrança atualizados.", {
		organizationId,
		adminId: session.user.id,
		assinaturaCobranca: access.assinaturaCobranca,
		assinaturaIsenta: access.assinaturaIsenta,
		assinaturaCortesiaFim: access.assinaturaCortesiaFim,
	});

	return {
		data: { updatedId: organizationId },
		message: "Acesso e cobrança atualizados com sucesso.",
	};
}
export type TUpdateOrganizationSubscriptionAccessOutput = Awaited<ReturnType<typeof updateOrganizationSubscriptionAccess>>;

async function updateOrganizationSubscriptionAccessRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.user.admin) throw new createHttpError.Forbidden("Acesso restrito a administradores.");

	const input = UpdateOrganizationSubscriptionAccessInputSchema.parse(await request.json());
	const result = await updateOrganizationSubscriptionAccess({ input, session });
	// O Control trata cobrança manual, isenção e cortesia como conta viva (avisos de fim de teste).
	waitUntil(syncControlLifecycleSafely(input.organizationId));
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getOrganizationSubscriptionAccessRoute });
export const PUT = appApiHandler({ PUT: updateOrganizationSubscriptionAccessRoute });
