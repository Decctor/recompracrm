import { cachedLookup } from "@/lib/lookups";
import { MonidError, type TJson } from "@/lib/monid/client";
import { isPublicResearchUrl } from "@/schemas/organization-research";
import type { TResearchPage } from "./types";
import { normalizeText } from "../research-places";
import { IMAGES_PER_PAGE, type TResearchContext } from "./context";

/**
 * Destaques que costumam trazer o que o atendimento precisa. Os títulos são da empresa ("Cardápio",
 * "Entrega", "Formas de pag."), comparados sem acento e sem maiúsculas.
 */
const USEFUL_HIGHLIGHT =
	/cardapio|menu|preco|valor|tabela|catalogo|produto|servico|procedimento|tratamento|entrega|delivery|frete|retirada|pagamento|pagto|pag\b|pix|cartao|parcel|horario|funcionamento|endereco|localiza|como chegar|onde estamos|info|duvida|faq|pergunta|como comprar|como pedir|pedido|encomenda|agend|promo|oferta|combo|politica|troca|devoluc|regra|tamanho|medida|sabor/;
export const isUsefulHighlight = (title: string) => USEFUL_HIGHLIGHT.test(normalizeText(title));

/** Instagram: perfil, posts, destaques e a fala dos reels. */
export function createInstagramSource(ctx: TResearchContext) {
	const { executeRaw, lookups, remember, urls, text, anyData } = ctx;
	const username = (value: string) => {
		const name = value.replace(/^@/, "").toLowerCase();
		if (!/^[a-z0-9._]{1,30}$/.test(name)) throw new MonidError("RESPONSE");
		return name;
	};
	const rows = (raw: unknown): TJson[] => {
		if (Array.isArray(raw)) return raw.filter((v): v is TJson => !!v && typeof v === "object");
		const object = raw as TJson | undefined;
		const items = object?.items ?? object?.results;
		if (Array.isArray(items)) return rows(items);
		throw new MonidError("RESPONSE");
	};
	function postPage(post: TJson, owner: string): TResearchPage | null {
		const author = typeof post.ownerUsername === "string" ? post.ownerUsername.toLowerCase() : owner;
		if (author !== owner) return null;
		const shortcode = typeof post.shortCode === "string" && /^[a-z\d_-]+$/i.test(post.shortCode) ? post.shortCode : null;
		const url = typeof post.url === "string" ? post.url : shortcode ? `https://www.instagram.com/p/${shortcode}/` : null;
		if (!url || !isPublicResearchUrl(url) || !["instagram.com", "www.instagram.com"].includes(new URL(url).hostname)) return null;
		const children = Array.isArray(post.childPosts) ? (post.childPosts as TJson[]) : [];
		const media = urls([post.displayUrl, ...(Array.isArray(post.images) ? post.images : []), ...children.map((p) => p.displayUrl)]);
		const published = typeof post.timestamp === "string" && !Number.isNaN(Date.parse(post.timestamp)) ? post.timestamp : null;
		return remember({
			url,
			titulo: `Instagram @${owner}${published ? ` — ${published}` : ""}`,
			texto: typeof post.caption === "string" ? post.caption.slice(0, 2000) : "",
			imagemUrl: media[0] ?? null,
			imagens: media,
			links: [],
			publicadoEm: published,
			tipoFonte: "INSTAGRAM_POST",
			video: post.type === "Video" || post.productType === "clips" || typeof post.videoUrl === "string",
		});
	}
	async function instagramProfile(value: string) {
		const owner = username(value);
		const raw = await executeRaw("apify", "/apify/instagram-profile-scraper", { body: { usernames: [owner], includeAboutSection: false } }, 1);
		const profile = rows(raw).find((row) => typeof row.username === "string" && row.username.toLowerCase() === owner);
		// The actor answers missing/renamed profiles with a row like { username, error: "not_found" }.
		if (!profile || profile.isPrivate === true || profile.error !== undefined) throw new MonidError("RESPONSE");
		const links = urls([
			profile.externalUrl,
			...(Array.isArray(profile.externalUrls) ? (profile.externalUrls as TJson[]).map((v) => (typeof v === "string" ? v : v.url)) : []),
		]);
		const photo = urls([profile.profilePicUrlHD, profile.profilePicUrl])[0] ?? null;
		const page = remember({
			url: `https://www.instagram.com/${owner}/`,
			titulo: String(profile.fullName ?? owner).slice(0, 200),
			texto: JSON.stringify({
				nome: profile.fullName,
				biografia: profile.biography,
				categoria: profile.businessCategoryName,
				endereco: profile.businessAddress,
				links,
			}).slice(0, 6000),
			imagemUrl: photo,
			imagens: photo ? [photo] : [],
			links,
			tipoFonte: "INSTAGRAM_PERFIL",
		});
		const recent = Array.isArray(profile.latestPosts)
			? (profile.latestPosts as TJson[])
					.slice(0, 12)
					.map((post) => postPage(post, owner))
					.filter((p): p is TResearchPage => p !== null)
			: [];
		return [page, ...recent];
	}
	async function instagramPosts(value: string) {
		const owner = username(value);
		const raw = await executeRaw(
			"apify",
			"/apify/instagram-post-scraper",
			{ body: { username: [owner], resultsLimit: 20, skipPinnedPosts: false, dataDetailLevel: "basicData", includeMusicData: false } },
			20,
		);
		return rows(raw)
			.slice(0, 20)
			.map((post) => postPage(post, owner))
			.filter((p): p is TResearchPage => p !== null);
	}
	/**
	 * Destaques do Instagram com título útil (cardápio, entrega, pagamento…), até dois, com até oito
	 * imagens cada. O texto fica vazio: quem lê as imagens é `readResearchImages`.
	 */
	async function instagramHighlights(value: string, { max = 2 }: { max?: number } = {}) {
		const owner = username(value);
		const list = anyData(await executeRaw("anyapi", "/instagram.user_highlights", { body: { handle: owner, route: "kiwi" } }, 1));
		const highlights = Array.isArray(list?.highlights) ? (list.highlights as TJson[]) : [];
		const chosen = highlights
			.filter((h) => typeof h?.id === "string" && /^\d{1,30}$/.test(h.id) && typeof h.title === "string" && isUsefulHighlight(h.title))
			.filter((h) => typeof h.ownerHandle !== "string" || h.ownerHandle.toLowerCase() === owner)
			.slice(0, max);
		const details = await Promise.allSettled(
			chosen.map((h) => executeRaw("anyapi", "/instagram.highlight_detail", { body: { id: h.id, route: "chameleon" } }, 1)),
		);
		return details.flatMap((detail, index) => {
			if (detail.status !== "fulfilled") return [];
			const data = anyData(detail.value);
			if (!data || (typeof data.ownerHandle === "string" && data.ownerHandle.toLowerCase() !== owner)) return [];
			// Só os quadros com imagem pública entram, e só eles datam o destaque.
			const frames = (Array.isArray(data.items) ? (data.items as TJson[]) : [])
				.filter((item) => typeof item?.image === "string" && isPublicResearchUrl(item.image))
				.slice(0, IMAGES_PER_PAGE);
			const imagens = urls(frames.map((item) => item.image));
			if (!imagens.length) return [];
			const times = frames.map((item) => item.createdUtc).filter((t): t is number => typeof t === "number" && Number.isFinite(t) && t > 0);
			const title = String(chosen[index].title).slice(0, 80);
			return [
				remember({
					url: `https://www.instagram.com/stories/highlights/${chosen[index].id}/`,
					titulo: `Instagram @${owner} — destaque "${title}"`,
					texto: "",
					imagemUrl: imagens[0],
					imagens,
					links: [],
					publicadoEm: times.length ? new Date(Math.max(...times) * 1000).toISOString() : null,
					tipoFonte: "INSTAGRAM_DESTAQUE",
				}),
			];
		});
	}
	/** Fala de um post em vídeo da empresa (reel), já transcrita pelo provedor. */
	async function instagramTranscript(postUrl: string) {
		const url = new URL(postUrl);
		if (!["instagram.com", "www.instagram.com"].includes(url.hostname) || !/^\/(p|reel|tv)\/[\w-]+\/?$/.test(url.pathname))
			throw new MonidError("RESPONSE");
		const shortcode = url.pathname.split("/").filter(Boolean)[1];
		const { dados } = await cachedLookup(lookups, "INSTAGRAM_TRANSCRICAO", shortcode, async () => {
			const meter = { usd: 0 };
			const data = anyData(await executeRaw("anyapi", "/instagram.media_transcript", { body: { url: postUrl, route: "giraffe" } }, 1, { meter }));
			const parts = (Array.isArray(data?.transcripts) ? (data.transcripts as TJson[]) : []).map((t) => text(t?.text, 4000)).filter(Boolean);
			// Vídeo sem fala também é resposta: fica guardado como "não encontrado".
			return { dados: parts.length ? { texto: parts.join(" ").slice(0, 4000) } : null, custoUsd: meter.usd };
		});
		return dados?.texto ?? null;
	}
	return { instagramProfile, instagramPosts, instagramHighlights, instagramTranscript };
}
