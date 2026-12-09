import { isPublicResearchUrl } from "@/schemas/organization-research";
import type { TLookupStore } from "@/lib/lookups";
import { MonidError, type TJson, type TMonidTransport } from "@/lib/monid/client";
import type { TResearchPage } from "./types";

/*
 * O que os adaptadores da pesquisa compartilham: o transporte da Monid, o cache de dados públicos
 * e a evidência coletada (fontes citáveis e imagens que o modelo pode usar).
 */

/** Imagens por destaque ou por lista de fotos: o suficiente para um cardápio em páginas. */
export const IMAGES_PER_PAGE = 8;

export function createResearchContext({ transport, lookups }: { transport: TMonidTransport; lookups?: TLookupStore | null }) {
	const sources = new Map<string, TResearchPage>();
	const images = new Set<string>();
	function remember(item: TResearchPage) {
		for (const image of [...item.imagens, ...(item.imagemUrl ? [item.imagemUrl] : [])]) images.add(image);
		sources.set(item.url, item);
		return item;
	}
	const urls = (values: unknown) =>
		Array.isArray(values) ? values.filter((v): v is string => typeof v === "string" && isPublicResearchUrl(v)).slice(0, 12) : [];

	const text = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
	/** AnyAPI answers `{ found, data }`; `found: false` (not billed) is an empty answer, not an error. */
	const anyData = (raw: unknown) => {
		const object = raw as TJson | undefined;
		if (!object || typeof object !== "object") throw new MonidError("RESPONSE");
		return object.found === false ? null : ((object.data as TJson | undefined) ?? null);
	};
	return { executeRaw: transport.executeRaw, lookups: lookups ?? null, sources, images, remember, urls, text, anyData };
}
export type TResearchContext = ReturnType<typeof createResearchContext>;
export type { TJson };
