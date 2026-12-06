import { renderBrandAssetPng } from "@/lib/brand/render";
import { fetchOrganizationLogoAsDataUrl } from "@/lib/organizations/invite-header/render";
import { sendTemplateWhatsappMessage, uploadMediaToWhatsapp } from "@/lib/whatsapp";
import { getPlatformWhatsappSender } from "@/lib/whatsapp/platform-sender";
import { formatPhoneForInternalGateway, sanitizeTemplateParameter } from "@/lib/whatsapp/utils";
import { db } from "@/services/drizzle";
import { organizations, sellers } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import {
	buildOperatorAccessHeaderElement,
	OPERATOR_ACCESS_HEADER_HEIGHT,
	OPERATOR_ACCESS_HEADER_WIDTH,
	type TOperatorAccessHeaderPayload,
} from "./header";
import {
	formatOperatorName,
	getOperatorFirstName,
	OPERATOR_ACCESS_PARAM_NAMES,
	OPERATOR_ACCESS_PASSWORD_PATTERN,
	OPERATOR_ACCESS_TEMPLATE_LANGUAGE,
	OPERATOR_ACCESS_TEMPLATE_NAME,
} from "./template";

type TRenderOperatorAccessHeaderPayload = Omit<TOperatorAccessHeaderPayload, "organizationLogoDataUrl"> & {
	organizationLogoUrl: string | null;
};

export async function renderOperatorAccessHeaderPng({ organizationLogoUrl, ...payload }: TRenderOperatorAccessHeaderPayload): Promise<Buffer> {
	const organizationLogoDataUrl = await fetchOrganizationLogoAsDataUrl(organizationLogoUrl);
	const element = await buildOperatorAccessHeaderElement({ ...payload, organizationLogoDataUrl });
	return renderBrandAssetPng({ element, width: OPERATOR_ACCESS_HEADER_WIDTH, height: OPERATOR_ACCESS_HEADER_HEIGHT });
}

/** 10–11 dígitos locais, ou 12–13 já com o 55. Abaixo disso não é um celular discável. */
function isDialablePhone(phone: string) {
	const digits = phone.replace(/\D/g, "");
	return digits.length >= 10 && digits.length <= 13;
}

/**
 * Envia ao WhatsApp do operador a senha dele, pelo número da RecompraCRM (o mesmo das transferências
 * e convites), com o cabeçalho na identidade da loja.
 *
 * Envia o que está salvo no banco, nunca o que está num formulário: a mensagem tem que bater com a
 * senha que o ponto de interação vai aceitar.
 *
 * O cabeçalho vai como mídia enviada à Meta (`id`), não como URL pública: a imagem traz a senha e
 * não pode ficar num bucket aberto.
 */
export async function sendOperatorAccessWhatsapp({ organizacaoId, sellerId }: { organizacaoId: string; sellerId: string }) {
	const [seller, organization] = await Promise.all([
		db.query.sellers.findFirst({
			where: and(eq(sellers.id, sellerId), eq(sellers.organizacaoId, organizacaoId)),
			columns: { id: true, nome: true, telefone: true, senhaOperador: true, ativo: true },
		}),
		db.query.organizations.findFirst({
			where: eq(organizations.id, organizacaoId),
			columns: { nome: true, logoUrl: true, corPrimaria: true, corSecundaria: true, corSecundariaForeground: true },
		}),
	]);
	if (!seller || !organization) throw new createHttpError.NotFound("Vendedor não encontrado.");
	if (!seller.ativo) throw new createHttpError.BadRequest("O vendedor está inativo. Ative o cadastro antes de enviar o acesso.");
	if (!seller.telefone || !isDialablePhone(seller.telefone)) {
		throw new createHttpError.BadRequest("Cadastre um telefone válido para o vendedor antes de enviar o acesso.");
	}
	if (!OPERATOR_ACCESS_PASSWORD_PATTERN.test(seller.senhaOperador)) {
		throw new createHttpError.BadRequest("Defina uma senha de operador de 5 dígitos antes de enviar o acesso.");
	}

	const sender = getPlatformWhatsappSender();
	if (!sender) throw new createHttpError.ServiceUnavailable("O envio por WhatsApp da plataforma não está configurado.");

	const headerPng = await renderOperatorAccessHeaderPng({
		organizationName: organization.nome,
		organizationLogoUrl: organization.logoUrl,
		organizationPrimaryColor: organization.corPrimaria,
		organizationSecondaryColor: organization.corSecundaria,
		organizationSecondaryForeground: organization.corSecundariaForeground,
		operatorName: formatOperatorName(seller.nome),
		password: seller.senhaOperador,
	});
	const { mediaId } = await uploadMediaToWhatsapp({
		fromPhoneNumberId: sender.fromPhoneNumberId,
		fileBuffer: headerPng,
		mimeType: "image/png",
		filename: `acesso-operador-${seller.id}.png`,
		whatsappToken: sender.whatsappToken,
		graphApiBaseUrl: sender.graphApiBaseUrl,
	});

	const result = await sendTemplateWhatsappMessage({
		fromPhoneNumberId: sender.fromPhoneNumberId,
		whatsappToken: sender.whatsappToken,
		graphApiBaseUrl: sender.graphApiBaseUrl,
		templatePayload: {
			messaging_product: "whatsapp",
			to: formatPhoneForInternalGateway(seller.telefone),
			type: "template",
			template: {
				name: OPERATOR_ACCESS_TEMPLATE_NAME,
				language: { code: OPERATOR_ACCESS_TEMPLATE_LANGUAGE },
				components: [
					{ type: "header", parameters: [{ type: "image", image: { id: mediaId } }] },
					{
						type: "body",
						parameters: [
							{ type: "text", parameter_name: OPERATOR_ACCESS_PARAM_NAMES.operadorNome, text: sanitizeTemplateParameter(getOperatorFirstName(seller.nome)) },
							{ type: "text", parameter_name: OPERATOR_ACCESS_PARAM_NAMES.organizacaoNome, text: sanitizeTemplateParameter(organization.nome) },
							{ type: "text", parameter_name: OPERATOR_ACCESS_PARAM_NAMES.numeroOperador, text: seller.senhaOperador },
						],
					},
				],
			},
		},
	});

	return { sellerId: seller.id, telefone: seller.telefone, whatsappMessageId: result.whatsappMessageId };
}
