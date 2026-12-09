import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import {
	buildMetaBusinessProfilePayload,
	mapMetaBusinessProfile,
	META_BUSINESS_PROFILE_FIELDS,
	type TMetaBusinessProfile,
	type TWhatsappBusinessProfileView,
	WhatsappBusinessProfileSchema,
} from "@/lib/whatsapp/business-profile";
import { resolveWhatsappDisplayNameView } from "@/lib/whatsapp/display-name";
import {
	assertWhatsappPhoneEditableFromApi,
	describeMetaGraphError,
	fetchWhatsappPhoneProfileState,
	getOrganizationMetaPhone,
	metaHttpError,
	type TMetaGraphError,
	WHATSAPP_GRAPH_API_BASE_URL,
} from "@/lib/whatsapp/phone-profile-meta";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

/**
 * Perfil comercial de um número oficial, lido e gravado direto na Meta. Não guardamos cópia: o
 * que a tela mostra é o que o cliente vê no WhatsApp. Números em coexistência (também no app
 * WhatsApp Business) mudam perfil, foto e nome pelo app: a leitura diz isso e a escrita recusa.
 */

// ============================================================================
// GET
// ============================================================================

const GetWhatsappBusinessProfileInputSchema = z.object({
	phoneId: z.string({ required_error: "Telefone não informado.", invalid_type_error: "Tipo inválido para o telefone." }),
});
export type TGetWhatsappBusinessProfileInput = z.infer<typeof GetWhatsappBusinessProfileInputSchema>;

async function fetchMetaBusinessProfile({ whatsappTelefoneId, token }: { whatsappTelefoneId: string; token: string }) {
	try {
		const response = await fetch(
			`${WHATSAPP_GRAPH_API_BASE_URL}/${whatsappTelefoneId}/whatsapp_business_profile?fields=${META_BUSINESS_PROFILE_FIELDS}`,
			{
				headers: { Authorization: `Bearer ${token}` },
				signal: AbortSignal.timeout(15_000),
				cache: "no-store",
			},
		);
		const body = (await response.json().catch(() => ({}))) as { data?: TMetaBusinessProfile[] } & TMetaGraphError;
		if (!response.ok || body.error) {
			return { perfil: null, erro: describeMetaGraphError(body, "A Meta não respondeu com o perfil deste número. Tente de novo em instantes.") };
		}
		return { perfil: mapMetaBusinessProfile(body.data?.[0]), erro: null };
	} catch {
		return { perfil: null, erro: "A Meta não respondeu a tempo. Tente de novo em instantes." };
	}
}

async function getWhatsappBusinessProfile({ input, session }: { input: TGetWhatsappBusinessProfileInput; session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const phone = await getOrganizationMetaPhone({ phoneId: input.phoneId, organizationId });
	const [state, profile] = await Promise.all([fetchWhatsappPhoneProfileState(phone), fetchMetaBusinessProfile(phone)]);

	const perfil: TWhatsappBusinessProfileView | null = profile.perfil;
	return {
		data: {
			perfil,
			// Em coexistência a Meta pode não servir o perfil pela API: não é erro, é onde ele mora.
			perfilErro: state.coexistencia === true ? null : profile.erro,
			/** true: o número também está no app WhatsApp Business; perfil, foto e nome mudam por lá. */
			coexistencia: state.coexistencia,
			nomeExibicao: resolveWhatsappDisplayNameView({
				fallbackName: phone.nome,
				meta: state.nome,
				pedido: phone.metadados?.pedidoNome,
				now: new Date(),
			}),
		},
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

	const phone = await getOrganizationMetaPhone({ phoneId: input.phoneId, organizationId });
	await assertWhatsappPhoneEditableFromApi(phone);

	const response = await fetch(`${WHATSAPP_GRAPH_API_BASE_URL}/${phone.whatsappTelefoneId}/whatsapp_business_profile`, {
		method: "POST",
		headers: { Authorization: `Bearer ${phone.token}`, "Content-Type": "application/json" },
		body: JSON.stringify(buildMetaBusinessProfilePayload(input.profile)),
		signal: AbortSignal.timeout(15_000),
	});
	const body = (await response.json().catch(() => ({}))) as { success?: boolean } & TMetaGraphError;
	if (!response.ok || body.error || body.success === false) {
		throw metaHttpError(describeMetaGraphError(body, "A Meta recusou a atualização do perfil. Tente de novo em instantes."));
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
