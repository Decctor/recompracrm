import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { WHATSAPP_PROFILE_PHOTO_LIMITS } from "@/lib/whatsapp/business-profile";
import { uploadTemplateMediaToMeta } from "@/lib/whatsapp/media-upload";
import {
	assertWhatsappPhoneEditableFromApi,
	describeMetaGraphError,
	getOrganizationMetaPhone,
	metaHttpError,
	type TMetaGraphError,
	WHATSAPP_GRAPH_API_BASE_URL,
} from "@/lib/whatsapp/phone-profile-meta";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

/**
 * Foto do perfil de um número oficial. Duas etapas na Meta: o arquivo sobe pelo upload resumível
 * (`/{app-id}/uploads`, que devolve um handle) e o handle vai para o perfil em
 * `profile_picture_handle`. A tela já manda a imagem quadrada em 640×640 (JPEG); aqui só conferimos
 * formato e tamanho. Números em coexistência trocam a foto pelo app.
 */

const UpdateWhatsappProfilePhotoInputSchema = z.object({
	phoneId: z.string({ required_error: "Telefone não informado.", invalid_type_error: "Tipo inválido para o telefone." }),
});
export type TUpdateWhatsappProfilePhotoInput = z.infer<typeof UpdateWhatsappProfilePhotoInputSchema>;

async function updateWhatsappProfilePhoto({
	input,
	file,
	session,
}: {
	input: TUpdateWhatsappProfilePhotoInput;
	file: File;
	session: TAuthUserSession;
}) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	if (!WHATSAPP_PROFILE_PHOTO_LIMITS.tipos.includes(file.type as never)) {
		throw new createHttpError.BadRequest("Envie a foto em JPG ou PNG.");
	}
	if (file.size > WHATSAPP_PROFILE_PHOTO_LIMITS.tamanhoMaximo) {
		throw new createHttpError.BadRequest("A foto pode ter até 5 MB.");
	}

	const appId = process.env.NEXT_PUBLIC_META_APP_ID;
	if (!appId) throw new createHttpError.InternalServerError("Meta app ID não configurado.");

	const phone = await getOrganizationMetaPhone({ phoneId: input.phoneId, organizationId });
	await assertWhatsappPhoneEditableFromApi(phone);

	let handle: string;
	try {
		const uploaded = await uploadTemplateMediaToMeta({
			appId,
			accessToken: phone.token,
			fileBuffer: Buffer.from(await file.arrayBuffer()),
			fileName: file.name || "foto-perfil.jpg",
			fileType: file.type,
		});
		handle = uploaded.headerHandle;
	} catch (error) {
		throw metaHttpError(error instanceof Error ? error.message : "A Meta não recebeu a foto. Tente de novo em instantes.");
	}

	const response = await fetch(`${WHATSAPP_GRAPH_API_BASE_URL}/${phone.whatsappTelefoneId}/whatsapp_business_profile`, {
		method: "POST",
		headers: { Authorization: `Bearer ${phone.token}`, "Content-Type": "application/json" },
		body: JSON.stringify({ messaging_product: "whatsapp", profile_picture_handle: handle }),
		signal: AbortSignal.timeout(15_000),
	});
	const body = (await response.json().catch(() => ({}))) as { success?: boolean } & TMetaGraphError;
	if (!response.ok || body.error || body.success === false) {
		throw metaHttpError(describeMetaGraphError(body, "A Meta recusou a foto. Tente outra imagem."));
	}

	return {
		data: { phoneId: input.phoneId },
		message: "Foto atualizada. Pode levar alguns minutos para aparecer no WhatsApp dos clientes.",
	};
}
export type TUpdateWhatsappProfilePhotoOutput = Awaited<ReturnType<typeof updateWhatsappProfilePhoto>>;

async function updateWhatsappProfilePhotoRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session?.membership) throw new createHttpError.Unauthorized("Você precisa estar autenticado para acessar esse recurso.");
	if (!session.membership.permissoes.empresa.editar) {
		throw new createHttpError.Forbidden("Você não tem permissão para editar os dados da empresa.");
	}

	const formData = await request.formData();
	const input = UpdateWhatsappProfilePhotoInputSchema.parse({ phoneId: formData.get("phoneId") });
	const file = formData.get("file");
	if (!(file instanceof File)) throw new createHttpError.BadRequest("Foto não informada.");

	const result = await updateWhatsappProfilePhoto({ input, file, session });
	return NextResponse.json(result);
}

export const POST = appApiHandler({ POST: updateWhatsappProfilePhotoRoute });

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
