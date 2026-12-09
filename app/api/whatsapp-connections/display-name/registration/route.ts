import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { markWhatsappDisplayNameConcluded, resolveWhatsappDisplayNameView } from "@/lib/whatsapp/display-name";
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
import { db } from "@/services/drizzle";
import { whatsappConnectionPhones } from "@/services/drizzle/schema/whatsapp-connections";
import { eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

/**
 * Conclui a troca de nome aprovada: a Meta só aplica o nome novo quando o número é registrado de
 * novo (`POST /{phone-id}/register`), em até 14 dias da aprovação. O registro pede o PIN da
 * confirmação em duas etapas do número; ele passa direto para a Meta e nunca é guardado.
 */

const RegisterWhatsappDisplayNameInputSchema = z.object({
	phoneId: z.string({ required_error: "Telefone não informado.", invalid_type_error: "Tipo inválido para o telefone." }),
	pin: z.string({ required_error: "Informe o PIN.", invalid_type_error: "Tipo inválido para o PIN." }).regex(/^\d{6}$/, "O PIN tem 6 números."),
});
export type TRegisterWhatsappDisplayNameInput = z.infer<typeof RegisterWhatsappDisplayNameInputSchema>;

async function registerWhatsappDisplayName({ input, session }: { input: TRegisterWhatsappDisplayNameInput; session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const phone = await getOrganizationMetaPhone({ phoneId: input.phoneId, organizationId });
	const state = await fetchWhatsappPhoneProfileState(phone);
	if (state.coexistencia === true) throw new createHttpError.Conflict(COEXISTENCE_PROFILE_MESSAGE);

	const now = new Date();
	const view = resolveWhatsappDisplayNameView({ fallbackName: phone.nome, meta: state.nome, pedido: phone.metadados?.pedidoNome, now });
	if (view.pedido?.etapa !== "APROVADO") {
		throw new createHttpError.Conflict("Não há nome aprovado esperando para entrar em vigor neste número.");
	}

	const response = await fetch(`${WHATSAPP_GRAPH_API_BASE_URL}/${phone.whatsappTelefoneId}/register`, {
		method: "POST",
		headers: { Authorization: `Bearer ${phone.token}`, "Content-Type": "application/json" },
		body: JSON.stringify({ messaging_product: "whatsapp", pin: input.pin }),
		signal: AbortSignal.timeout(20_000),
	});
	const body = (await response.json().catch(() => ({}))) as { success?: boolean } & TMetaGraphError;
	if (!response.ok || body.error || body.success === false) {
		throw metaHttpError(describeMetaGraphError(body, "A Meta não concluiu o registro. Confira o PIN e tente de novo."));
	}

	const nome = view.pedido.nome;
	const pedido = phone.metadados?.pedidoNome;
	await writeWhatsappDisplayNameRequest({
		phoneId: phone.id,
		pedido: markWhatsappDisplayNameConcluded(
			pedido ?? { nome, solicitadoEm: now.toISOString(), autorId: null, decisao: "APROVADO", decididoEm: null, motivoRecusa: null, concluidoEm: null },
			now,
		),
	});
	await db.update(whatsappConnectionPhones).set({ nome }).where(eq(whatsappConnectionPhones.id, phone.id));

	return {
		data: { phoneId: input.phoneId, nome },
		message: "Nome trocado. Pode levar alguns minutos para aparecer no WhatsApp dos clientes.",
	};
}
export type TRegisterWhatsappDisplayNameOutput = Awaited<ReturnType<typeof registerWhatsappDisplayName>>;

async function registerWhatsappDisplayNameRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session?.membership) throw new createHttpError.Unauthorized("Você precisa estar autenticado para acessar esse recurso.");
	if (!session.membership.permissoes.empresa.editar) {
		throw new createHttpError.Forbidden("Você não tem permissão para editar os dados da empresa.");
	}

	const input = RegisterWhatsappDisplayNameInputSchema.parse(await request.json());
	const result = await registerWhatsappDisplayName({ input, session });
	return NextResponse.json(result);
}

export const POST = appApiHandler({ POST: registerWhatsappDisplayNameRoute });
