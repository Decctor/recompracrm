import { OrganizationAcquisitionSchema, type TOrganizationAcquisition } from "@/schemas/acquisition";
import type { TAcquisitionChannelEnum } from "@/schemas/enums";

/**
 * Primeiro toque: de onde veio a primeira visita de quem depois cria uma organização.
 *
 * O navegador grava o toque num cookie first-party nas páginas públicas
 * (`components/Marketing/AcquisitionCapture.tsx`); a criação da organização lê o cookie
 * e grava em `organizations.aquisicao`; o sync do Control manda o canal como campo
 * personalizado. Puro, testado por `npm run test:acquisition`.
 */

export const ACQUISITION_COOKIE_NAME = "recompra_aquisicao";
export const ACQUISITION_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 180;

const PAID_MEDIUMS = new Set([
	"cpc",
	"ppc",
	"paid",
	"paidsearch",
	"paid_search",
	"paidsocial",
	"paid_social",
	"ads",
	"ad",
	"cpm",
	"display",
	"banner",
]);
const GOOGLE_SOURCES = new Set(["google", "googleads", "google_ads", "adwords", "youtube"]);
const META_SOURCES = new Set(["facebook", "fb", "instagram", "ig", "meta", "facebook_ads", "instagram_ads", "an", "msg", "whatsapp"]);

// Ordem importa: gemini.google.com é IA antes de google.* ser busca.
const AI_HOSTS = [
	"chatgpt.com",
	"chat.openai.com",
	"openai.com",
	"perplexity.ai",
	"claude.ai",
	"gemini.google.com",
	"copilot.microsoft.com",
	"you.com",
	"meta.ai",
	"deepseek.com",
	"grok.com",
];
const SEARCH_HOSTS = ["google.", "bing.com", "duckduckgo.com", "search.yahoo.com", "yahoo.com", "yandex.", "ecosia.org", "search.brave.com"];
const SOCIAL_HOSTS = [
	"facebook.com",
	"fb.com",
	"instagram.com",
	"t.co",
	"x.com",
	"twitter.com",
	"linkedin.com",
	"lnkd.in",
	"youtube.com",
	"youtu.be",
	"tiktok.com",
	"whatsapp.com",
	"wa.me",
	"pinterest.com",
	"threads.net",
	"threads.com",
	"reddit.com",
];
// Hosts que aparecem como referenciador na volta de um login ou pagamento, não como origem da visita.
const IGNORED_REFERRER_HOSTS = ["accounts.google.com", "checkout.stripe.com", "billing.stripe.com", "pay.stripe.com", "js.stripe.com"];
// O próprio site, em produção e nos domínios irmãos.
const OWN_HOST_SUFFIXES = ["recompracrm.com.br", "recompracrm.com"];

function hostMatches(host: string, candidates: readonly string[]) {
	return candidates.some((candidate) =>
		candidate.endsWith(".") ? host.startsWith(candidate) || host.includes(`.${candidate}`) : host === candidate || host.endsWith(`.${candidate}`),
	);
}

function normalizeHost(value: string | null | undefined) {
	if (!value) return null;
	const raw = value.trim().toLowerCase();
	if (!raw) return null;
	try {
		const host = new URL(raw.includes("://") ? raw : `https://${raw}`).hostname;
		return host.replace(/^www\./, "") || null;
	} catch {
		return null;
	}
}

function clean(value: string | null | undefined) {
	const trimmed = value?.trim();
	return trimmed ? trimmed.slice(0, 200) : null;
}

function classifyHost(host: string): TAcquisitionChannelEnum | null {
	if (hostMatches(host, AI_HOSTS)) return "IA";
	if (hostMatches(host, SEARCH_HOSTS)) return "BUSCA_ORGANICA";
	if (hostMatches(host, SOCIAL_HOSTS)) return "SOCIAL";
	return null;
}

export function isOwnHost(host: string, siteHost?: string | null) {
	const normalized = host.replace(/^www\./, "");
	const site = siteHost ? siteHost.toLowerCase().replace(/^www\./, "") : null;
	if (site && normalized === site) return true;
	return hostMatches(normalized, OWN_HOST_SUFFIXES);
}

export type TResolveAcquisitionChannelInput = {
	origem: string | null;
	midia: string | null;
	gclid: string | null;
	fbclid: string | null;
	parceiro: string | null;
	referenciador: string | null;
	hasUtm: boolean;
};

/**
 * Canal do toque. Clique pago vence tudo; depois o parceiro; depois a origem declarada
 * (utm_source, que o ChatGPT e outros preenchem com o próprio domínio) ou, sem ela, o
 * referenciador. `fbclid` sozinho é social: o Meta o acrescenta a todo link que sai do
 * Facebook e do Instagram, pago ou não.
 */
export function resolveAcquisitionChannel(input: TResolveAcquisitionChannelInput): TAcquisitionChannelEnum {
	const source = input.origem?.toLowerCase() ?? null;
	const medium = input.midia?.toLowerCase() ?? null;
	const paidMedium = medium !== null && PAID_MEDIUMS.has(medium);

	if (input.gclid) return "PAGO_GOOGLE";
	if (paidMedium) {
		if (source && GOOGLE_SOURCES.has(source)) return "PAGO_GOOGLE";
		if (input.fbclid || (source && META_SOURCES.has(source))) return "PAGO_META";
		return "PAGO_OUTRO";
	}
	if (input.parceiro) return "PARCEIRO";

	// "google", "instagram", "chatgpt" valem como o domínio .com de mesmo nome.
	const sourceHost = source ? normalizeHost(source.includes(".") ? source : `${source}.com`) : null;
	const fromSource = sourceHost ? classifyHost(sourceHost) : null;
	if (fromSource) return fromSource;
	if (source && META_SOURCES.has(source)) return "SOCIAL";
	if (input.fbclid) return "SOCIAL";
	if (input.hasUtm) return "CAMPANHA";

	if (input.referenciador) return classifyHost(input.referenciador) ?? "REFERENCIA";
	return "DIRETO";
}

export type TCaptureAcquisitionTouchInput = {
	url: string;
	referrer: string | null;
	now: Date;
};

/** Lê o toque de uma visita: a URL da página (com a query) e `document.referrer`. */
export function captureAcquisitionTouch({ url, referrer, now }: TCaptureAcquisitionTouchInput): TOrganizationAcquisition | null {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	const params = parsed.searchParams;
	const utm = {
		origem: clean(params.get("utm_source")),
		midia: clean(params.get("utm_medium")),
		campanha: clean(params.get("utm_campaign")),
		conteudo: clean(params.get("utm_content")),
		termo: clean(params.get("utm_term")),
	};
	const gclid = clean(params.get("gclid") ?? params.get("gbraid") ?? params.get("wbraid"));
	const fbclid = clean(params.get("fbclid"));
	const parceiro = clean(params.get("ref"))?.toUpperCase() ?? null;

	const referrerHost = normalizeHost(referrer);
	const referenciador =
		referrerHost && !isOwnHost(referrerHost, parsed.hostname) && !hostMatches(referrerHost, IGNORED_REFERRER_HOSTS) ? referrerHost : null;

	const canal = resolveAcquisitionChannel({
		origem: utm.origem,
		midia: utm.midia,
		gclid,
		fbclid,
		parceiro,
		referenciador,
		hasUtm: Object.values(utm).some(Boolean),
	});

	return {
		canal,
		...utm,
		gclid,
		fbclid,
		parceiro,
		referenciador,
		paginaEntrada: clean(parsed.pathname),
		primeiroAcessoEm: now.toISOString(),
	};
}

/**
 * Qual toque fica guardado. O primeiro vence; a única troca é de um toque direto (ou
 * ilegível) por um com origem, porque "direto" costuma ser só a volta de quem já veio
 * de algum lugar com o cookie apagado por outro motivo, ou um link sem parâmetros.
 * Devolve null quando o cookie não muda.
 */
export function resolveStoredAcquisitionTouch({
	stored,
	current,
}: {
	stored: TOrganizationAcquisition | null;
	current: TOrganizationAcquisition | null;
}): TOrganizationAcquisition | null {
	if (!current) return null;
	if (!stored) return current;
	if (stored.canal === "DIRETO" && current.canal !== "DIRETO") return current;
	return null;
}

export function serializeAcquisitionTouch(touch: TOrganizationAcquisition) {
	return encodeURIComponent(JSON.stringify(touch));
}

/** Lê o valor do cookie. Qualquer coisa ilegível ou fora do formato vira null, nunca erro. */
export function parseAcquisitionTouch(value: string | null | undefined): TOrganizationAcquisition | null {
	if (!value) return null;
	try {
		let raw = value;
		// O cookie pode chegar codificado (document.cookie) ou já decodificado (alguns parsers).
		if (raw.startsWith("%7B")) raw = decodeURIComponent(raw);
		const result = OrganizationAcquisitionSchema.safeParse(JSON.parse(raw));
		return result.success ? result.data : null;
	} catch {
		return null;
	}
}
