import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import {
	buildMetaBusinessProfilePayload,
	mapMetaBusinessProfile,
	META_BUSINESS_PROFILE_FIELDS,
	type TMetaBusinessProfile,
	WhatsappBusinessProfileSchema,
} from "@/lib/whatsapp/business-profile";
import { db } from "@/services/drizzle";
import { whatsappConnectionPhones, whatsappConnections } from "@/services/drizzle/schema/whatsapp-connections";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

/**
 * Perfil comercial de um número oficial, lido e gravado direto na Meta. Não guardamos cópia: o
 * que a tela mostra é o que o cliente vê no WhatsApp.
 */

const GRAPH_API_BASE_URL = "https://graph.facebook.com/v23.0";

type TMetaGraphError = { error?: { message?: string; error_user_msg?: string; code?: number } };

async function getOrganizationMetaPhoneCredentials({ phoneId, organizationId }: { phoneId: string; organizationId: string }) {
	const [phone] = await db
		.select({
			id: whatsappConnectionPhones.id,
			whatsappTelefoneId: whatsappConnectionPhones.whatsappTelefoneId,
			tipoConexao: whatsappConnections.tipoConexao,
			token: whatsappConnections.token,
		})
		.from(whatsappConnectionPhones)
		.innerJoin(whatsappConnections, eq(whatsappConnections.id, whatsappConnectionPhones.conexaoId))
		.where(and(eq(whatsappConnectionPhones.id, phoneId), eq(whatsappConnections.organizacaoId, organizationId)))
		.limit(1);
	if (!phone) throw new createHttpError.NotFound("Telefone não encontrado nesta organização.");
	if (phone.tipoConexao !== "META_CLOUD_API") {
		throw new createHttpError.BadRequest("O perfil comercial só existe em números conectados pela Meta.");
	}
	if (!phone.whatsappTelefoneId || !phone.token) {
		throw new createHttpError.BadRequest("Este número está sem as credenciais da Meta. Reconecte-o para editar o perfil.");
	}
	return { whatsappTelefoneId: phone.whatsappTelefoneId, token: phone.token };
}

/** 502 com a mensagem visível: o que a Meta recusou é útil para a loja corrigir o campo. */
function metaError(message: string) {
	return createHttpError(502, message, { expose: true });
}

function describeMetaError(body: TMetaGraphError, fallback: string) {
	return body.error?.error_user_msg || body.error?.message || fallback;
}

// ============================================================================
// GET
// ============================================================================

const GetWhatsappBusinessProfileInputSchema = z.object({
	phoneId: z.string({ required_error: "Telefone não informado.", invalid_type_error: "Tipo inválido para o telefone." }),
});
export type TGetWhatsappBusinessProfileInput = z.infer<typeof GetWhatsappBusinessProfileInputSchema>;

async function getWhatsappBusinessProfile({ input, session }: { input: TGetWhatsappBusinessProfileInput; session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const credentials = await getOrganizationMetaPhoneCredentials({ phoneId: input.phoneId, organizationId });
	const response = await fetch(
		`${GRAPH_API_BASE_URL}/${credentials.whatsappTelefoneId}/whatsapp_business_profile?fields=${META_BUSINESS_PROFILE_FIELDS}`,
		{
			headers: { Authorization: `Bearer ${credentials.token}` },
			signal: AbortSignal.timeout(15_000),
			cache: "no-store",
		},
	);
	const body = (await response.json().catch(() => ({}))) as { data?: TMetaBusinessProfile[] } & TMetaGraphError;
	if (!response.ok || body.error) {
		throw metaError(describeMetaError(body, "A Meta não respondeu com o perfil deste número. Tente de novo em instantes."));
	}

	return {
		data: { perfil: mapMetaBusinessProfile(body.data?.[0]) },
		message: "Perfil comercial encontrado com sucesso.",
	};
}
export type TGetWhatsappBusinessProfileOutput = Awaited<ReturnType<typeof getWhatsappBusinessProfile>>;

async function getWhatsappBusinessProfileRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session?.membership) throw new createHttpError.Unauthorized("Você precisa estar autenticado para acessar esse recurso.");
	if (!session.membership.permissoes.empresa.visualizar) {
		throw new createHttpError.Forbidden("Você não tem permissão para ver os dados da empresa.");
	}

	const input = GetWhatsappBusinessProfileInputSchema.parse({ phoneId: request.nextUrl.searchParams.get("phoneId") });
	const result = await getWhatsappBusinessProfile({ input, session });
	return NextResponse.json(result);
}

// ============================================================================
// PUT
// ============================================================================

const UpdateWhatsappBusinessProfileInputSchema = z.object({
	phoneId: z.string({ required_error: "Telefone não informado.", invalid_type_error: "Tipo inválido para o telefone." }),
	profile: WhatsappBusinessProfileSchema,
});
export type TUpdateWhatsappBusinessProfileInput = z.infer<typeof UpdateWhatsappBusinessProfileInputSchema>;

async function updateWhatsappBusinessProfile({ input, session }: { input: TUpdateWhatsappBusinessProfileInput; session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const credentials = await getOrganizationMetaPhoneCredentials({ phoneId: input.phoneId, organizationId });
	const response = await fetch(`${GRAPH_API_BASE_URL}/${credentials.whatsappTelefoneId}/whatsapp_business_profile`, {
		method: "POST",
		headers: { Authorization: `Bearer ${credentials.token}`, "Content-Type": "application/json" },
		body: JSON.stringify(buildMetaBusinessProfilePayload(input.profile)),
		signal: AbortSignal.timeout(15_000),
	});
	const body = (await response.json().catch(() => ({}))) as { success?: boolean } & TMetaGraphError;
	if (!response.ok || body.error || body.success === false) {
		throw metaError(describeMetaError(body, "A Meta recusou a atualização do perfil. Tente de novo em instantes."));
	}

	return {
		data: { phoneId: input.phoneId },
		message: "Perfil atualizado. Pode levar alguns minutos para aparecer no WhatsApp dos clientes.",
	};
}
export type TUpdateWhatsappBusinessProfileOutput = Awaited<ReturnType<typeof updateWhatsappBusinessProfile>>;

async function updateWhatsappBusinessProfileRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session?.membership) throw new createHttpError.Unauthorized("Você precisa estar autenticado para acessar esse recurso.");
	if (!session.membership.permissoes.empresa.editar) {
		throw new createHttpError.Forbidden("Você não tem permissão para editar os dados da empresa.");
	}

	const input = UpdateWhatsappBusinessProfileInputSchema.parse(await request.json());
	const result = await updateWhatsappBusinessProfile({ input, session });
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getWhatsappBusinessProfileRoute });
export const PUT = appApiHandler({ PUT: updateWhatsappBusinessProfileRoute });
