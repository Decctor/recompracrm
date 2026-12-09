import { db } from "@/services/drizzle";
import {
	type TWhatsappConnectionPhoneMetadados,
	whatsappConnectionPhones,
	whatsappConnections,
} from "@/services/drizzle/schema/whatsapp-connections";
import { and, eq, isNull, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import {
	applyWhatsappDisplayNameDecision,
	isSameWhatsappNumber,
	mapMetaPhoneNameFields,
	META_PHONE_NAME_FIELDS,
	type TMetaPhoneNameState,
	type TWhatsappDisplayNameEvent,
	type TWhatsappDisplayNameRequest,
} from "./display-name";

/**
 * O que as rotas de perfil, foto e nome de exibição compartilham: as credenciais do número na Meta,
 * se ele está em coexistência (também no app WhatsApp Business) e o estado do nome.
 *
 * Coexistência decide o que dá para mudar daqui: a Meta não aceita perfil, foto nem nome pela API
 * nesses números — tudo isso segue no app do celular.
 */

export const WHATSAPP_GRAPH_API_BASE_URL = "https://graph.facebook.com/v25.0";

export type TMetaGraphError = { error?: { message?: string; error_user_msg?: string; error_user_title?: string; code?: number } };

export type TOrganizationMetaPhone = {
	id: string;
	nome: string;
	numero: string;
	whatsappTelefoneId: string;
	token: string;
	metadados: TWhatsappConnectionPhoneMetadados | null;
};

export async function getOrganizationMetaPhone({
	phoneId,
	organizationId,
}: {
	phoneId: string;
	organizationId: string;
}): Promise<TOrganizationMetaPhone> {
	const [phone] = await db
		.select({
			id: whatsappConnectionPhones.id,
			nome: whatsappConnectionPhones.nome,
			numero: whatsappConnectionPhones.numero,
			metadados: whatsappConnectionPhones.metadados,
			whatsappTelefoneId: whatsappConnectionPhones.whatsappTelefoneId,
			tipoConexao: whatsappConnections.tipoConexao,
			token: whatsappConnections.token,
		})
		.from(whatsappConnectionPhones)
		.innerJoin(whatsappConnections, eq(whatsappConnections.id, whatsappConnectionPhones.conexaoId))
		.where(
			and(
				eq(whatsappConnectionPhones.id, phoneId),
				eq(whatsappConnections.organizacaoId, organizationId),
				isNull(whatsappConnectionPhones.dataDesativacao),
			),
		)
		.limit(1);
	if (!phone) throw new createHttpError.NotFound("Telefone não encontrado nesta organização.");
	if (phone.tipoConexao !== "META_CLOUD_API") {
		throw new createHttpError.BadRequest("O perfil comercial só existe em números conectados pela Meta.");
	}
	if (!phone.whatsappTelefoneId || !phone.token) {
		throw new createHttpError.BadRequest("Este número está sem as credenciais da Meta. Reconecte-o para editar o perfil.");
	}
	return {
		id: phone.id,
		nome: phone.nome,
		numero: phone.numero,
		whatsappTelefoneId: phone.whatsappTelefoneId,
		token: phone.token,
		metadados: phone.metadados ?? null,
	};
}

/** 502 com a mensagem visível: o que a Meta recusou é útil para a loja corrigir. */
export function metaHttpError(message: string) {
	return createHttpError(502, message, { expose: true });
}

export function describeMetaGraphError(body: TMetaGraphError, fallback: string) {
	return body.error?.error_user_msg || body.error?.message || fallback;
}

async function fetchPhoneFields(phone: Pick<TOrganizationMetaPhone, "whatsappTelefoneId" | "token">, fields: string) {
	try {
		const response = await fetch(`${WHATSAPP_GRAPH_API_BASE_URL}/${phone.whatsappTelefoneId}?fields=${fields}`, {
			headers: { Authorization: `Bearer ${phone.token}` },
			signal: AbortSignal.timeout(15_000),
			cache: "no-store",
		});
		const body = (await response.json().catch(() => null)) as (Record<string, unknown> & TMetaGraphError) | null;
		if (!response.ok || !body || body.error) return null;
		return body;
	} catch {
		return null;
	}
}

/**
 * Coexistência e nome, em duas leituras separadas que nunca lançam: um campo que a Meta recuse não
 * pode derrubar a tela do perfil. `coexistencia` null = não deu para saber.
 */
export async function fetchWhatsappPhoneProfileState(phone: Pick<TOrganizationMetaPhone, "whatsappTelefoneId" | "token">): Promise<{
	coexistencia: boolean | null;
	nome: TMetaPhoneNameState;
}> {
	const [platform, name] = await Promise.all([
		fetchPhoneFields(phone, "is_on_biz_app,platform_type"),
		fetchPhoneFields(phone, META_PHONE_NAME_FIELDS),
	]);
	return {
		coexistencia: platform ? platform.is_on_biz_app === true : null,
		nome: mapMetaPhoneNameFields(name),
	};
}

export const COEXISTENCE_PROFILE_MESSAGE =
	"Este número também está no app WhatsApp Business. A Meta só deixa mudar perfil, foto e nome pelo app do celular.";

/** Recusa a escrita em número em coexistência antes de ouvir um erro genérico da Meta. */
export async function assertWhatsappPhoneEditableFromApi(phone: Pick<TOrganizationMetaPhone, "whatsappTelefoneId" | "token">) {
	const { coexistencia } = await fetchWhatsappPhoneProfileState(phone);
	if (coexistencia === true) throw new createHttpError.Conflict(COEXISTENCE_PROFILE_MESSAGE);
}

/** Grava `metadados.pedidoNome` sem tocar nos outros campos do jsonb. */
export async function writeWhatsappDisplayNameRequest({ phoneId, pedido }: { phoneId: string; pedido: TWhatsappDisplayNameRequest }) {
	await db
		.update(whatsappConnectionPhones)
		.set({
			metadados: sql`coalesce(${whatsappConnectionPhones.metadados}, '{}'::jsonb) || jsonb_build_object('pedidoNome', ${JSON.stringify(pedido)}::jsonb)`,
		})
		.where(eq(whatsappConnectionPhones.id, phoneId));
}

/**
 * Webhook `phone_number_name_update`: grava a decisão no pedido do número certo. O evento traz o
 * WABA e o número formatado, sem o ID do telefone; números desativados também recebem (a decisão
 * vale para quando voltarem).
 */
export async function handleWhatsappDisplayNameEvents(events: TWhatsappDisplayNameEvent[]) {
	const now = new Date();
	for (const event of events) {
		const phones = await db
			.select({ id: whatsappConnectionPhones.id, numero: whatsappConnectionPhones.numero, metadados: whatsappConnectionPhones.metadados })
			.from(whatsappConnectionPhones)
			.where(eq(whatsappConnectionPhones.whatsappBusinessAccountId, event.whatsappBusinessAccountId));
		const matches = phones.filter((phone) => isSameWhatsappNumber(phone.numero, event.numero));
		if (matches.length === 0) {
			console.warn("[WHATSAPP_WEBHOOK] [PHONE_NAME] Número não encontrado:", { waba: event.whatsappBusinessAccountId, decisao: event.decisao });
			continue;
		}
		for (const phone of matches) {
			const pedido = applyWhatsappDisplayNameDecision({ pedido: phone.metadados?.pedidoNome, event, now });
			await writeWhatsappDisplayNameRequest({ phoneId: phone.id, pedido });
		}
		console.log("[WHATSAPP_WEBHOOK] [PHONE_NAME] Decisão registrada:", {
			waba: event.whatsappBusinessAccountId,
			decisao: event.decisao,
			telefones: matches.length,
		});
	}
}
