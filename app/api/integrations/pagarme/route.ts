import { assertPaymentChargesEnabled, isPaymentChargesEnabled } from "@/lib/payment-charges/release";
import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { canManageIntegrations, canViewIntegrations, maskIntegrationConfig } from "@/lib/integrations/mask";
import { encryptIntegrationSecret } from "@/lib/integrations/secrets";
import { createPagarmeClient } from "@/lib/integrations/pagarme/client";
import { ensureFirstPartyFinancialAccount, FIRST_PARTY_ACCOUNT_KEYS } from "@/lib/finances/first-party-accounts";
import { randomBytes } from "node:crypto";
import { hashPaymentChargeToken } from "@/lib/payment-charges/tokens";
import { PagarmeIntegrationConfigSchema } from "@/schemas/integrations";
import { PaymentChargeEnvironmentEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import { integrations, paymentCharges } from "@/services/drizzle/schema";
import { and, eq, inArray } from "drizzle-orm";
import createHttpError from "http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

const CreatePagarmeIntegrationInputSchema = z.object({
	chaveSecreta: z.string({ required_error: "Chave secreta não informada.", invalid_type_error: "Chave secreta inválida." }).min(1).max(256),
	ambiente: PaymentChargeEnvironmentEnum,
	apelido: z.string({ required_error: "Apelido não informado.", invalid_type_error: "Apelido inválido." }).min(1).max(100),
	contaPagarmeId: z
		.string({ required_error: "ID da conta Pagar.me não informado.", invalid_type_error: "ID da conta Pagar.me inválido." })
		.trim()
		.min(1)
		.max(128),
	cobranca: PagarmeIntegrationConfigSchema.shape.cobranca,
});
export type TCreatePagarmeIntegrationInput = z.infer<typeof CreatePagarmeIntegrationInputSchema>;
const DeletePagarmeIntegrationInputSchema = z.object({
	integrationId: z.string({ required_error: "Integração não informada.", invalid_type_error: "Integração inválida." }).min(1),
});
export type TDeletePagarmeIntegrationInput = z.infer<typeof DeletePagarmeIntegrationInputSchema>;
const PAGARME_WEBHOOK_EVENTS = [
	"order.paid",
	"order.payment_failed",
	"order.canceled",
	"checkout.canceled",
	"charge.refunded",
	"chargeback.received",
];

async function getPagarmeIntegrations({ session }: { session: TAuthUserSession }) {
	const rows = await db.query.integrations.findMany({
		where: and(eq(integrations.organizacaoId, session.membership!.organizacao.id), eq(integrations.tipo, "PAGARME"), eq(integrations.ativo, true)),
	});
	return {
		data: rows.map((row) => ({ id: row.id, apelido: row.apelido, configuracao: maskIntegrationConfig(row.configuracao) })),
		message: "Integrações consultadas com sucesso.",
	};
}
export type TGetPagarmeIntegrationsOutput = Awaited<ReturnType<typeof getPagarmeIntegrations>>;
async function createPagarmeIntegration({ input, session }: { input: TCreatePagarmeIntegrationInput; session: TAuthUserSession }) {
	if (input.cobranca.parcelasMaximas > 12 || input.cobranca.parcelasSemJuros !== input.cobranca.parcelasMaximas)
		throw new createHttpError.BadRequest("Use até 12 parcelas sem juros; juros por parcela ainda não configurados.");
	const encrypted = encryptIntegrationSecret(input.chaveSecreta);
	await createPagarmeClient({ ambiente: input.ambiente, chaveSecreta: encrypted }).validateKey();
	const account = { id: input.contaPagarmeId };
	const webhookToken = randomBytes(32).toString("base64url");
	const id = await db.transaction(async (tx) => {
		const orgId = session.membership!.organizacao.id;
		const existing = await tx.query.integrations.findFirst({
			where: and(eq(integrations.organizacaoId, orgId), eq(integrations.tipo, "PAGARME"), eq(integrations.refExterno, account.id)),
		});
		if (existing?.ativo) throw new createHttpError.Conflict("Esta conta Pagar.me já está conectada.");
		const id = existing?.id ?? crypto.randomUUID();
		const clearing = await ensureFirstPartyFinancialAccount(tx, {
			organizationId: orgId,
			key: FIRST_PARTY_ACCOUNT_KEYS.PAGARME(id),
			alias: input.apelido,
		});
		const values = {
			ativo: true,
			dataDesativacao: null,
			apelido: input.apelido,
			refExterno: account.id,
			status: "CONECTADO" as const,
			configuracao: PagarmeIntegrationConfigSchema.parse({
				tipo: "PAGARME",
				ambiente: input.ambiente,
				contaPagarmeId: account.id,
				modeloConta: "CONTA_PROPRIA",
				recebedorId: null,
				chaveSecreta: encrypted,
				webhookSegredoHash: hashPaymentChargeToken(webhookToken),
				contaFinanceiraId: clearing.id,
				cobranca: input.cobranca,
			}),
		};
		if (existing) await tx.update(integrations).set(values).where(eq(integrations.id, id));
		else await tx.insert(integrations).values({ ...values, id, organizacaoId: orgId, tipo: "PAGARME", autorId: session.user.id });
		return id;
	});
	return {
		data: { id, webhookPath: `/api/integrations/pagarme/webhook/${id}/${webhookToken}`, eventos: PAGARME_WEBHOOK_EVENTS },
		message: "Pagar.me conectado com sucesso.",
	};
}
export type TCreatePagarmeIntegrationOutput = Awaited<ReturnType<typeof createPagarmeIntegration>>;
async function deletePagarmeIntegration({ input, session }: { input: TDeletePagarmeIntegrationInput; session: TAuthUserSession }) {
	await db.transaction(async (tx) => {
		const [integration] = await tx
			.select()
			.from(integrations)
			.where(
				and(
					eq(integrations.id, input.integrationId),
					eq(integrations.organizacaoId, session.membership!.organizacao.id),
					eq(integrations.tipo, "PAGARME"),
				),
			)
			.for("update");
		if (!integration) throw new createHttpError.NotFound("Integração não encontrada.");
		const live = await tx.query.paymentCharges.findFirst({
			where: and(eq(paymentCharges.integracaoId, integration.id), inArray(paymentCharges.status, ["ABERTA", "PAGA", "INCERTA"])),
		});
		if (live) throw new createHttpError.Conflict("Encerre as cobranças em aberto antes de desconectar.");
		await tx.update(integrations).set({ ativo: false, dataDesativacao: new Date() }).where(eq(integrations.id, integration.id));
	});
	return { data: null, message: "Pagar.me desconectado com sucesso." };
}
export type TDeletePagarmeIntegrationOutput = Awaited<ReturnType<typeof deletePagarmeIntegration>>;
async function requireIntegrationSession(manage: boolean) {
	const session = await getCurrentSessionUncached();
	if (!session?.membership) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (
		manage
			? !canManageIntegrations(session.membership.permissoes)
			: !canViewIntegrations(session.membership.permissoes) &&
				!session.membership.permissoes.vendas.criar &&
				!session.membership.permissoes.vendas.visualizar &&
				!canManageIntegrations(session.membership.permissoes)
	)
		throw new createHttpError.Forbidden("Você não possui permissão para esta integração.");
	return session;
}
async function getRoute() {
	const session = await requireIntegrationSession(false);
	// Release gate: nothing to choose from while the feature is off for this organization.
	if (!isPaymentChargesEnabled(session.membership!.organizacao.id))
		return NextResponse.json({ data: [], message: "Integrações consultadas com sucesso." } satisfies TGetPagarmeIntegrationsOutput);
	return NextResponse.json(await getPagarmeIntegrations({ session }));
}
async function postRoute(request: NextRequest) {
	const session = await requireIntegrationSession(true);
	assertPaymentChargesEnabled(session.membership!.organizacao.id);
	return NextResponse.json(await createPagarmeIntegration({ input: CreatePagarmeIntegrationInputSchema.parse(await request.json()), session }));
}
async function deleteRoute(request: NextRequest) {
	const session = await requireIntegrationSession(true);
	return NextResponse.json(await deletePagarmeIntegration({ input: DeletePagarmeIntegrationInputSchema.parse(await request.json()), session }));
}
export const GET = appApiHandler({ GET: getRoute });
export const POST = appApiHandler({ POST: postRoute });
export const DELETE = appApiHandler({ DELETE: deleteRoute });
