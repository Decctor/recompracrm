import z from "zod";
import { AcquisitionChannelEnum } from "./enums";

const ACQUISITION_TEXT_MAX_LENGTH = 200;

function optionalAcquisitionText(label: string) {
	return z
		.string({ invalid_type_error: `Tipo inválido para ${label}.` })
		.transform((value) => value.trim().slice(0, ACQUISITION_TEXT_MAX_LENGTH))
		.optional()
		.nullable()
		.transform((value) => (value ? value : null));
}

/**
 * Primeiro toque de quem criou a organização: de onde veio a primeira visita ao site.
 * Gravado uma vez, na criação, a partir do cookie `recompra_aquisicao`; nunca editado.
 * Fica fora de `OrganizationSchema`: só o servidor escreve.
 */
export const OrganizationAcquisitionSchema = z.object({
	canal: AcquisitionChannelEnum,
	origem: optionalAcquisitionText("origem"),
	midia: optionalAcquisitionText("mídia"),
	campanha: optionalAcquisitionText("campanha"),
	conteudo: optionalAcquisitionText("conteúdo"),
	termo: optionalAcquisitionText("termo"),
	gclid: optionalAcquisitionText("gclid"),
	fbclid: optionalAcquisitionText("fbclid"),
	parceiro: optionalAcquisitionText("parceiro"),
	referenciador: optionalAcquisitionText("referenciador"),
	paginaEntrada: optionalAcquisitionText("página de entrada"),
	primeiroAcessoEm: z
		.string({ required_error: "Data do primeiro acesso não informada.", invalid_type_error: "Tipo inválido para data do primeiro acesso." })
		.datetime({ message: "Data do primeiro acesso inválida." }),
});
export type TOrganizationAcquisition = z.infer<typeof OrganizationAcquisitionSchema>;
