import { distinguishVariants } from "../item-names";
import { cachedLookup } from "@/lib/lookups";
import { MonidError, type TJson } from "@/lib/monid/client";
import { isPublicResearchUrl } from "@/schemas/organization-research";
import { MAPS_MENU_ITEMS_MAX, type TResearchCatalogItem, type TResearchPage } from "./types";
import { formatOpeningHours, normalizeText, parseAnyApiMapsSearch, parseMapsPlace, parseMapsSearch, type TPlace } from "../research-places";
import { IMAGES_PER_PAGE, type TResearchContext } from "./context";
import { firstAnswer, type THedgeAttempt } from "./hedge";

/**
 * O SerpApi responde em segundos, mas custa US$ 0,015 (100× o Litescrape): entra só quando as fontes
 * baratas não responderam nesse tempo (ou falharam), e no máximo uma vez por pesquisa.
 */
export const MAPS_PREMIUM_AFTER_MS = 20_000;
/** Teto da AnyAPI sem rota fixa (ela escolhe a fonte e troca quando uma cai; a mais barata custa US$ 0,00088). */
const ANYAPI_MAX_COST_USD = 0.0015;

const QUESTION_START =
	/^(tem|teem|tem como|qual|quais|quanto|quantos|quantas|como|quando|onde|aceita|aceitam|voces|vcs|vc|pode|podem|posso|existe|ha|faz|fazem|abre|abrem|funciona|funcionam|precisa|serve|servem|e possivel|da pra|da para|entrega|entregam|vende|vendem|trabalha|trabalham|o que|que tipo|alguma?)\b/;
/** Nome de pessoa da equipe ("o garçom Reinaldo"): a pergunta sai inteira. */
const STAFF_NAME = /\b(garcom|garconete|atendente|funcionari[oa]|colaborador[a]?|gerente|vendedor[a]?|moco|moca|chama|chamad[oa])\b/;
/**
 * No Google, "perguntas" muitas vezes são avaliações. Fica só o que é pergunta de verdade, curta,
 * sem contato, link ou nome de alguém da equipe, sem repetir. Até 8.
 */
export function customerQuestions(texts: unknown[]) {
	const seen = new Set<string>();
	const questions: string[] = [];
	for (const value of texts) {
		if (typeof value !== "string") continue;
		let question = value.replace(/\s+/g, " ").trim();
		// "Que tipo de comida tem aqui? Por favor, veja o cardápio.": fica a pergunta.
		const mark = question.indexOf("?");
		if (mark > 0) question = question.slice(0, mark + 1).replace(/\s+\?$/, "?");
		const plain = normalizeText(question);
		if (question.length < 8 || question.length > 160) continue;
		// Começa como pergunta, ou é curta e termina em "?": comentário longo com "?" no fim é avaliação.
		if (!QUESTION_START.test(plain) && !(question.endsWith("?") && question.length <= 90)) continue;
		if (/\d{6,}|\d{2}[\s.-]?\d{4,5}[\s.-]?\d{4}|@|https?:|www\.|\.com\b/i.test(question) || STAFF_NAME.test(plain)) continue;
		const key = plain.replace(/[^\p{L}\p{N} ]/gu, "").trim();
		if (seen.has(key)) continue;
		seen.add(key);
		questions.push(question);
		if (questions.length >= 8) break;
	}
	return questions;
}

/** Google Maps: lugar, cardápio, fotos da empresa e perguntas de clientes. */
export function createMapsSource(ctx: TResearchContext) {
	const { executeRaw, lookups, remember, urls, text } = ctx;
	/** O lugar vira uma fonte citável: só fatos publicados pelo negócio, nunca avaliações. */
	function rememberPlace(place: TPlace) {
		remember({
			url: place.mapsUrl,
			titulo: `Google Maps — ${place.nome}`.slice(0, 300),
			texto: JSON.stringify({
				nome: place.nome,
				categorias: place.categorias,
				endereco: place.endereco,
				telefone: place.telefone,
				site: place.site,
				descricao: place.descricao,
				horarios: place.horarios ? formatOpeningHours(place.horarios) : null,
				nota: place.nota,
				avaliacoes: place.avaliacoes,
			}).slice(0, 6000),
			imagemUrl: place.fotoUrl,
			imagens: place.fotoUrl ? [place.fotoUrl] : [],
			links: place.site && isPublicResearchUrl(place.site.replace(/^http:/i, "https:")) ? [place.site.replace(/^http:/i, "https:")] : [],
			tipoFonte: "GOOGLE_MAPS",
		});
		return place;
	}
	const mapsParams = { hl: "pt-BR", gl: "br", timeout: 20 };
	const serpParams = { hl: "pt-br", gl: "br", google_domain: "google.com.br" };
	let premiumLeft = 1;
	/** SerpApi como última fonte da corrida, se ainda couber nesta pesquisa. */
	function premiumAttempt<T>(run: (signal: AbortSignal) => Promise<T>): THedgeAttempt<T>[] {
		if (premiumLeft <= 0) return [];
		return [
			{
				startAfterMs: MAPS_PREMIUM_AFTER_MS,
				run: (signal) => {
					premiumLeft--;
					return run(signal);
				},
			},
		];
	}
	/**
	 * Lugares do Google Maps em torno da cidade. Litescrape e AnyAPI correm juntas; o SerpApi entra se
	 * nenhuma responder a tempo (`premiumQuery`: o texto com cidade e UF, porque o `location` dele só
	 * aceita os nomes da própria lista). Não registra fontes: a escolha vem depois.
	 */
	async function mapsSearch(query: string, location: string, { premiumQuery }: { premiumQuery?: string } = {}) {
		if (!query.trim() || query.length > 300 || !location.trim() || location.length > 200) throw new MonidError("RESPONSE");
		return firstAnswer<TPlace[]>(
			[
				{
					startAfterMs: 0,
					run: async (signal) =>
						parseMapsSearch(
							await executeRaw("litescrape", "/google/maps", { queryParams: { ...mapsParams, q: query, type: "search", location, z: 13 } }, 1, {
								signal,
							}),
						),
				},
				{
					startAfterMs: 0,
					run: async (signal) =>
						parseAnyApiMapsSearch(
							await executeRaw("anyapi", "/maps.search", { body: { query, location, limit: 20, language: "pt", max_cost_usd: ANYAPI_MAX_COST_USD } }, 1, {
								signal,
							}),
						),
				},
				...(premiumQuery && premiumQuery.length <= 300
					? premiumAttempt(async (signal) =>
							parseMapsSearch(
								await executeRaw("serpapi", "/google/maps", { queryParams: { ...serpParams, type: "search", q: premiumQuery } }, 1, { signal }),
							),
						)
					: []),
			],
			{ isEmpty: (places) => places.length === 0 },
		);
	}
	/** Detalhes de um lugar (descrição do dono, horários de todos os dias), registrado como fonte. */
	async function mapsPlace(placeId: string) {
		if (!/^[\w-]{10,300}$/.test(placeId)) throw new MonidError("RESPONSE");
		const { dados } = await cachedLookup(lookups, "MAPS_LUGAR", placeId, async () => {
			const meter = { usd: 0 };
			const place = await firstAnswer<TPlace | null>(
				[
					{
						startAfterMs: 0,
						run: async (signal) =>
							parseMapsPlace(await executeRaw("litescrape", "/google/maps", { queryParams: { ...mapsParams, place_id: placeId } }, 1, { meter, signal })),
					},
					...premiumAttempt(async (signal) =>
						parseMapsPlace(await executeRaw("serpapi", "/google/maps", { queryParams: { ...serpParams, place_id: placeId } }, 1, { meter, signal })),
					),
				],
				{ isEmpty: (found) => !found || found.placeId !== placeId },
			);
			if (!place || place.placeId !== placeId) throw new MonidError("RESPONSE");
			return { dados: { lugar: place }, custoUsd: meter.usd };
		});
		if (!dados) throw new MonidError("RESPONSE");
		return rememberPlace(dados.lugar);
	}
	/** Descrições do Google vêm cortadas ("Servido com..."): termina na última palavra inteira. */
	const cleanDescription = (value: unknown) => {
		let description = text(value, 1500);
		if (!description) return null;
		if (/(\.\.\.|…)$/.test(description)) {
			description = description.replace(/(\.\.\.|…)$/, "");
			const cut = Math.max(description.lastIndexOf(" "), description.lastIndexOf(","));
			if (cut > 20) description = description.slice(0, cut);
			description = description.replace(/[\s,;:.-]+$/, "");
		}
		return description || null;
	};
	const brl = (value: number) => value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	/**
	 * Cardápio que o Google Maps mostra para o lugar (seções, itens, preços). Lê só `menu`: a mesma
	 * resposta traz trechos de avaliações e nomes de quem avaliou, que nunca entram na pesquisa.
	 * Os itens com nome viram catálogo direto; preço só com moeda publicada.
	 */
	async function mapsMenu(place: Pick<TPlace, "placeId" | "mapsUrl">) {
		if (!/^[\w-]{10,300}$/.test(place.placeId)) throw new MonidError("RESPONSE");
		const { dados } = await cachedLookup(lookups, "MAPS_CARDAPIO", place.placeId, async () => {
			const meter = { usd: 0 };
			const raw = await executeRaw("litescrape", "/google/maps-menu", { queryParams: { ...mapsParams, place_id: place.placeId } }, 1, { meter });
			const parsed = parseMapsMenu(raw, place.mapsUrl);
			return { dados: parsed ? { pagina: parsed.page, itens: parsed.itens } : null, custoUsd: meter.usd };
		});
		if (!dados) return null;
		return { page: remember(dados.pagina as TResearchPage), itens: dados.itens };
	}
	/** Resposta de /google/maps-menu → fonte e itens. A URL é sempre a do lugar (`#cardapio`): estável no cache. */
	function parseMapsMenu(raw: unknown, mapsUrl: string): { page: TResearchPage; itens: TResearchCatalogItem[] } | null {
		const menu = (raw as TJson | undefined)?.menu as TJson | undefined;
		if (!menu || typeof menu !== "object") return null;
		const link = text(menu.link, 2048);
		const ownLink = link && isPublicResearchUrl(link) ? link : null;
		const url = `${mapsUrl}#cardapio`;
		// Fotos dos destaques do cardápio, casadas pelo nome exato do item.
		const photos = new Map<string, string>();
		for (const highlight of Array.isArray(menu.highlights) ? (menu.highlights as TJson[]).slice(0, 40) : []) {
			const title = text(highlight?.title, 200);
			const photo = text(highlight?.thumbnail, 2048);
			if (title && photo && isPublicResearchUrl(photo)) photos.set(normalizeText(title).trim(), photo);
		}
		const itens: TResearchCatalogItem[] = [];
		const lines: string[] = [];
		for (const section of Array.isArray(menu.sections) ? (menu.sections as TJson[]).slice(0, 30) : []) {
			const categoria = text(section?.title, 120);
			if (categoria) lines.push(`## ${categoria}`);
			for (const entry of Array.isArray(section?.items) ? (section.items as TJson[]) : []) {
				if (itens.length >= MAPS_MENU_ITEMS_MAX) break;
				const nome = text(entry?.title, 200);
				if (!nome) continue;
				const price = entry.extracted_price;
				const currency = typeof entry.currency === "string" && /^[a-z]{3}$/i.test(entry.currency) ? entry.currency.toUpperCase() : null;
				const priced = currency !== null && typeof price === "number" && Number.isFinite(price) && price >= 0 && price < 1e11;
				const descricao = cleanDescription(entry.description);
				const imagemUrl = photos.get(normalizeText(nome).trim()) ?? null;
				itens.push({ nome, descricao, categoria, preco: priced ? price : null, moeda: priced ? currency : null, imagemUrl, fonteUrl: url });
				lines.push(
					`- ${nome}${priced ? ` — ${currency === "BRL" ? `R$ ${brl(price)}` : `${currency} ${price}`}` : ""}${descricao ? `: ${descricao}` : ""}`,
				);
			}
		}
		distinguishVariants(itens);
		if (!itens.length && !ownLink) return null;
		const updated = typeof menu.updated_at === "string" && !Number.isNaN(Date.parse(menu.updated_at)) ? menu.updated_at : null;
		const page: TResearchPage = {
			url,
			titulo: (text(menu.title, 300) ?? "Cardápio no Google Maps").slice(0, 300),
			texto: [
				`Cardápio publicado no Google Maps${text(menu.source, 120) ? ` (fonte: ${text(menu.source, 120)})` : ""}${ownLink ? `: ${ownLink}` : ""}.`,
				...lines,
			]
				.join("\n")
				.slice(0, 6000),
			imagemUrl: null,
			imagens: itens.flatMap((item) => (item.imagemUrl ? [item.imagemUrl] : [])).slice(0, 12),
			links: ownLink ? [ownLink] : [],
			publicadoEm: updated,
			tipoFonte: "GOOGLE_MAPS_CARDAPIO",
		};
		return { page, itens };
	}
	/** Fotos que a própria empresa publicou no Google Maps (nunca as de clientes), para leitura. */
	async function mapsOwnerPhotos(place: Pick<TPlace, "placeId" | "mapsUrl" | "nome">) {
		if (!/^[\w-]{10,300}$/.test(place.placeId)) throw new MonidError("RESPONSE");
		const raw = (await executeRaw(
			"litescrape",
			"/google/maps-photo-list",
			{ queryParams: { ...mapsParams, place_id: place.placeId, category: "by_owner" } },
			1,
		)) as TJson | undefined;
		const photos = Array.isArray(raw?.photos) ? (raw.photos as TJson[]) : [];
		const imagens = urls(photos.filter((photo) => photo?.type === undefined || photo.type === "photo").map((photo) => photo?.image)).slice(
			0,
			IMAGES_PER_PAGE,
		);
		if (!imagens.length) return null;
		return remember({
			url: `${place.mapsUrl}#fotos-da-empresa`,
			titulo: `Google Maps — fotos publicadas por ${place.nome}`.slice(0, 300),
			texto: "",
			imagemUrl: null,
			imagens,
			links: [],
			tipoFonte: "GOOGLE_MAPS_FOTOS",
		});
	}
	/**
	 * Perguntas do "Perguntas e respostas" do Google Maps, só o texto da pergunta: sem autor, foto,
	 * data nem respostas. Só vale se o Google devolver o mesmo lugar (`feature_id` = `data_id`).
	 */
	async function googleQuestions(place: Pick<TPlace, "placeId" | "latitude" | "longitude" | "dataId">) {
		if (!place.dataId || place.latitude === null || place.longitude === null || !/^[\w-]{10,300}$/.test(place.placeId)) return [];
		const { latitude, longitude, dataId } = place;
		const { dados } = await cachedLookup(lookups, "GOOGLE_PERGUNTAS", place.placeId, async () => {
			const meter = { usd: 0 };
			const raw = await executeRaw(
				"dataforseo",
				"/google-business/questions",
				{
					body: {
						// Pelo nome, o Google pode responder com outra filial; pelo place_id, é o lugar escolhido.
						keyword: `place_id:${place.placeId}`,
						location_coordinate: `${latitude.toFixed(7)},${longitude.toFixed(7)},1000`,
						language_code: "pt",
						depth: 20,
					},
				},
				1,
				{ meter },
			);
			const rows = Array.isArray(raw) ? (raw as TJson[]) : raw && typeof raw === "object" ? [raw as TJson] : [];
			const placeSuffix = dataId.split(":")[1];
			const same = rows.find((row) => typeof row?.feature_id === "string" && row.feature_id.toLowerCase().split(":")[1] === placeSuffix);
			const items = same
				? [
						...(Array.isArray(same.items) ? (same.items as TJson[]) : []),
						...(Array.isArray(same.items_without_answers) ? (same.items_without_answers as TJson[]) : []),
					]
				: [];
			// Lugar sem perguntas também é resposta: lista vazia, guardada.
			return { dados: { perguntas: customerQuestions(items.map((item) => item?.question_text)) }, custoUsd: meter.usd };
		});
		return dados?.perguntas ?? [];
	}
	return { mapsSearch, mapsPlace, rememberPlace, mapsMenu, mapsOwnerPhotos, googleQuestions };
}
