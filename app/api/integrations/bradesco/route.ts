import { assertPaymentChargesEnabled, isPaymentChargesEnabled } from "@/lib/payment-charges/release";
import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { canManageIntegrations, canViewIntegrations, maskIntegrationConfig } from "@/lib/integrations/mask";
import { encryptIntegrationSecret } from "@/lib/integrations/secrets";
import { BradescoRequestError, createBradescoClient } from "@/lib/integrations/bradesco/client";
import { BRADESCO_WEBHOOK_ALREADY_REGISTERED_CODE, BRADESCO_WEBHOOK_URL_MAX_LENGTH, certificateWarning } from "@/lib/integrations/bradesco/contracts";
import { buildBradescoWebhookRegistration } from "@/lib/integrations/bradesco/mapping";
import { randomBytes } from "node:crypto";
import { hashPaymentChargeToken } from "@/lib/payment-charges/tokens";
import { BradescoCobrancaIntegrationConfigSchema, type TBradescoCobrancaIntegrationConfig } from "@/schemas/integrations";
import { db } from "@/services/drizzle";
import { integrations, paymentCharges, financialAccounts } from "@/services/drizzle/schema";
import { and, eq, inArray } from "drizzle-orm";
import createHttpError from "http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

const CreateBradescoIntegrationInputSchema = BradescoCobrancaIntegrationConfigSchema.omit({
	tipo: true,
	clientSecret: true,
	certificado: true,
	certificadoSenha: true,
	webhookSegredoHash: true,
}).extend({
	apelido: z.string({ required_error: "Apelido não informado.", invalid_type_error: "Apelido inválido." }).min(1).max(100),
	clientSecret: z.string({ required_error: "Client secret não informado.", invalid_type_error: "Client secret inválido." }).min(1).max(512),
	certificado: z
		.string({ required_error: "Certificado não informado.", invalid_type_error: "Certificado inválido." })
		.min(1)
		.max(2_800_000)
		.regex(/^[A-Za-z0-9+/]+={0,2}$/, "PFX base64 inválido."),
	certificadoSenha: z.string({ required_error: "Senha não informada.", invalid_type_error: "Senha inválida." }).max(512),
	negociacao: z
		.string({ required_error: "Negociação não informada.", invalid_type_error: "Negociação inválida." })
		.regex(/^\d{4}0{7}\d{7}$/, "Negociação deve ter 18 dígitos: agência (4), 7 zeros e conta (7)."),
	documentoBeneficiario: z
		.string({ required_error: "CPF/CNPJ do beneficiário não informado.", invalid_type_error: "CPF/CNPJ do beneficiário inválido." })
		.regex(/^\d{11}$|^\d{14}$/, "Informe o CPF ou CNPJ do beneficiário somente com dígitos."),
});
export type TCreateBradescoIntegrationInput = z.infer<typeof CreateBradescoIntegrationInputSchema>;
const DeleteBradescoIntegrationInputSchema = z.object({
	integrationId: z.string({ required_error: "Integração não informada.", invalid_type_error: "Integração inválida." }).min(1),
});
export type TDeleteBradescoIntegrationInput = z.infer<typeof DeleteBradescoIntegrationInputSchema>;
const UpdateBradescoCredentialsInputSchema = CreateBradescoIntegrationInputSchema.pick({
	clientId: true,
	clientSecret: true,
	certificado: true,
	certificadoSenha: true,
	certificadoValidade: true,
}).extend({ integrationId: DeleteBradescoIntegrationInputSchema.shape.integrationId });
export type TUpdateBradescoCredentialsInput = z.infer<typeof UpdateBradescoCredentialsInputSchema>;
async function getBradescoIntegrations({ session }: { session: TAuthUserSession }) {
	const rows = await db.query.integrations.findMany({
		where: and(
			eq(integrations.organizacaoId, session.membership!.organizacao.id),
			eq(integrations.tipo, "BRADESCO_COBRANCA"),
			eq(integrations.ativo, true),
		),
	});
	return {
		data: rows.map((row) => ({
			id: row.id,
			apelido: row.apelido,
			configuracao: maskIntegrationConfig(row.configuracao),
			avisoCertificado: row.configuracao?.tipo === "BRADESCO_COBRANCA" ? certificateWarning(row.configuracao.certificadoValidade) : null,
		})),
		message: "Integrações consultadas com sucesso.",
	};
}
export type TGetBradescoIntegrationsOutput = Awaited<ReturnType<typeof getBradescoIntegrations>>;
/** The bank keeps one webhook URL per beneficiary document and posts every payment of it there,
 * so a second negotiation of the same CNPJ overwrites ("A") the first one's URL. The route then
 * picks the integration by the negotiation in the payload. Never blocks the connection: polling
 * (hourly, every 15 minutes near the due date) still observes every title. */
async function registerBradescoWebhook(config: TBradescoCobrancaIntegrationConfig, url: string) {
	if (url.length > BRADESCO_WEBHOOK_URL_MAX_LENGTH)
		return { cadastrado: false, aviso: `O Bradesco aceita URLs de até ${BRADESCO_WEBHOOK_URL_MAX_LENGTH} caracteres.` };
	const client = createBradescoClient(config);
	try {
		await client.registerWebhook(buildBradescoWebhookRegistration(config, url, "I"));
		return { cadastrado: true, aviso: null };
	} catch (error) {
		try {
			if (!(error instanceof BradescoRequestError) || error.code !== BRADESCO_WEBHOOK_ALREADY_REGISTERED_CODE) throw error;
			await client.registerWebhook(buildBradescoWebhookRegistration(config, url, "A"));
			return { cadastrado: true, aviso: null };
		} catch (failure) {
			console.error("[bradesco] Cadastro do webhook não concluído.", failure);
			return { cadastrado: false, aviso: failure instanceof Error ? failure.message : "Não foi possível cadastrar o webhook." };
		}
	}
}
async function createBradescoIntegration({ input, session }: { input: TCreateBradescoIntegrationInput; session: TAuthUserSession }) {
	if (new Date(input.certificadoValidade).getTime() <= Date.now() + 60 * 86_400_000)
		throw new createHttpError.BadRequest("O certificado deve ter mais de 60 dias de validade.");
	const config = BradescoCobrancaIntegrationConfigSchema.parse({
		...input,
		tipo: "BRADESCO_COBRANCA",
		clientSecret: encryptIntegrationSecret(input.clientSecret),
		certificado: encryptIntegrationSecret(input.certificado),
		certificadoSenha: encryptIntegrationSecret(input.certificadoSenha),
	});
	await createBradescoClient(config).validateCredentials();
	const account = { id: input.negociacao };
	// 24 bytes keep the URL under the bank's 100 characters; the hash locates the integration.
	const webhookToken = randomBytes(24).toString("base64url");
	const id = await db.transaction(async (tx) => {
		const orgId = session.membership!.organizacao.id;
		const existing = await tx.query.integrations.findFirst({
			where: and(eq(integrations.organizacaoId, orgId), eq(integrations.tipo, "BRADESCO_COBRANCA"), eq(integrations.refExterno, account.id)),
		});
		if (existing?.ativo) throw new createHttpError.Conflict("Esta conta Bradesco já está conectada.");
		const id = existing?.id ?? crypto.randomUUID();
		const bank = await tx.query.financialAccounts.findFirst({
			where: and(
				eq(financialAccounts.id, input.contaFinanceiraId),
				eq(financialAccounts.organizacaoId, orgId),
				eq(financialAccounts.ativo, true),
				eq(financialAccounts.tipo, "BANCO"),
			),
		});
		if (!bank) throw new createHttpError.BadRequest("Selecione uma conta bancária ativa da organização.");
		const values = {
			ativo: true,
			dataDesativacao: null,
			apelido: input.apelido,
			refExterno: account.id,
			status: "CONECTADO" as const,
			configuracao: { ...config, webhookSegredoHash: hashPaymentChargeToken(webhookToken) },
		};
		if (existing) await tx.update(integrations).set(values).where(eq(integrations.id, id));
		else await tx.insert(integrations).values({ ...values, id, organizacaoId: orgId, tipo: "BRADESCO_COBRANCA", autorId: session.user.id });
		return id;
	});
	const webhookUrl = new URL(`/api/integrations/bradesco/webhook/${webhookToken}`, process.env.NEXT_PUBLIC_APP_URL).href;
	const webhook = await registerBradescoWebhook(config, webhookUrl);
	return {
		data: { id, webhook: { url: webhookUrl, ...webhook } },
		message: "Bradesco conectado com sucesso.",
	};
}
export type TCreateBradescoIntegrationOutput = Awaited<ReturnType<typeof createBradescoIntegration>>;
async function updateBradescoCredentials({ input, session }: { input: TUpdateBradescoCredentialsInput; session: TAuthUserSession }) {
	const organizationId = session.membership!.organizacao.id;
	const existing = await db.query.integrations.findFirst({
		where: and(
			eq(integrations.id, input.integrationId),
			eq(integrations.organizacaoId, organizationId),
			eq(integrations.tipo, "BRADESCO_COBRANCA"),
			eq(integrations.ativo, true),
		),
	});
	if (!existing) throw new createHttpError.NotFound("Integração não encontrada.");
	if (new Date(input.certificadoValidade).getTime() <= Date.now() + 60 * 86_400_000)
		throw new createHttpError.BadRequest("O certificado deve ter mais de 60 dias de validade.");
	const config = BradescoCobrancaIntegrationConfigSchema.parse({
		...existing.configuracao,
		clientId: input.clientId,
		clientSecret: encryptIntegrationSecret(input.clientSecret),
		certificado: encryptIntegrationSecret(input.certificado),
		certificadoSenha: encryptIntegrationSecret(input.certificadoSenha),
		certificadoValidade: input.certificadoValidade,
	});
	await createBradescoClient(config).validateCredentials();
	await db.transaction(async (tx) => {
		const [locked] = await tx
			.select()
			.from(integrations)
			.where(and(eq(integrations.id, existing.id), eq(integrations.organizacaoId, organizationId)))
			.for("update");
		if (!locked?.ativo || JSON.stringify(locked.configuracao) !== JSON.stringify(existing.configuracao))
			throw new createHttpError.Conflict("A integração foi alterada. Atualize a página e tente novamente.");
		await tx.update(integrations).set({ configuracao: config }).where(eq(integrations.id, existing.id));
	});
	return { data: { id: existing.id }, message: "Certificado e credenciais atualizados com sucesso." };
}
export type TUpdateBradescoCredentialsOutput = Awaited<ReturnType<typeof updateBradescoCredentials>>;
async function deleteBradescoIntegration({ input, session }: { input: TDeleteBradescoIntegrationInput; session: TAuthUserSession }) {
	await db.transaction(async (tx) => {
		const [integration] = await tx
			.select()
			.from(integrations)
			.where(
				and(
					eq(integrations.id, input.integrationId),
					eq(integrations.organizacaoId, session.membership!.organizacao.id),
					eq(integrations.tipo, "BRADESCO_COBRANCA"),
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
	return { data: null, message: "Bradesco desconectado com sucesso." };
}
export type TDeleteBradescoIntegrationOutput = Awaited<ReturnType<typeof deleteBradescoIntegration>>;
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
		return NextResponse.json({ data: [], message: "Integrações consultadas com sucesso." } satisfies TGetBradescoIntegrationsOutput);
	return NextResponse.json(await getBradescoIntegrations({ session }));
}
async function postRoute(request: NextRequest) {
	const session = await requireIntegrationSession(true);
	assertPaymentChargesEnabled(session.membership!.organizacao.id);
	return NextResponse.json(await createBradescoIntegration({ input: CreateBradescoIntegrationInputSchema.parse(await request.json()), session }));
}
async function deleteRoute(request: NextRequest) {
	const session = await requireIntegrationSession(true);
	return NextResponse.json(await deleteBradescoIntegration({ input: DeleteBradescoIntegrationInputSchema.parse(await request.json()), session }));
}
async function patchRoute(request: NextRequest) {
	const session = await requireIntegrationSession(true);
	assertPaymentChargesEnabled(session.membership!.organizacao.id);
	return NextResponse.json(await updateBradescoCredentials({ input: UpdateBradescoCredentialsInputSchema.parse(await request.json()), session }));
}
export const GET = appApiHandler({ GET: getRoute });
export const POST = appApiHandler({ POST: postRoute });
export const DELETE = appApiHandler({ DELETE: deleteRoute });
export const PATCH = appApiHandler({ PATCH: patchRoute });
export const runtime = "nodejs";
