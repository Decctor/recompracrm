import type { TOrganizationIntegrationTypeEnum } from "@/schemas/enums";
import { parseGoogleAddress, parseReceitaAddress, type TParsedAddress } from "./address";
import { cnpjDisplayName, type TCnpjCompany } from "./cnpj-company";
import { isResearchNiche, nicheFromCnae, type TResearchNiche } from "./niche";
import type { TResearchOrganizationOutput } from "./research-organization";

/*
 * O "agente de configuração" da jornada CRM: pesquisa (+ cadastro da Receita) → o formato da etapa
 * Empresa e a sugestão da etapa Vendas. Puro e sem modelo: o único trecho com modelo (o nicho,
 * quando as categorias não decidem) já vem resolvido na linha da pesquisa.
 *
 * Não é guardado: é recalculado a cada leitura, então mudar as regras não pede migração. Cada campo
 * diz de onde veio; o que a pesquisa não encontrou é null — a pessoa digita, ninguém adivinha.
 */

export type TProposalSource = "GOOGLE_MAPS" | "INSTAGRAM" | "SITE" | "RECEITA" | "MODELO";
export type TProposalField<T> = { valor: T; fonte: TProposalSource; fonteUrl: string | null };

export type TOnboardingSetupProposal = {
	nome: TProposalField<string> | null;
	telefone: TProposalField<string> | null;
	nicho: TProposalField<TResearchNiche> | null;
	endereco: TProposalField<TParsedAddress> | null;
	/** URL original (expira): a etapa copia para o Storage antes de usar (`POST .../research/logo`). */
	logo: TProposalField<string> | null;
	instagram: TProposalField<string> | null;
	site: TProposalField<string> | null;
	/** Plataformas com integração no app que a empresa usa, pelos links que ela publicou. */
	plataformas: { tipo: TOrganizationIntegrationTypeEnum; url: string }[];
};

/** Fonte pelo endereço da página que sustenta o valor. */
export function sourceKind(url: string | null | undefined): TProposalSource {
	if (!url) return "SITE";
	try {
		const host = new URL(url).hostname.replace(/^www\./, "");
		if (host === "instagram.com" || host.endsWith(".instagram.com")) return "INSTAGRAM";
		if (/(^|\.)google\.[a-z.]+$/.test(host) || host === "maps.app.goo.gl" || host === "g.page") return "GOOGLE_MAPS";
	} catch {
		// URL inesperada: vale como site.
	}
	return "SITE";
}

const field = <T>(valor: T, fonteUrl: string): TProposalField<T> => ({ valor, fonte: sourceKind(fonteUrl), fonteUrl });

/** "(34) 3268-2829", "+55 34 99999-0000" → "(34) 99999-0000"; null se não for um número brasileiro. */
export function formatBrazilianPhone(value: string): string | null {
	let digits = value.replace(/\D/g, "");
	if (digits.length === 12 || digits.length === 13) digits = digits.startsWith("55") ? digits.slice(2) : digits;
	// DDD sem zero; com 11 dígitos, celular (9 depois do DDD).
	if (!/^[1-9]{2}(?:\d{8}|9\d{8})$/.test(digits)) return null;
	const local = digits.slice(2);
	return `(${digits.slice(0, 2)}) ${local.slice(0, local.length - 4)}-${local.slice(-4)}`;
}

const PLATFORM_HOSTS: [TOrganizationIntegrationTypeEnum, RegExp][] = [
	["IFOOD", /(?:^|\.)ifood\.com\.br$/],
	["CARDAPIO-WEB", /(?:^|\.)cardapioweb\.com$/],
	["NUVEM-SHOP", /(?:^|\.)(?:lojavirtualnuvem\.com\.br|nuvemshop\.com\.br|mitiendanube\.com)$/],
];

/** Plataformas pelos hosts dos links publicados, uma vez cada, na ordem em que aparecem. */
export function detectPlatforms(urls: string[]) {
	const found = new Map<TOrganizationIntegrationTypeEnum, string>();
	for (const url of urls) {
		let host: string;
		try {
			host = new URL(url).hostname.toLowerCase();
		} catch {
			continue;
		}
		const platform = PLATFORM_HOSTS.find(([, pattern]) => pattern.test(host));
		if (platform && !found.has(platform[0])) found.set(platform[0], url);
	}
	return [...found].map(([tipo, url]) => ({ tipo, url }));
}

export function buildOnboardingSetupProposal({
	resultado,
	nichoSugerido,
	nichoOrigem,
	empresa,
}: {
	/** Resultado mais recente da pesquisa (`latestResearchResult`); null sem pesquisa. */
	resultado: TResearchOrganizationOutput | null;
	nichoSugerido?: string | null;
	nichoOrigem?: "CATEGORIA" | "MODELO" | null;
	/** Cadastro da Receita, quando a pessoa informou o CNPJ. */
	empresa?: TCnpjCompany | null;
}): TOnboardingSetupProposal {
	const perfil = resultado?.identidadeConfirmada ? resultado.perfil : null;

	const nome = perfil?.nome
		? field(perfil.nome.valor, perfil.nome.fonteUrl)
		: empresa
			? { valor: cnpjDisplayName(empresa), fonte: "RECEITA" as const, fonteUrl: null }
			: null;

	const publishedPhone = perfil?.telefone ? formatBrazilianPhone(perfil.telefone.valor) : null;
	const whatsapp = perfil?.whatsapp ? formatBrazilianPhone(perfil.whatsapp.valor) : null;
	// O WhatsApp publicado é o canal que a loja usa com cliente: vale mais que o fixo do Google.
	const telefone =
		whatsapp && perfil?.whatsapp
			? field(whatsapp, perfil.whatsapp.fonteUrl)
			: publishedPhone && perfil?.telefone
				? field(publishedPhone, perfil.telefone.fonteUrl)
				: null;

	// Nicho: CNAE → categorias do Google/Instagram → modelo. A CNAE é o que a loja declarou; a
	// categoria do Google é escolhida por quem cadastrou o lugar e erra mais (padaria como
	// "Restaurante", roupa infantil como "Loja de brinquedos"). O perfil carrega a regra; a linha, o modelo.
	const placeUrl = perfil?.categoria?.fonteUrl ?? null;
	const cnaeNiche = nicheFromCnae(empresa?.atividadePrincipal?.codigo);
	let nicho: TOnboardingSetupProposal["nicho"] = null;
	if (cnaeNiche) nicho = { valor: cnaeNiche, fonte: "RECEITA", fonteUrl: null };
	else if (perfil?.nichoSugerido) nicho = { valor: perfil.nichoSugerido, fonte: sourceKind(placeUrl), fonteUrl: placeUrl };
	else if (perfil && isResearchNiche(nichoSugerido))
		nicho = { valor: nichoSugerido, fonte: nichoOrigem === "MODELO" ? "MODELO" : sourceKind(placeUrl), fonteUrl: placeUrl };

	// Endereço: a vitrine (Google Maps) antes do cadastro (a Receita pode ser o do contador).
	const googleAddress = perfil?.endereco ? parseGoogleAddress(perfil.endereco.valor) : null;
	const receitaAddress = empresa ? parseReceitaAddress(empresa.endereco) : null;
	const endereco =
		googleAddress && perfil?.endereco
			? field(googleAddress, perfil.endereco.fonteUrl)
			: receitaAddress
				? { valor: receitaAddress, fonte: "RECEITA" as const, fonteUrl: null }
				: null;

	return {
		nome,
		telefone,
		nicho,
		endereco,
		logo: perfil?.logoUrl ? field(perfil.logoUrl.valor, perfil.logoUrl.fonteUrl) : null,
		instagram: perfil?.instagram ? field(perfil.instagram.valor, perfil.instagram.fonteUrl) : null,
		site: perfil?.site ? field(perfil.site.valor, perfil.site.fonteUrl) : null,
		plataformas: perfil ? detectPlatforms([...(perfil.site ? [perfil.site.valor] : []), ...(perfil.linksPublicados ?? [])]) : [],
	};
}
