import { formatPhoneForInternalGateway } from "@/lib/whatsapp/utils";
import type { TLinkTypeEnum } from "@/schemas/enums";
import type { TLinkDestination } from "@/schemas/links";

type TLinkDestinationOf<TType extends TLinkTypeEnum> = Extract<TLinkDestination, { tipo: TType }>;

type TBuildLinkUrlParams<TType extends TLinkTypeEnum> = {
	organizacaoId: string | null;
	destino: TLinkDestinationOf<TType>;
	/** Origem do app que está resolvendo (a do próprio request): o destino interno fica no mesmo ambiente. */
	origin: string;
	/** O próprio código, para destinos cuja página se autoriza pelo link (e morre com a revogação dele). */
	codigo?: string | null;
};

type TLinkTypeDefinition<TType extends TLinkTypeEnum> = {
	label: string;
	/** URL final, ou `null` quando o destino não fecha (o link cai na página de indisponível). */
	buildUrl: (params: TBuildLinkUrlParams<TType>) => string | null;
};

/**
 * Registro dos tipos de link. Tipo novo = membro em `LinkTypeEnum` (schemas/enums.ts), membro na
 * união de `LinkDestinationSchema` (schemas/links.ts) e uma entrada aqui. O banco não muda.
 */
export const LINK_TYPES: { [TType in TLinkTypeEnum]: TLinkTypeDefinition<TType> } = {
	PERFIL_CLIENTE: {
		label: "Perfil do cliente no clube",
		// Quem abre um link está no celular: o perfil já nasce no modo mobile.
		buildUrl: ({ organizacaoId, destino, origin }) =>
			organizacaoId ? `${origin}/point-of-interaction/${organizacaoId}/client-profile/${destino.clienteId}?mode=mobile` : null,
	},
	RANKING_VENDEDOR: {
		label: "Ranking da competição de vendedores",
		// A página lê o link de novo pelo código: o id do vendedor nunca vai na URL, e revogar o link
		// fecha a página.
		buildUrl: ({ codigo, origin }) => (codigo ? `${origin}/seller-ranking/${codigo}` : null),
	},
	WHATSAPP_CLIENTE: {
		label: "Conversa no WhatsApp do cliente",
		buildUrl: ({ destino }) => {
			const phone = formatPhoneForInternalGateway(destino.telefone);
			return /^55\d{10,11}$/.test(phone) ? `https://wa.me/${phone}` : null;
		},
	},
};

export function buildLinkTargetUrl({
	organizacaoId,
	destino,
	origin,
	codigo,
}: {
	organizacaoId: string | null;
	destino: TLinkDestination;
	origin: string;
	codigo?: string | null;
}) {
	// Correlação tipo ↔ destino que o TypeScript não acompanha através do índice: o Zod já garantiu.
	const definition = LINK_TYPES[destino.tipo] as TLinkTypeDefinition<TLinkTypeEnum>;
	return definition.buildUrl({ organizacaoId, destino: destino as never, origin, codigo });
}

/** URL pública de um link — a forma que sai do nosso controle (QR, WhatsApp, impressos). */
export function buildPublicLinkUrl({ codigo, origin }: { codigo: string; origin: string }) {
	return `${origin.replace(/\/+$/, "")}/redirects?link=${codigo}`;
}
