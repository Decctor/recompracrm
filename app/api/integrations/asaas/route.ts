import { assertPaymentChargesEnabled, isPaymentChargesEnabled } from "@/lib/payment-charges/release";
import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { canManageIntegrations, canViewIntegrations, maskIntegrationConfig } from "@/lib/integrations/mask";
import { encryptIntegrationSecret } from "@/lib/integrations/secrets";
import { createAsaasClient } from "@/lib/integrations/asaas/client";
import { ensureFirstPartyFinancialAccount, FIRST_PARTY_ACCOUNT_KEYS } from "@/lib/finances/first-party-accounts";
import { randomBytes } from "node:crypto";
import { hashPaymentChargeToken } from "@/lib/payment-charges/tokens";
import { AsaasIntegrationConfigSchema } from "@/schemas/integrations";
import { PaymentChargeEnvironmentEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import { integrations, paymentCharges } from "@/services/drizzle/schema";
import { and, eq, inArray } from "drizzle-orm";
import createHttpError from "http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

const CreateAsaasIntegrationInputSchema = z.object({
	chaveSecreta: z.string({ required_error: "Chave secreta não informada.", invalid_type_error: "Chave secreta inválida." }).min(1).max(256),
	ambiente: PaymentChargeEnvironmentEnum,
	apelido: z.string({ required_error: "Apelido não informado.", invalid_type_error: "Apelido inválido." }).min(1).max(100),
	cobranca: AsaasIntegrationConfigSchema.shape.cobranca,
});
export type TCreateAsaasIntegrationInput = z.infer<typeof CreateAsaasIntegrationInputSchema>;
const DeleteAsaasIntegrationInputSchema = z.object({
	integrationId: z.string({ required_error: "Integração não informada.", invalid_type_error: "Integração inválida." }).min(1),
});
export type TDeleteAsaasIntegrationInput = z.infer<typeof DeleteAsaasIntegrationInputSchema>;
const ASAAS_WEBHOOK_EVENTS = [
	"PAYMENT_CREATED",
	"PAYMENT_UPDATED",
	"PAYMENT_CONFIRMED",
	"PAYMENT_RECEIVED",
	"PAYMENT_OVERDUE",
	"PAYMENT_DELETED",
	"PAYMENT_REFUNDED",
	"PAYMENT_REFUND_IN_PROGRESS",
	"PAYMENT_PARTIALLY_REFUNDED",
	"PAYMENT_CHARGEBACK_REQUESTED",
	"PAYMENT_CHARGEBACK_DISPUTE",
	"PAYMENT_AWAITING_CHARGEBACK_REVERSAL",
];

async function getAsaasIntegrations({ session }: { session: TAuthUserSession }) {
	const rows = await db.query.integrations.findMany({
		where: and(eq(integrations.organizacaoId, session.membership!.organizacao.id), eq(integrations.tipo, "ASAAS"), eq(integrations.ativo, true)),
	});
	return {
		data: rows.map((row) => ({ id: row.id, apelido: row.apelido, configuracao: maskIntegrationConfig(row.configuracao) })),
		message: "Integrações consultadas com sucesso.",
	};
}
export type TGetAsaasIntegrationsOutput = Awaited<ReturnType<typeof getAsaasIntegrations>>;
async function createAsaasIntegration({ input, session }: { input: TCreateAsaasIntegrationInput; session: TAuthUserSession }) {
	const encrypted = encryptIntegrationSecret(input.chaveSecreta);
	const wallets = z
		.object({ data: z.array(z.object({ id: z.string() })) })
		.parse(await createAsaasClient({ ambiente: input.ambiente, chaveSecreta: encrypted }).request("/wallets/"));
	if (wallets.data.length !== 1) throw new createHttpError.BadRequest("Carteira Asaas não identificada.");
	const account = wallets.data[0];
	const webhookToken = randomBytes(32).toString("base64url");
	const id = await db.transaction(async (tx) => {
		const orgId = session.membership!.organizacao.id;
		const existing = await tx.query.integrations.findFirst({
			where: and(eq(integrations.organizacaoId, orgId), eq(integrations.tipo, "ASAAS"), eq(integrations.refExterno, account.id)),
		});
		if (existing?.ativo) throw new createHttpError.Conflict("Esta conta Asaas já está conectada.");
		const id = existing?.id ?? crypto.randomUUID();
		const clearing = await ensureFirstPartyFinancialAccount(tx, {
			organizationId: orgId,
			key: FIRST_PARTY_ACCOUNT_KEYS.ASAAS(id),
			alias: input.apelido,
		});
		const values = {
			ativo: true,
			dataDesativacao: null,
			apelido: input.apelido,
			refExterno: account.id,
			status: "CONECTADO" as const,
			configuracao: AsaasIntegrationConfigSchema.parse({
				tipo: "ASAAS",
				ambiente: input.ambiente,
				contaAsaasId: account.id,
				chaveSecreta: encrypted,
				webhookSegredoHash: hashPaymentChargeToken(webhookToken),
				contaFinanceiraId: clearing.id,
				cobranca: input.cobranca,
			}),
		};
		if (existing) await tx.update(integrations).set(values).where(eq(integrations.id, id));
		else await tx.insert(integrations).values({ ...values, id, organizacaoId: orgId, tipo: "ASAAS", autorId: session.user.id });
		return id;
	});
	return {
		data: { id, webhookPath: `/api/integrations/asaas/webhook/${id}`, webhookToken, eventos: ASAAS_WEBHOOK_EVENTS },
		message: "Asaas conectado com sucesso.",
	};
}
export type TCreateAsaasIntegrationOutput = Awaited<ReturnType<typeof createAsaasIntegration>>;
async function deleteAsaasIntegration({ input, session }: { input: TDeleteAsaasIntegrationInput; session: TAuthUserSession }) {
	await db.transaction(async (tx) => {
		const [integration] = await tx
			.select()
			.from(integrations)
			.where(
				and(eq(integrations.id, input.integrationId), eq(integrations.organizacaoId, session.membership!.organizacao.id), eq(integrations.tipo, "ASAAS")),
			)
			.for("update");
		if (!integration) throw new createHttpError.NotFound("Integração não encontrada.");
		const live = await tx.query.paymentCharges.findFirst({
			where: and(eq(paymentCharges.integracaoId, integration.id), inArray(paymentCharges.status, ["ABERTA", "PAGA", "INCERTA"])),
		});
		if (live) throw new createHttpError.Conflict("Encerre as cobranças em aberto antes de desconectar.");
		await tx.update(integrations).set({ ativo: false, dataDesativacao: new Date() }).where(eq(integrations.id, integration.id));
	});
	return { data: null, message: "Asaas desconectado com sucesso." };
}
export type TDeleteAsaasIntegrationOutput = Awaited<ReturnType<typeof deleteAsaasIntegration>>;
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
		return NextResponse.json({ data: [], message: "Integrações consultadas com sucesso." } satisfies TGetAsaasIntegrationsOutput);
	return NextResponse.json(await getAsaasIntegrations({ session }));
}
async function postRoute(request: NextRequest) {
	const session = await requireIntegrationSession(true);
	assertPaymentChargesEnabled(session.membership!.organizacao.id);
	return NextResponse.json(await createAsaasIntegration({ input: CreateAsaasIntegrationInputSchema.parse(await request.json()), session }));
}
async function deleteRoute(request: NextRequest) {
	const session = await requireIntegrationSession(true);
	assertPaymentChargesEnabled(session.membership!.organizacao.id);
	return NextResponse.json(await deleteAsaasIntegration({ input: DeleteAsaasIntegrationInputSchema.parse(await request.json()), session }));
}
export const GET = appApiHandler({ GET: getRoute });
export const POST = appApiHandler({ POST: postRoute });
export const DELETE = appApiHandler({ DELETE: deleteRoute });
