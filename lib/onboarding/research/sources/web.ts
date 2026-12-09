import { readLookup, writeLookup } from "@/lib/lookups";
import { MonidError, type TJson } from "@/lib/monid/client";
import { isPublicResearchUrl } from "@/schemas/organization-research";
import type { TResearchPage } from "./types";
import type { TResearchContext } from "./context";

/** Web: busca e leitura de páginas (Exa) e agregadores abertos no navegador (TinyFish). */
export function createWebSource(ctx: TResearchContext) {
	const { executeRaw, lookups, remember, urls, text } = ctx;
	async function execute(endpoint: "/search" | "/contents", body: TJson) {
		const parsed = (await executeRaw("exa", endpoint, { body }, 5)) as TJson | undefined;
		if (!parsed || !Array.isArray(parsed.results)) throw new MonidError("RESPONSE");
		return parsed.results.slice(0, 5).flatMap((value) => {
			const page = value as TJson;
			if (typeof page.url !== "string" || !isPublicResearchUrl(page.url)) return [];
			const item: TResearchPage = {
				url: page.url,
				titulo: typeof page.title === "string" ? page.title.slice(0, 300) : page.url,
				texto: typeof page.text === "string" ? page.text.slice(0, 6000) : "",
				imagemUrl: typeof page.image === "string" && isPublicResearchUrl(page.image) ? page.image : null,
				imagens: [],
				links: [],
			};
			const extras = page.extras as TJson | undefined;
			item.imagens = urls(extras?.imageLinks);
			item.links = urls(extras?.links);
			item.tipoFonte = "WEB";
			return [remember(item)];
		});
	}

	/**
	 * Agregadores de links (linktr.ee, beacons…) montam os links com JavaScript: a leitura comum traz
	 * o título e nenhum link. TinyFish abre a página num navegador e devolve os links de saída (os do
	 * próprio agregador, rodapé e propaganda, ficam de fora).
	 */
	async function renderLinks(pageUrls: string[]) {
		if (!pageUrls.length || pageUrls.length > 3 || pageUrls.some((url) => !isPublicResearchUrl(url))) throw new MonidError("RESPONSE");
		const rendered = new Map<string, { texto: string; links: string[] }>();
		// O que já está guardado não é aberto de novo; o resto vai numa chamada só.
		const missing: string[] = [];
		for (const url of pageUrls) {
			const hit = await readLookup(lookups, "PAGINA_LINKS", url);
			if (hit?.dados) rendered.set(url, { texto: hit.dados.texto, links: hit.dados.links });
			else missing.push(url);
		}
		if (!missing.length) return rendered;
		const meter = { usd: 0 };
		const raw = (await executeRaw(
			"tinyfish",
			"/fetch",
			{ body: { urls: missing, links: true, format: "markdown", per_url_timeout_ms: 15_000 } },
			missing.length,
			{ meter },
		)) as TJson | undefined;
		for (const row of Array.isArray(raw?.results) ? (raw.results as TJson[]) : []) {
			const url = text(row?.url, 2048);
			if (!url || !missing.includes(url)) continue;
			const host = new URL(url).hostname.replace(/^www\./, "");
			const links = (Array.isArray(row.links) ? row.links : []).filter((link): link is string => {
				if (typeof link !== "string" || !isPublicResearchUrl(link)) return false;
				const linkHost = new URL(link).hostname.replace(/^www\./, "");
				return linkHost !== host && !linkHost.endsWith(`.${host}`);
			});
			const page = { texto: text(row.text, 6000) ?? "", links: [...new Set(links)].slice(0, 20) };
			rendered.set(url, page);
			// Página que não abriu não é guardada: tenta de novo na próxima pesquisa.
			await writeLookup(lookups, "PAGINA_LINKS", url, { dados: { url, ...page }, custoUsd: meter.usd / missing.length });
		}
		return rendered;
	}
	const search = (query: string) =>
		execute("/search", { query, type: "auto", numResults: 5, contents: { text: { maxCharacters: 6000 }, extras: { imageLinks: 3, links: 10 } } });
	const read = (pageUrls: string[]) => {
		if (!pageUrls.length || pageUrls.length > 3 || pageUrls.some((url) => !isPublicResearchUrl(url))) throw new MonidError("RESPONSE");
		return execute("/contents", { urls: pageUrls, text: { maxCharacters: 6000 }, extras: { imageLinks: 3, links: 10 } });
	};
	return { search, read, renderLinks };
}
