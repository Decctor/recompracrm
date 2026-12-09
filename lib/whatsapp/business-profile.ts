import { WhatsappBusinessVerticalEnum, type TWhatsappBusinessVerticalEnum } from "@/schemas/enums";
import { z } from "zod";

/**
 * Perfil comercial de um número oficial — o que o cliente vê ao tocar no nome da loja no WhatsApp.
 * Vive na Meta (`/{phone-id}/whatsapp_business_profile`), não no nosso banco: lemos e gravamos lá,
 * sem cópia local que possa divergir do que o aparelho mostra.
 *
 * O nome de exibição tem fluxo próprio (revisão da Meta, `display-name.ts`) e a foto sobe pelo
 * upload resumível (`/api/whatsapp-connections/business-profile/photo`). Em números em coexistência
 * (também no app WhatsApp Business) a Meta não aceita nada disso pela API: muda pelo app.
 */

export const WHATSAPP_BUSINESS_PROFILE_LIMITS = {
	sobre: 139,
	descricao: 512,
	endereco: 256,
	email: 128,
	site: 256,
	sites: 2,
} as const;

/**
 * Foto do perfil: JPG ou PNG até 5 MB. A Meta recorta em círculo e mostra em 640×640, então a tela
 * manda a imagem já quadrada nesse tamanho, em JPEG (fundo transparente vira preto no WhatsApp).
 */
export const WHATSAPP_PROFILE_PHOTO_LIMITS = {
	tipos: ["image/jpeg", "image/png"],
	tamanhoMaximo: 5 * 1024 * 1024,
	lado: 640,
	ladoMinimo: 192,
} as const;

export const WHATSAPP_BUSINESS_VERTICAL_LABELS: Record<TWhatsappBusinessVerticalEnum, string> = {
	UNDEFINED: "Não definida",
	OTHER: "Outra",
	AUTO: "Automotivo",
	BEAUTY: "Beleza, estética e cuidados pessoais",
	APPAREL: "Vestuário",
	EDU: "Educação",
	ENTERTAIN: "Entretenimento",
	EVENT_PLAN: "Eventos",
	FINANCE: "Finanças e bancos",
	GROCERY: "Mercado e supermercado",
	GOVT: "Serviços públicos",
	HOTEL: "Hotelaria e hospedagem",
	HEALTH: "Saúde",
	NONPROFIT: "Organização sem fins lucrativos",
	PROF_SERVICES: "Serviços profissionais",
	RETAIL: "Varejo",
	TRAVEL: "Viagens e transporte",
	RESTAURANT: "Restaurante",
};

const optionalText = (label: string, max: number) =>
	z
		.string({ invalid_type_error: `Tipo inválido para ${label}.` })
		.trim()
		.max(max, `${label[0]?.toUpperCase()}${label.slice(1)} pode ter até ${max} caracteres.`);

const WebsiteSchema = z
	.string({ invalid_type_error: "Tipo inválido para site." })
	.trim()
	.max(WHATSAPP_BUSINESS_PROFILE_LIMITS.site, `Cada site pode ter até ${WHATSAPP_BUSINESS_PROFILE_LIMITS.site} caracteres.`)
	.refine((value) => /^https?:\/\/[^\s.]+\.[^\s]+$/i.test(value), "Informe o site completo, começando com https://.");

export const WhatsappBusinessProfileSchema = z.object({
	sobre: optionalText("o recado (sobre)", WHATSAPP_BUSINESS_PROFILE_LIMITS.sobre),
	descricao: optionalText("a descrição", WHATSAPP_BUSINESS_PROFILE_LIMITS.descricao),
	endereco: optionalText("o endereço", WHATSAPP_BUSINESS_PROFILE_LIMITS.endereco),
	email: optionalText("o e-mail", WHATSAPP_BUSINESS_PROFILE_LIMITS.email).refine(
		(value) => value === "" || z.string().email().safeParse(value).success,
		"E-mail inválido.",
	),
	sites: z
		.array(WebsiteSchema, { invalid_type_error: "Tipo inválido para sites." })
		.max(WHATSAPP_BUSINESS_PROFILE_LIMITS.sites, `A Meta aceita até ${WHATSAPP_BUSINESS_PROFILE_LIMITS.sites} sites.`),
	categoria: WhatsappBusinessVerticalEnum,
});
export type TWhatsappBusinessProfile = z.infer<typeof WhatsappBusinessProfileSchema>;

export type TWhatsappBusinessProfileView = TWhatsappBusinessProfile & { fotoUrl: string | null };

export type TMetaBusinessProfile = {
	about?: string | null;
	address?: string | null;
	description?: string | null;
	email?: string | null;
	websites?: string[] | null;
	vertical?: string | null;
	profile_picture_url?: string | null;
};

export const META_BUSINESS_PROFILE_FIELDS = "about,address,description,email,profile_picture_url,websites,vertical";

export function mapMetaBusinessProfile(raw: TMetaBusinessProfile | null | undefined): TWhatsappBusinessProfileView {
	const vertical = WhatsappBusinessVerticalEnum.safeParse(raw?.vertical);
	return {
		sobre: raw?.about ?? "",
		descricao: raw?.description ?? "",
		endereco: raw?.address ?? "",
		email: raw?.email ?? "",
		sites: (raw?.websites ?? []).filter((site) => typeof site === "string" && site.length > 0).slice(0, WHATSAPP_BUSINESS_PROFILE_LIMITS.sites),
		categoria: vertical.success ? vertical.data : "UNDEFINED",
		fotoUrl: raw?.profile_picture_url || null,
	};
}

/**
 * Corpo do POST. Campos vazios vão vazios (a Meta limpa o campo), exceto `about`, que a Meta exige
 * com ao menos 1 caractere — vazio, ele fica de fora e o recado atual permanece. `vertical`
 * "UNDEFINED" também fica de fora: a Meta não aceita voltar uma categoria para indefinida.
 */
export function buildMetaBusinessProfilePayload(profile: TWhatsappBusinessProfile) {
	const payload: Record<string, unknown> = {
		messaging_product: "whatsapp",
		description: profile.descricao,
		address: profile.endereco,
		email: profile.email,
		websites: profile.sites.filter((site) => site.length > 0),
	};
	if (profile.sobre.length > 0) payload.about = profile.sobre;
	if (profile.categoria !== "UNDEFINED") payload.vertical = profile.categoria;
	return payload;
}
