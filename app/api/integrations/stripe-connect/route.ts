import { appApiHandler } from "@/lib/app-api";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { requireStripeIntegrationSession } from "@/lib/integrations/stripe-connect/session";
import { createStripeConnectOAuthClient } from "@/lib/integrations/stripe-connect/client";
import { assertPaymentChargesEnabled, isPaymentChargesEnabled } from "@/lib/payment-charges/release";
import { StripeConnectIntegrationConfigSchema } from "@/schemas/integrations";
import { db } from "@/services/drizzle";
import { financialAccounts, integrations, paymentCharges } from "@/services/drizzle/schema";
import { and, eq, inArray } from "drizzle-orm";
import createHttpError from "http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

const IntegrationIdSchema = z.object({
	integrationId: z.string({ required_error: "Integração não informada.", invalid_type_error: "Integração inválida." }).min(1),
});
export type TDeleteStripeConnectIntegrationInput = z.infer<typeof IntegrationIdSchema>;
const UpdateStripeConnectIntegrationInputSchema = IntegrationIdSchema.extend({
	cobranca: StripeConnectIntegrationConfigSchema.shape.cobranca,
	contaFinanceiraId: StripeConnectIntegrationConfigSchema.shape.contaFinanceiraId,
});
export type TUpdateStripeConnectIntegrationInput = z.infer<typeof UpdateStripeConnectIntegrationInputSchema>;

async function getStripeConnectIntegrations({ session }: { session: TAuthUserSession }) {
	const rows = await db.query.integrations.findMany({
		where: and(
			eq(integrations.organizacaoId, session.membership!.organizacao.id),
			eq(integrations.tipo, "STRIPE_CONNECT"),
			eq(integrations.ativo, true),
		),
	});
	return {
		data: rows.map((row) => ({ id: row.id, apelido: row.apelido, configuracao: StripeConnectIntegrationConfigSchema.parse(row.configuracao) })),
		message: "Integrações consultadas com sucesso.",
	};
}
export type TGetStripeConnectIntegrationsOutput = Awaited<ReturnType<typeof getStripeConnectIntegrations>>;

async function updateStripeConnectIntegration({ input, session }: { input: TUpdateStripeConnectIntegrationInput; session: TAuthUserSession }) {
	await db.transaction(async (tx) => {
		const [integration] = await tx
			.select()
			.from(integrations)
			.where(
				and(
					eq(integrations.id, input.integrationId),
					eq(integrations.organizacaoId, session.membership!.organizacao.id),
					eq(integrations.tipo, "STRIPE_CONNECT"),
					eq(integrations.ativo, true),
				),
			)
			.for("update");
		if (!integration) throw new createHttpError.NotFound("Integração não encontrada.");
		const config = StripeConnectIntegrationConfigSchema.parse(integration.configuracao);
		const account = await tx.query.financialAccounts.findFirst({
			where: and(
				eq(financialAccounts.id, input.contaFinanceiraId),
				eq(financialAccounts.organizacaoId, integration.organizacaoId),
				eq(financialAccounts.ativo, true),
			),
		});
		if (!account) throw new createHttpError.BadRequest("Conta financeira não encontrada ou inativa.");
		if (config.contaFinanceiraId !== account.id) {
			const live = await tx.query.paymentCharges.findFirst({
				where: and(eq(paymentCharges.integracaoId, integration.id), inArray(paymentCharges.status, ["ABERTA", "PAGA", "INCERTA"])),
			});
			if (live) throw new createHttpError.Conflict("Encerre as cobranças em aberto antes de alterar a conta financeira.");
		}
		await tx
			.update(integrations)
			.set({ configuracao: { ...config, cobranca: input.cobranca, contaFinanceiraId: account.id } })
			.where(eq(integrations.id, integration.id));
	});
	return { data: null, message: "Integração atualizada com sucesso." };
}
export type TUpdateStripeConnectIntegrationOutput = Awaited<ReturnType<typeof updateStripeConnectIntegration>>;

async function deleteStripeConnectIntegration({ input, session }: { input: TDeleteStripeConnectIntegrationInput; session: TAuthUserSession }) {
	// Deactivate under the same integration lock used by creators before the external call.
	// Failed deauthorization can be retried by id; never reopen charge creation on ambiguity.
	const account = await db.transaction(async (tx) => {
		const [integration] = await tx
			.select()
			.from(integrations)
			.where(
				and(
					eq(integrations.id, input.integrationId),
					eq(integrations.organizacaoId, session.membership!.organizacao.id),
					eq(integrations.tipo, "STRIPE_CONNECT"),
				),
			)
			.for("update");
		if (!integration) throw new createHttpError.NotFound("Integração não encontrada.");
		const live = await tx.query.paymentCharges.findFirst({
			where: and(eq(paymentCharges.integracaoId, integration.id), inArray(paymentCharges.status, ["ABERTA", "PAGA", "INCERTA"])),
		});
		if (live) throw new createHttpError.Conflict("Encerre as cobranças em aberto antes de desconectar.");
		await tx.update(integrations).set({ ativo: false, dataDesativacao: new Date() }).where(eq(integrations.id, integration.id));
		return StripeConnectIntegrationConfigSchema.parse(integration.configuracao).contaStripeId;
	});
	await createStripeConnectOAuthClient().disconnect(account);
	return { data: null, message: "Stripe desconectado com sucesso." };
}
export type TDeleteStripeConnectIntegrationOutput = Awaited<ReturnType<typeof deleteStripeConnectIntegration>>;

async function getRoute() {
	const session = await requireStripeIntegrationSession(false);
	if (!isPaymentChargesEnabled(session.membership!.organizacao.id))
		return NextResponse.json({ data: [], message: "Integrações consultadas com sucesso." } satisfies TGetStripeConnectIntegrationsOutput);
	return NextResponse.json(await getStripeConnectIntegrations({ session }));
}
async function patchRoute(request: NextRequest) {
	const session = await requireStripeIntegrationSession(true);
	assertPaymentChargesEnabled(session.membership!.organizacao.id);
	return NextResponse.json(
		await updateStripeConnectIntegration({ input: UpdateStripeConnectIntegrationInputSchema.parse(await request.json()), session }),
	);
}
async function deleteRoute(request: NextRequest) {
	const session = await requireStripeIntegrationSession(true);
	assertPaymentChargesEnabled(session.membership!.organizacao.id);
	return NextResponse.json(await deleteStripeConnectIntegration({ input: IntegrationIdSchema.parse(await request.json()), session }));
}
export const GET = appApiHandler({ GET: getRoute });
export const PATCH = appApiHandler({ PATCH: patchRoute });
export const DELETE = appApiHandler({ DELETE: deleteRoute });
