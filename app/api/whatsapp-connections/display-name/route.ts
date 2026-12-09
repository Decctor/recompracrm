import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { buildWhatsappDisplayNameRequest, resolveWhatsappDisplayNameView, validateWhatsappDisplayName } from "@/lib/whatsapp/display-name";
import {
	COEXISTENCE_PROFILE_MESSAGE,
	describeMetaGraphError,
	fetchWhatsappPhoneProfileState,
	getOrganizationMetaPhone,
	metaHttpError,
	type TMetaGraphError,
	WHATSAPP_GRAPH_API_BASE_URL,
	writeWhatsappDisplayNameRequest,
} from "@/lib/whatsapp/phone-profile-meta";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

/**
 * Pede à Meta outro nome de exibição (`POST /{phone-id}` com `new_display_name`). A Meta revisa e
 * avisa pelo webhook `phone_number_name_update`; não há protocolo, então guardamos o pedido em
 * `metadados.pedidoNome` para a tela mostrar quem pediu, quando e o motivo de uma recusa.
 * Números em coexistência trocam o nome pelo app.
 */

const RequestWhatsappDisplayNameInputSchema = z.object({
	phoneId: z.string({ required_error: "Telefone não informado.", invalid_type_error: "Tipo inválido para o telefone." }),
	displayName: z
		.string({ required_error: "Informe o novo nome.", invalid_type_error: "Tipo inválido para o nome." })
		.trim()
		.max(512, "Nome longo demais."),
});
export type TRequestWhatsappDisplayNameInput = z.infer<typeof RequestWhatsappDisplayNameInputSchema>;

async function requestWhatsappDisplayName({ input, session }: { input: TRequestWhatsappDisplayNameInput; session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const phone = await getOrganizationMetaPhone({ phoneId: input.phoneId, organizationId });
	const state = await fetchWhatsappPhoneProfileState(phone);
	if (state.coexistencia === true) throw new createHttpError.Conflict(COEXISTENCE_PROFILE_MESSAGE);

	const now = new Date();
	const current = resolveWhatsappDisplayNameView({ fallbackName: phone.nome, meta: state.nome, pedido: phone.metadados?.pedidoNome, now });
	if (!current.podePedir) {
		throw new createHttpError.Conflict(
			current.pedido?.etapa === "APROVADO"
				? "O nome pedido já foi aprovado: conclua a troca antes de pedir outro."
				: "Já existe um pedido de nome em análise na Meta.",
		);
	}
	const invalid = validateWhatsappDisplayName({ nome: input.displayName, atual: current.atual });
	if (invalid) throw new createHttpError.BadRequest(invalid);

	const response = await fetch(`${WHATSAPP_GRAPH_API_BASE_URL}/${phone.whatsappTelefoneId}`, {
		method: "POST",
		headers: { Authorization: `Bearer ${phone.token}`, "Content-Type": "application/json" },
		body: JSON.stringify({ new_display_name: input.displayName }),
		signal: AbortSignal.timeout(15_000),
	});
	const body = (await response.json().catch(() => ({}))) as { success?: boolean } & TMetaGraphError;
	if (!response.ok || body.error || body.success === false) {
		throw metaHttpError(describeMetaGraphError(body, "A Meta não aceitou o pedido de nome. Tente de novo em instantes."));
	}

	await writeWhatsappDisplayNameRequest({
		phoneId: phone.id,
		pedido: buildWhatsappDisplayNameRequest({ nome: input.displayName, autorId: session.user.id, now }),
	});

	return {
		data: { phoneId: input.phoneId },
		message: "Pedido enviado. A Meta costuma revisar em até 3 dias; avisamos aqui quando decidir.",
	};
}
export type TRequestWhatsappDisplayNameOutput = Awaited<ReturnType<typeof requestWhatsappDisplayName>>;

async function requestWhatsappDisplayNameRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session?.membership) throw new createHttpError.Unauthorized("Você precisa estar autenticado para acessar esse recurso.");
	if (!session.membership.permissoes.empresa.editar) {
		throw new createHttpError.Forbidden("Você não tem permissão para editar os dados da empresa.");
	}

	const input = RequestWhatsappDisplayNameInputSchema.parse(await request.json());
	const result = await requestWhatsappDisplayName({ input, session });
	return NextResponse.json(result);
}

export const POST = appApiHandler({ POST: requestWhatsappDisplayNameRoute });
