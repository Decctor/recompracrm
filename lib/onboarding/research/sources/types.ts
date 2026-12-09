import type { TOrganizationResearchResult } from "@/schemas/organization-research";

/** Tipos da evidência da pesquisa, compartilhados pelos adaptadores e pelo orquestrador. */

export type TResearchPage = {
	url: string;
	titulo: string;
	texto: string;
	imagemUrl: string | null;
	imagens: string[];
	links: string[];
	publicadoEm?: string | null;
	tipoFonte?: TResearchSourceType;
	/** Post em vídeo (reel): a fala pode ser transcrita. */
	video?: boolean;
};
export type TResearchSourceType =
	| "WEB"
	| "INSTAGRAM_PERFIL"
	| "INSTAGRAM_POST"
	/** Destaque (stories fixados) do Instagram; o texto vem da leitura das imagens. */
	| "INSTAGRAM_DESTAQUE"
	| "GOOGLE_MAPS"
	/** Cardápio estruturado que o Google Maps mostra para o lugar. */
	| "GOOGLE_MAPS_CARDAPIO"
	/** Fotos publicadas pela própria empresa no Google Maps; o texto vem da leitura das imagens. */
	| "GOOGLE_MAPS_FOTOS";
export type TResearchCatalogItem = TOrganizationResearchResult["catalogo"][number];

/** Itens do cardápio do Google Maps que entram no catálogo sem passar pelo modelo. */
export const MAPS_MENU_ITEMS_MAX = 60;
