import type { TOrganizationResearchResult } from "@/schemas/organization-research";
import type { TOrganizationResearchFactEnum } from "@/schemas/enums";
import { suggestNicheFromCategories, type TResearchNiche } from "./niche";
import type { TResearchPage } from "./research-monid";
/** Título do bloco "sobre" do agente de atendimento (mesmo título do app de atendimentos). */
export const ABOUT_KNOWLEDGE_TITLE = "Sobre a empresa";
import {
	brazilianPhone,
	classifyPublicLinks,
	displayName,
	formatOpeningHours,
	isBrazilianMobile,
	type TOpeningDay,
	type TPlace,
} from "./research-places";

/** A model cannot invent a citation: only URLs returned by the research tools survive. */
export function groundResearchResult(
	result: TOrganizationResearchResult,
	sources: Set<string>,
	images = new Set<string>(),
	{ identityKnown = false }: { identityKnown?: boolean } = {},
): TOrganizationResearchResult {
	const dados = result.dados.filter((fact) => sources.has(fact.fonteUrl));
	const catalogo = result.catalogo
		.filter((item) => sources.has(item.fonteUrl))
		.map((item) => ({
			...item,
			preco: item.moeda ? item.preco : null,
			imagemUrl: item.imagemUrl && images.has(item.imagemUrl) ? item.imagemUrl : null,
		}));
	// The Google Maps place (chosen by the person or an exact name + city match) already confirms
	// who the business is; the model's own confirmation still needs at least one sourced finding.
	const identidadeConfirmada = identityKnown || (result.identidadeConfirmada && (dados.length > 0 || catalogo.length > 0));
	return { ...result, identidadeConfirmada, dados: identidadeConfirmada ? dados : [], catalogo: identidadeConfirmada ? catalogo : [] };
}

// ---------------------------------------------------------------------------
// Perfil: campos da organização preenchidos sem modelo, cada um com a fonte
// ---------------------------------------------------------------------------

export type TSourced<T> = { valor: T; fonteUrl: string };
export type TResearchProfile = {
	nome: TSourced<string> | null;
	categoria: TSourced<string> | null;
	/** Valor de `OrganizationNicheOptions` pelas categorias do Google e do Instagram; `null` se nenhuma regra decide. */
	nichoSugerido: TResearchNiche | null;
	descricao: TSourced<string> | null;
	endereco: TSourced<string> | null;
	/** Como publicado ("(34) 3262-1699"). */
	telefone: TSourced<string> | null;
	/** E.164 sem "+", só de um link explícito de WhatsApp (wa.me, api.whatsapp.com). */
	whatsapp: TSourced<string> | null;
	/** Telefone publicado é celular: pode ser o WhatsApp, a pessoa confirma. */
	telefoneCelular: boolean;
	site: TSourced<string> | null;
	instagram: TSourced<string> | null;
	/** Foto do perfil do Instagram. URLs do Instagram expiram: copie para o storage antes de salvar. */
	logoUrl: TSourced<string> | null;
	horarios: TSourced<TOpeningDay[]> | null;
	avaliacao: TSourced<{ nota: number; total: number }> | null;
	coordenadas: { latitude: number; longitude: number } | null;
	googlePlaceId: string | null;
	/**
	 * Lojas e cardápios que a própria empresa publicou (Google, bio, site): é por eles que o
	 * onboarding reconhece a plataforma que ela usa (iFood, Nuvemshop…). Ausente em pesquisas antigas.
	 */
	linksPublicados?: string[];
};

type TProfileInput = {
	place: TPlace | null;
	/** Página do perfil do Instagram (primeira página de `instagramProfile`), só de um @ confiável. */
	instagram: TResearchPage | null;
	/** Páginas do site oficial / cardápio / agregador lidas pela etapa SITE. */
	sitePages: TResearchPage[];
	/** Nome e cidade informados: limpam o título de SEO do Google ("Loja X | Moda em Cidade"). */
	nome: string;
	cidade: string;
};

const sourced = <T>(valor: T | null | undefined, fonteUrl: string | null | undefined): TSourced<T> | null =>
	valor !== null && valor !== undefined && valor !== "" && fonteUrl ? { valor, fonteUrl } : null;

function instagramFacts(page: TResearchPage | null) {
	if (!page) return null;
	try {
		const data = JSON.parse(page.texto) as Record<string, unknown>;
		const text = (key: string) => (typeof data[key] === "string" && (data[key] as string).trim() ? (data[key] as string).trim() : null);
		return { nome: text("nome"), biografia: text("biografia"), categoria: text("categoria") };
	} catch {
		return null;
	}
}

export function buildResearchProfile({ place, instagram, sitePages, nome, cidade }: TProfileInput): TResearchProfile {
	const ig = instagramFacts(instagram);
	const placeUrl = place?.mapsUrl ?? null;
	const igUser = instagram ? new URL(instagram.url).pathname.split("/").filter(Boolean)[0] : null;
	// Links em ordem de confiança: o que o negócio pôs no Google, na bio, depois no site.
	const linkPages = [...(place?.site ? [{ url: place.mapsUrl, links: [place.site] }] : []), ...(instagram ? [instagram] : []), ...sitePages];
	let whatsapp: TSourced<string> | null = null;
	let site: TSourced<string> | null = null;
	for (const page of linkPages) {
		const links = classifyPublicLinks(page.links);
		// Dois WhatsApp diferentes na mesma página (uma por filial) não dizem qual é o desta empresa.
		const numbers = new Set(links.flatMap((link) => (link.tipo === "WHATSAPP" ? [link.numero] : [])));
		for (const link of links) {
			if (!whatsapp && link.tipo === "WHATSAPP" && numbers.size === 1) whatsapp = { valor: link.numero, fonteUrl: page.url };
			if (!site && link.tipo === "SITE") site = { valor: link.url, fonteUrl: page.url };
		}
	}
	const published = classifyPublicLinks(linkPages.flatMap((page) => page.links))
		.filter((link) => link.tipo === "CARDAPIO" || link.tipo === "SITE" || link.tipo === "AGREGADOR")
		.map((link) => link.url)
		.slice(0, 12);
	const phone = place?.telefone ? brazilianPhone(place.telefone) : null;
	const categoria = sourced(place?.categorias[0], placeUrl) ?? sourced(ig?.categoria, instagram?.url);
	return {
		nome: sourced(place ? displayName(place.nome, nome, cidade) : null, placeUrl) ?? sourced(ig?.nome, instagram?.url),
		categoria,
		nichoSugerido: suggestNicheFromCategories([...(place?.categorias ?? []), ...(ig?.categoria ? [ig.categoria] : [])]),
		descricao: sourced(place?.descricao, placeUrl) ?? sourced(ig?.biografia, instagram?.url),
		endereco: sourced(place?.endereco, placeUrl),
		telefone: sourced(place?.telefone, placeUrl),
		whatsapp,
		telefoneCelular: !!phone && isBrazilianMobile(phone),
		site,
		instagram: sourced(igUser, instagram?.url),
		logoUrl: sourced(instagram?.imagemUrl, instagram?.url),
		horarios: sourced(place?.horarios, placeUrl),
		avaliacao:
			place && place.nota !== null && place.avaliacoes !== null
				? { valor: { nota: place.nota, total: place.avaliacoes }, fonteUrl: place.mapsUrl }
				: null,
		coordenadas: place && place.latitude !== null && place.longitude !== null ? { latitude: place.latitude, longitude: place.longitude } : null,
		googlePlaceId: place?.placeId ?? null,
		linksPublicados: published,
	};
}

// ---------------------------------------------------------------------------
// Base de conhecimento do agente: blocos prontos para `ai_agent_knowledge`
// ---------------------------------------------------------------------------

export type TResearchKnowledgeBlock = { titulo: string; conteudo: string; fontes: string[] };

const BLOCKS: { titulo: string; tipos: TOrganizationResearchFactEnum[] }[] = [
	{ titulo: ABOUT_KNOWLEDGE_TITLE, tipos: ["SOBRE"] },
	{ titulo: "Horários e endereço", tipos: ["HORARIOS", "ENDERECO"] },
	{ titulo: "Contato e canais", tipos: ["TELEFONE", "EMAIL", "SITE"] },
	{ titulo: "Pagamento e entrega", tipos: ["PAGAMENTO", "ENTREGA"] },
	{ titulo: "Políticas", tipos: ["POLITICAS"] },
];
const BLOCK_MAX = 8000;

const formatWhatsapp = (e164: string) => {
	const local = e164.slice(2);
	return `(${local.slice(0, 2)}) ${local.slice(2, -4)}-${local.slice(-4)}`;
};

/**
 * Blocos do agente, na ordem em que o atendimento precisa deles. Cada linha é um fato publicado;
 * as fontes ficam fora do texto (o agente não precisa delas, quem revisa sim).
 */
export function researchKnowledgeBlocks(result: TOrganizationResearchResult, profile: TResearchProfile | null): TResearchKnowledgeBlock[] {
	if (!result.identidadeConfirmada) return [];
	const lines = new Map<string, { linhas: string[]; fontes: Set<string> }>(BLOCKS.map((b) => [b.titulo, { linhas: [], fontes: new Set() }]));
	const add = (titulo: string, linha: string, fonte: string) => {
		const block = lines.get(titulo)!;
		const normalized = linha.trim();
		if (!normalized || block.linhas.includes(normalized)) return;
		block.linhas.push(normalized);
		block.fontes.add(fonte);
	};
	const [about, hours, contact] = BLOCKS.map((b) => b.titulo);
	if (profile) {
		// A categoria do Google às vezes vem em inglês ("Sporting goods store"): fica no perfil, não no texto do agente.
		if (profile.descricao) add(about, profile.descricao.valor, profile.descricao.fonteUrl);
		if (profile.horarios) add(hours, `Horário de funcionamento: ${formatOpeningHours(profile.horarios.valor)}`, profile.horarios.fonteUrl);
		if (profile.endereco) add(hours, `Endereço: ${profile.endereco.valor}`, profile.endereco.fonteUrl);
		if (profile.telefone) add(contact, `Telefone: ${profile.telefone.valor}`, profile.telefone.fonteUrl);
		if (profile.whatsapp) add(contact, `WhatsApp: ${formatWhatsapp(profile.whatsapp.valor)}`, profile.whatsapp.fonteUrl);
		if (profile.site) add(contact, `Site: ${profile.site.valor}`, profile.site.fonteUrl);
		if (profile.instagram) add(contact, `Instagram: @${profile.instagram.valor}`, profile.instagram.fonteUrl);
	}
	for (const fact of result.dados) {
		const block = BLOCKS.find((b) => b.tipos.includes(fact.tipo));
		if (block) add(block.titulo, fact.valor, fact.fonteUrl);
	}
	return [...lines.entries()].flatMap(([titulo, { linhas, fontes }]) => {
		if (!linhas.length) return [];
		let conteudo = "";
		for (const linha of linhas) {
			const next = conteudo ? `${conteudo}\n${linha}` : linha;
			if (next.length > BLOCK_MAX) break;
			conteudo = next;
		}
		return [{ titulo, conteudo, fontes: [...fontes] }];
	});
}

/** Texto único (blocos + catálogo) com as fontes, para revisão e para a CLI. */
export function researchKnowledge(result: TOrganizationResearchResult, blocks: TResearchKnowledgeBlock[]) {
	if (!result.identidadeConfirmada) return "";
	return [
		`Informações públicas sobre ${result.nome}. Confirme os dados antes de usar no atendimento.`,
		...blocks.map((block) => `## ${block.titulo}\n${block.conteudo}\nFontes: ${block.fontes.join(", ")}`),
		...result.catalogo.map((item) => {
			const price = item.preco !== null && item.moeda ? `${item.moeda} ${item.preco}` : "não informado";
			return `Item: ${item.nome}${item.categoria ? ` (${item.categoria})` : ""}\n${item.descricao ?? ""}\nPreço publicado: ${price}${item.imagemUrl ? `\nImagem: ${item.imagemUrl}` : ""}\nFonte: ${item.fonteUrl}`;
		}),
	].join("\n\n");
}
