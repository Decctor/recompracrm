import { normalizeText } from "./text";
import { isPublicResearchUrl } from "@/schemas/organization-research";
import type { TWeekdayEnum } from "@/schemas/enums";

/*
 * Google Maps (Litescrape, SerpApi ou AnyAPI via Monid) e links públicos, interpretados sem modelo. É a parte
 * determinística da pesquisa: o que vem daqui é o que o próprio negócio publicou no Google, com a
 * URL do lugar como fonte. Nenhum nome de avaliador, foto de avaliação ou texto de avaliação passa.
 */

type TJson = Record<string, unknown>;

export type TOpeningInterval = { abre: string; fecha: string };
export type TOpeningDay = { dia: TWeekdayEnum; fechado: boolean; vinteQuatroHoras: boolean; intervalos: TOpeningInterval[] };

export type TPlace = {
	placeId: string;
	nome: string;
	categorias: string[];
	endereco: string | null;
	telefone: string | null;
	site: string | null;
	descricao: string | null;
	nota: number | null;
	avaliacoes: number | null;
	horarios: TOpeningDay[] | null;
	latitude: number | null;
	longitude: number | null;
	fotoUrl: string | null;
	/** Fechado permanente ou temporariamente segundo o Google. */
	fechado: boolean;
	mapsUrl: string;
	/** Identificador interno do Google ("0x…:0x…"): confere que outra fonte fala do mesmo lugar. */
	dataId?: string | null;
};

const WEEKDAYS: Record<string, TWeekdayEnum> = {
	monday: "SEGUNDA",
	tuesday: "TERCA",
	wednesday: "QUARTA",
	thursday: "QUINTA",
	friday: "SEXTA",
	saturday: "SABADO",
	sunday: "DOMINGO",
	segunda: "SEGUNDA",
	"segunda-feira": "SEGUNDA",
	terca: "TERCA",
	"terca-feira": "TERCA",
	quarta: "QUARTA",
	"quarta-feira": "QUARTA",
	quinta: "QUINTA",
	"quinta-feira": "QUINTA",
	sexta: "SEXTA",
	"sexta-feira": "SEXTA",
	sabado: "SABADO",
	domingo: "DOMINGO",
};
export const WEEKDAY_ORDER: TWeekdayEnum[] = ["SEGUNDA", "TERCA", "QUARTA", "QUINTA", "SEXTA", "SABADO", "DOMINGO"];
const WEEKDAY_LABELS: Record<TWeekdayEnum, string> = {
	SEGUNDA: "Segunda",
	TERCA: "Terça",
	QUARTA: "Quarta",
	QUINTA: "Quinta",
	SEXTA: "Sexta",
	SABADO: "Sábado",
	DOMINGO: "Domingo",
};

export { normalizeText } from "./text";

const str = (value: unknown, max = 2000) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** "9 AM", "6:30 PM", "18:30", "18h30", "2" (sem período: herda do fim do intervalo). */
function parseClock(value: string, fallbackMeridiem: "AM" | "PM" | null): { minutes: number; meridiem: "AM" | "PM" | null } | null {
	const match = value
		.trim()
		.toUpperCase()
		.match(/^(\d{1,2})(?:[:H](\d{2}))?\s*(AM|PM)?$/);
	if (!match) return null;
	let hours = Number(match[1]);
	const minutes = match[2] ? Number(match[2]) : 0;
	const meridiem = (match[3] as "AM" | "PM" | undefined) ?? fallbackMeridiem;
	if (minutes > 59 || hours > 24) return null;
	if (meridiem) {
		if (hours < 1 || hours > 12) return null;
		if (meridiem === "AM" && hours === 12) hours = 0;
		if (meridiem === "PM" && hours !== 12) hours += 12;
	}
	return { minutes: hours * 60 + minutes, meridiem: (match[3] as "AM" | "PM" | undefined) ?? null };
}
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Um dia do Google: "9 AM–6:30 PM", "8 AM–12 PM, 2–6 PM", "Closed", "Open 24 hours", "Fechado". */
export function parseOpeningDay(dia: TWeekdayEnum, raw: string): TOpeningDay | null {
	const text = raw.replace(/[  ]/g, " ").trim();
	const plain = normalizeText(text);
	if (/^(closed|fechado)$/.test(plain)) return { dia, fechado: true, vinteQuatroHoras: false, intervalos: [] };
	if (/24 (hours|horas)/.test(plain)) return { dia, fechado: false, vinteQuatroHoras: true, intervalos: [] };
	const intervalos: TOpeningInterval[] = [];
	for (const part of text.split(/\s*[,;]\s*/)) {
		const [startRaw, endRaw, ...rest] = part.split(/\s*[–—-]\s*|\s+(?:to|às|as|a)\s+/i);
		if (!startRaw || !endRaw || rest.length) return null;
		const end = parseClock(endRaw, null);
		if (!end) return null;
		// "6–11 PM": o início sem período herda o do fim, a não ser que fique depois do fim ("11–2 PM" → 11h).
		let start = parseClock(startRaw, end.meridiem);
		if (start && !/AM|PM/i.test(startRaw) && end.meridiem === "PM" && start.minutes > end.minutes) start = parseClock(startRaw, "AM");
		if (!start) return null;
		intervalos.push({ abre: hhmm(start.minutes), fecha: hhmm(end.minutes) });
	}
	return intervalos.length ? { dia, fechado: false, vinteQuatroHoras: false, intervalos } : null;
}

/**
 * `operating_hours` ({ monday: "…" }) da busca, `hours` ([{ monday: "…" }]) do lugar (em português o
 * SerpApi escreve "terça_feira") ou a lista da AnyAPI ([{ day: "terça-feira", hours: "…" }]).
 */
export function parseOpeningHours(raw: unknown): TOpeningDay[] | null {
	const entries: [string, unknown][] = Array.isArray(raw)
		? raw.flatMap((item) => {
				if (!item || typeof item !== "object") return [];
				const row = item as TJson;
				return typeof row.day === "string" && "hours" in row ? [[row.day, row.hours] as [string, unknown]] : Object.entries(row);
			})
		: raw && typeof raw === "object"
			? Object.entries(raw as TJson)
			: [];
	const days = new Map<TWeekdayEnum, TOpeningDay>();
	for (const [key, value] of entries) {
		const dia = WEEKDAYS[normalizeText(key).trim().replace(/_/g, "-")];
		if (!dia || typeof value !== "string") continue;
		const parsed = parseOpeningDay(dia, value);
		if (!parsed) return null; // Formato desconhecido: melhor nenhum horário que um horário errado.
		days.set(dia, parsed);
	}
	if (days.size === 0) return null;
	return WEEKDAY_ORDER.filter((dia) => days.has(dia)).map((dia) => days.get(dia)!);
}

/** "09:00" → "9h", "18:30" → "18h30". */
const clockLabel = (value: string) =>
	value
		.replace(/^0(?=\d)/, "")
		.replace(/:00$/, "h")
		.replace(":", "h");
const describeDay = (day: TOpeningDay) =>
	day.fechado
		? "fechado"
		: day.vinteQuatroHoras
			? "24 horas"
			: day.intervalos.map((i) => `${clockLabel(i.abre)} às ${clockLabel(i.fecha)}`).join(" e ");

/** "Segunda a sexta: 9h às 18h30. Sábado: 9h às 13h. Domingo: fechado." */
export function formatOpeningHours(days: TOpeningDay[]) {
	const groups: { from: TWeekdayEnum; to: TWeekdayEnum; text: string }[] = [];
	for (const day of days) {
		const text = describeDay(day);
		const last = groups.at(-1);
		const consecutive = last && WEEKDAY_ORDER.indexOf(day.dia) === WEEKDAY_ORDER.indexOf(last.to) + 1;
		if (last && consecutive && last.text === text) last.to = day.dia;
		else groups.push({ from: day.dia, to: day.dia, text });
	}
	return groups
		.map((group) => {
			const label =
				group.from === group.to
					? WEEKDAY_LABELS[group.from]
					: `${WEEKDAY_LABELS[group.from]} ${WEEKDAY_ORDER.indexOf(group.to) - WEEKDAY_ORDER.indexOf(group.from) === 1 ? "e" : "a"} ${WEEKDAY_LABELS[group.to].toLowerCase()}`;
			return `${label}: ${group.text}.`;
		})
		.join(" ");
}

export const placeMapsUrl = (placeId: string) => `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`;

function parsePlace(row: TJson): TPlace | null {
	const placeId = str(row.place_id, 300);
	const nome = str(row.title, 300);
	if (!placeId || !nome || !/^[\w-]+$/.test(placeId)) return null;
	const categories = Array.isArray(row.types) ? row.types : typeof row.type === "string" ? [row.type] : Array.isArray(row.type) ? row.type : [];
	const gps = row.gps_coordinates as TJson | undefined;
	const site = str(row.website, 2048);
	const photo = str(row.thumbnail, 2048);
	return {
		placeId,
		nome,
		categorias: categories.filter((v): v is string => typeof v === "string").slice(0, 10),
		endereco: str(row.address, 400),
		telefone: str(row.phone, 40),
		site: site && /^https?:\/\//i.test(site) ? site : null,
		descricao: str(row.description, 2000),
		nota: num(row.rating),
		avaliacoes: num(row.reviews),
		horarios: parseOpeningHours(row.operating_hours ?? row.hours),
		latitude: num(gps?.latitude),
		longitude: num(gps?.longitude),
		fotoUrl: photo && isPublicResearchUrl(photo) ? photo : null,
		fechado: row.permanently_closed === true || row.temporarily_closed === true || row.business_status === "CLOSED_PERMANENTLY",
		mapsUrl: placeMapsUrl(placeId),
		dataId: typeof row.data_id === "string" && /^0x[\da-f]{1,16}:0x[\da-f]{1,16}$/i.test(row.data_id) ? row.data_id.toLowerCase() : null,
	};
}

/** Busca: `local_results` (vários) ou `place_results` (o Google já resolveu um único lugar). */
export function parseMapsSearch(raw: unknown): TPlace[] {
	const data = raw as TJson | undefined;
	if (!data || typeof data !== "object") return [];
	const rows = Array.isArray(data.local_results)
		? (data.local_results as TJson[])
		: data.place_results && typeof data.place_results === "object"
			? [data.place_results as TJson]
			: [];
	return rows.flatMap((row) => (row && typeof row === "object" ? (parsePlace(row) ?? []) : [])).slice(0, 20);
}
/**
 * Busca da AnyAPI (`/maps.search`): `{ found, data: { items } }`, outro formato, o mesmo Google Maps.
 * Não traz descrição nem o `data_id`; o `placeId` é o mesmo do Google e serve para os detalhes.
 */
export function parseAnyApiMapsSearch(raw: unknown): TPlace[] {
	const object = raw as TJson | undefined;
	if (!object || typeof object !== "object" || object.found === false) return [];
	const items = (object.data as TJson | undefined)?.items;
	if (!Array.isArray(items)) return [];
	return items
		.flatMap((item) => {
			if (!item || typeof item !== "object") return [];
			const row = item as TJson;
			return (
				parsePlace({
					place_id: row.placeId,
					title: row.name,
					types: Array.isArray(row.categories) && row.categories.length ? row.categories : typeof row.category === "string" ? [row.category] : [],
					address: row.address,
					phone: row.phone,
					website: row.website,
					rating: row.rating,
					reviews: row.reviewCount,
					hours: row.hours,
					gps_coordinates: { latitude: row.latitude, longitude: row.longitude },
					thumbnail: row.image,
					permanently_closed: row.permanentlyClosed === true,
				}) ?? []
			);
		})
		.slice(0, 20);
}
export function parseMapsPlace(raw: unknown): TPlace | null {
	const data = raw as TJson | undefined;
	const row = data?.place_results;
	return row && typeof row === "object" ? parsePlace(row as TJson) : null;
}

// ---------------------------------------------------------------------------
// Links publicados (site do Google, bio do Instagram, links do site)
// ---------------------------------------------------------------------------

export type TPublicLink =
	| { tipo: "INSTAGRAM"; usuario: string; url: string }
	| { tipo: "WHATSAPP"; numero: string; url: string }
	| { tipo: "AGREGADOR"; url: string }
	| { tipo: "CARDAPIO"; url: string }
	| { tipo: "REDE_SOCIAL"; url: string }
	| { tipo: "SITE"; url: string };

const INSTAGRAM_RESERVED = new Set([
	"p",
	"reel",
	"reels",
	"tv",
	"stories",
	"explore",
	"invites",
	"accounts",
	"direct",
	"about",
	"developer",
	"legal",
]);
const LINK_HUBS = /(?:^|\.)(?:linktr\.ee|beacons\.ai|bio\.link|linkin\.bio|linkbio\.co|lnk\.bio|taplink\.cc|campsite\.bio|msha\.ke|carrd\.co)$/i;
const MENUS =
	/(?:^|\.)(?:izfood\.com\.br|iztec\.food|goomer\.app|anota\.ai|cardapioweb\.com|ifood\.com\.br|aiqfome\.com|deliverydireto\.com\.br|menudino\.com|saipos\.com|cardapio\.ai|livemenu\.app)$/i;
const SOCIAL =
	/(?:^|\.)(?:facebook\.com|fb\.com|youtube\.com|youtu\.be|tiktok\.com|twitter\.com|x\.com|threads\.net|pinterest\.com|kwai\.com|maps\.app\.goo\.gl|google\.com|g\.page)$/i;

/** Número brasileiro em E.164 sem "+", só quando é inequívoco (DDI 55 + DDD + 8/9 dígitos). */
export function brazilianPhone(value: string): string | null {
	let digits = value.replace(/\D/g, "");
	if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
	// DDD (2 dígitos, sem zero inicial) + 8 dígitos (fixo) ou 9 (celular).
	return /^55[1-9]\d\d{8,9}$/.test(digits) ? digits : null;
}
/** Celular brasileiro (9 + 8 dígitos depois do DDD): candidato a WhatsApp, nunca garantia. */
export const isBrazilianMobile = (e164: string) => /^55[1-9]\d9\d{8}$/.test(e164);

export function classifyPublicLink(value: string): TPublicLink | null {
	let url: URL;
	try {
		url = new URL(value.trim().replace(/^http:\/\//i, "https://"));
	} catch {
		return null;
	}
	const href = url.toString();
	if (!isPublicResearchUrl(href)) return null;
	const host = url.hostname.toLowerCase().replace(/^www\./, "");
	if (host === "instagram.com" || host === "m.instagram.com") {
		const first = url.pathname.split("/").filter(Boolean)[0]?.toLowerCase();
		if (!first || INSTAGRAM_RESERVED.has(first) || !/^[a-z\d._]{1,30}$/.test(first)) return null;
		return { tipo: "INSTAGRAM", usuario: first, url: `https://www.instagram.com/${first}/` };
	}
	if (host === "wa.me" || host === "api.whatsapp.com" || host === "whatsapp.com") {
		const candidate = host === "wa.me" ? url.pathname.split("/").filter(Boolean)[0] : url.searchParams.get("phone");
		const numero = candidate ? brazilianPhone(candidate) : null;
		return numero ? { tipo: "WHATSAPP", numero, url: `https://wa.me/${numero}` } : null;
	}
	if (host.endsWith("whatsapp.com")) return null; // Grupos e catálogos sem número.
	if (LINK_HUBS.test(host)) return { tipo: "AGREGADOR", url: href };
	if (MENUS.test(host)) return { tipo: "CARDAPIO", url: href };
	if (SOCIAL.test(host)) return { tipo: "REDE_SOCIAL", url: href };
	return { tipo: "SITE", url: href };
}

/** Links classificados, sem repetição de destino. */
export function classifyPublicLinks(values: (string | null | undefined)[]): TPublicLink[] {
	const seen = new Set<string>();
	return values.flatMap((value) => {
		const link = value ? classifyPublicLink(value) : null;
		if (!link) return [];
		const key = link.tipo === "INSTAGRAM" ? `ig:${link.usuario}` : link.tipo === "WHATSAPP" ? `wa:${link.numero}` : link.url;
		if (seen.has(key)) return [];
		seen.add(key);
		return [link];
	});
}

// ---------------------------------------------------------------------------
// Identidade e segmento
// ---------------------------------------------------------------------------

const NAME_NOISE = new Set(["a", "o", "e", "de", "da", "do", "das", "dos", "em", "the", "and", "&", "ltda", "me", "eireli", "sa", "s/a"]);
const tokens = (value: string) =>
	normalizeText(value)
		.replace(/[^a-z\d+]+/g, " ")
		.split(" ")
		.filter((token) => token && !NAME_NOISE.has(token));
const stem = (token: string) => (token.length > 3 ? token.replace(/s$/, "") : token);

/** Palavras de ramo (já sem o plural): aparecem em nomes de lojas sem relação entre si. */
const GENERIC_NAME_WORDS = new Set(
	[
		"alimento",
		"loja",
		"comercio",
		"store",
		"shop",
		"distribuidora",
		"atacado",
		"atacadista",
		"varejo",
		"industria",
		"servico",
		"supermercado",
		"mercado",
		"mercearia",
		"padaria",
		"confeitaria",
		"panificadora",
		"farmacia",
		"drogaria",
		"pizzaria",
		"restaurante",
		"lanchonete",
		"bar",
		"cafe",
		"acougue",
		"casa",
		"moda",
		"boutique",
		"calcado",
		"otica",
		"pet",
		"material",
		"construcao",
		"auto",
		"peca",
		"center",
		"centro",
		"express",
		"delivery",
		"congelado",
		"burger",
	].map(stem),
);

/**
 * Quanto do nome informado aparece no título do Google (0–1). Títulos costumam carregar
 * palavras-chave ("Naruanna Store | Loja de Roupa Feminina em Ituiutaba"), por isso a medida é
 * sobre o nome informado, não sobre o título.
 */
export function nameMatchScore(nome: string, title: string) {
	const wanted = tokens(nome);
	if (!wanted.length) return 0;
	// Palavra inteira, tolerando plural ("loja"/"lojas"); trechos dentro de palavras não contam
	// ("pizza" não casa com "pizzaria").
	const found = new Set(tokens(title).map(stem));
	const matched = wanted.filter((token) => found.has(stem(token)));
	// Nome todo grudado ("lojaseduardo") também conta.
	if (tokens(title).join("").includes(wanted.join("")) && wanted.join("").length >= 6) return 1;
	// Só palavras de ramo em comum ("Farteza Alimentos" × "IP Alimentos e Espetinhos") não é o mesmo
	// lugar, a menos que o nome inteiro seja de ramo ("Casa & Construção").
	const distinctive = wanted.some((token) => !GENERIC_NAME_WORDS.has(stem(token)));
	if (distinctive && !matched.some((token) => !GENERIC_NAME_WORDS.has(stem(token)))) return 0;
	return matched.length / wanted.length;
}

/**
 * Nome de exibição a partir do título do Google, que muitas vezes é SEO ("Um + 1 Homem | Loja
 * Masculina Ituiutaba | Ternos", "Lojas Eduardo - Ituiutaba"): o trecho mais parecido com o nome
 * informado, sem a cidade no fim.
 */
export function displayName(title: string, nome: string, cidade: string) {
	const parts = title
		.split(/\s+[|·•]\s+|\s+[–—-]\s+/)
		.map((part) => part.trim())
		.filter(Boolean);
	const best = parts.reduce((winner, part) => (nameMatchScore(nome, part) > nameMatchScore(nome, winner) ? part : winner), parts[0] ?? title);
	const city = cidade.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const cleaned = best.replace(new RegExp(`\\s*(?:[-–—,]\\s*)?(?:(?:em|de|da|do)\\s+)?${city}(?:\\s*[-–—/]\\s*[A-Z]{2})?\\s*$`, "i"), "").trim();
	return cleaned.length >= 2 ? cleaned : best;
}

/** "@naruanna.store | Atendimento | Beacons" — agregadores costumam abrir o título com o @. */
export function instagramHandleFromTitle(title: string) {
	const match = title.match(/(?:^|\s)@([a-z\d._]{1,30})(?=$|[\s|,·])/i);
	return match ? match[1].toLowerCase().replace(/\.$/, "") : null;
}

/**
 * O endereço do Google cita a cidade. Com a UF, ela também precisa bater quando o endereço a traz
 * ("Ituiutaba - MG"): há cidades de mesmo nome em estados diferentes.
 */
export function placeInCity(place: TPlace, cidade: string, estado?: string | null) {
	const city = normalizeText(cidade).trim();
	if (!place.endereco || !city) return false;
	const address = normalizeText(place.endereco);
	if (!address.includes(city)) return false;
	const uf = estado?.trim().toLowerCase();
	const placeUf = address.match(/\s-\s([a-z]{2})(?:,|\s*$)/)?.[1];
	return !uf || !placeUf || placeUf === uf;
}

/** Mesmo número, comparado em E.164 (o Google escreve "(34) 3268-2829"; a pessoa, como quiser). */
export function samePhone(a: string | null | undefined, b: string | null | undefined) {
	const left = a ? brazilianPhone(a) : null;
	return !!left && left === (b ? brazilianPhone(b) : null);
}

export type TPlaceSelection = { lugar: TPlace | null; candidatos: TPlace[]; motivo: "UNICO" | "AMBIGUO" | "NENHUM" };
export type TPlaceHints = { estado?: string | null; telefone?: string | null };

/**
 * Escolhe o lugar sem perguntar só quando há exatamente um candidato forte: o mesmo telefone que a
 * pessoa informou, ou o nome inteiro, sempre na cidade. Duas filiais da mesma marca na mesma cidade
 * (sem telefone que desempate) são ambíguas: quem decide é a pessoa.
 */
export function selectPlace(candidates: TPlace[], nome: string, cidade: string, hints: TPlaceHints = {}): TPlaceSelection {
	const local = candidates.filter((place) => !place.fechado && placeInCity(place, cidade, hints.estado));
	const byPhone = hints.telefone ? local.filter((place) => samePhone(place.telefone, hints.telefone)) : [];
	if (byPhone.length === 1) {
		const others = local.filter((place) => place !== byPhone[0]);
		return { lugar: byPhone[0], candidatos: [byPhone[0], ...others].slice(0, 5), motivo: "UNICO" };
	}
	const ranked = local
		.map((place) => ({ place, score: nameMatchScore(nome, place.nome) }))
		.filter((entry) => entry.score >= 0.5)
		.sort((a, b) => b.score - a.score);
	const candidatos = ranked.map((entry) => entry.place).slice(0, 5);
	const strong = ranked.filter((entry) => entry.score === 1);
	if (strong.length === 1) return { lugar: strong[0].place, candidatos, motivo: "UNICO" };
	return { lugar: null, candidatos, motivo: candidatos.length ? "AMBIGUO" : "NENHUM" };
}
