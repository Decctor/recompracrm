import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MockLanguageModelV4 } from "ai/test";
import sharp from "sharp";
import { parseGoogleAddress, parseReceitaAddress } from "./address";
import type { TCnpjCompany } from "./cnpj-company";
import { dominantBrandColor, extractBrandColors, foregroundFor } from "./logo-colors";
import { nicheFromCnae, RESEARCH_NICHE_VALUES, suggestNicheFromCategories } from "./niche";
import { classifyNicheWithModel } from "./niche-model";
import type { TResearchOrganizationOutput } from "./research-organization";
import { buildOnboardingSetupProposal, detectPlatforms, formatBrazilianPhone, sourceKind } from "./setup-proposal";

test("niche values match OrganizationNicheOptions (except Outro, never suggested)", () => {
	const config = readFileSync(new URL("../../../config/onboarding.tsx", import.meta.url), "utf8");
	const block = config.slice(config.indexOf("export const OrganizationNicheOptions"), config.indexOf("export function getOrganizationNicheByValue"));
	const values = [...block.matchAll(/^\t\tvalue: "([^"]+)",$/gm)].map((match) => match[1]);
	assert.deepEqual(
		values.filter((value) => value !== "Outro"),
		[...RESEARCH_NICHE_VALUES],
	);
});

test("Google and Instagram categories map to niches, specific before generic", () => {
	assert.equal(suggestNicheFromCategories(["Pharmacy"]), "Farmácia");
	assert.equal(suggestNicheFromCategories(["Drogaria"]), "Farmácia");
	assert.equal(suggestNicheFromCategories(["Pet store"]), "Pet Shop");
	assert.equal(suggestNicheFromCategories(["Shoe store"]), "Calçados");
	assert.equal(suggestNicheFromCategories(["Men's clothing store"]), "Moda");
	assert.equal(suggestNicheFromCategories(["Children's clothing store"]), "Brinquedos & Infantil");
	assert.equal(suggestNicheFromCategories(["Sporting goods store", "Shoe store"]), "Esportes & Lazer");
	assert.equal(suggestNicheFromCategories(["Sports bar"]), "Alimentação", "a sports bar is food, not sport");
	assert.equal(suggestNicheFromCategories(["Fish market"]), "Açougue & Peixaria");
	assert.equal(suggestNicheFromCategories(["Supermarket"]), "Supermercado / Mercearia");
	assert.equal(suggestNicheFromCategories(["Bakery"]), "Padaria & Confeitaria");
	assert.equal(suggestNicheFromCategories(["Hardware store"]), "Construção");
	assert.equal(suggestNicheFromCategories(["Electrical supply store"]), "Materiais Elétricos & Hidráulicos");
	assert.equal(suggestNicheFromCategories(["Optician"]), "Ótica");
	assert.equal(suggestNicheFromCategories(["Jewelry store"]), "Joalheria & Acessórios");
	assert.equal(suggestNicheFromCategories(["Cosmetics store"]), "Perfumaria & Cosméticos");
	assert.equal(suggestNicheFromCategories(["Furniture store"]), "Casa & Decoração");
	assert.equal(suggestNicheFromCategories(["Auto parts store"]), "Autopeças");
	assert.equal(suggestNicheFromCategories(["Cell phone store"]), "Eletrônicos & Eletrodomésticos");
	assert.equal(suggestNicheFromCategories(["Stationery store"]), "Papelaria & Presentes");
	assert.equal(suggestNicheFromCategories(["Pizza restaurant"]), "Alimentação");
	assert.equal(suggestNicheFromCategories(["Loja de roupas"]), "Moda");
	assert.equal(suggestNicheFromCategories([null, "Department store", "Pet store"]), "Pet Shop", "first category that decides wins");
	assert.equal(suggestNicheFromCategories(["Department store"]), null);
	assert.equal(suggestNicheFromCategories(["Beauty salon"]), null, "a salon is a service, not cosmetics retail");
	assert.equal(suggestNicheFromCategories([]), null);
});

test("main CNAE maps to a niche, most specific code first", () => {
	assert.equal(nicheFromCnae("47.71-7-01"), "Farmácia");
	assert.equal(nicheFromCnae("4781-4/00"), "Moda");
	assert.equal(nicheFromCnae("4763-6/01"), "Brinquedos & Infantil");
	assert.equal(nicheFromCnae("4763-6/02"), "Esportes & Lazer");
	assert.equal(nicheFromCnae("4789-0/04"), "Pet Shop");
	assert.equal(nicheFromCnae("4789-0/99"), null, "other retail: no guess");
	assert.equal(nicheFromCnae("5611-2/01"), "Alimentação");
	assert.equal(nicheFromCnae("1092900"), "Padaria & Confeitaria", "biscuit maker selling at its own counter");
	assert.equal(nicheFromCnae("5310-5/02"), null, "a Correios franchise says nothing about the store");
	assert.equal(nicheFromCnae("47.13-0-04"), null, "department store: no guess");
	assert.equal(nicheFromCnae("9602-5/01"), null, "hair salon: not retail");
	assert.equal(nicheFromCnae(null), null);
});

test("the model fallback returns only a listed niche, NENHUM or a failure as null", async () => {
	const answer = (nicho: string) =>
		new MockLanguageModelV4({
			doGenerate: async () => ({
				content: [{ type: "text", text: JSON.stringify({ nicho }) }],
				finishReason: { unified: "stop", raw: "stop" },
				usage: {
					inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
					outputTokens: { total: 5, text: 5, reasoning: 0 },
				},
				warnings: [],
			}),
		});
	const clues = { nome: "Casa Bela", categorias: ["Department store"], descricao: "Utilidades e presentes" };
	assert.equal(await classifyNicheWithModel(clues, { model: answer("Casa & Decoração") }), "Casa & Decoração");
	assert.equal(await classifyNicheWithModel(clues, { model: answer("NENHUM") }), null);
	assert.equal(await classifyNicheWithModel(clues, { model: answer("Inventado") }), null);
	const failing = new MockLanguageModelV4({
		doGenerate: async () => {
			throw new Error("boom");
		},
	});
	assert.equal(await classifyNicheWithModel(clues, { model: failing }), null);
	assert.equal(await classifyNicheWithModel({ nome: "X", categorias: [], descricao: null }, { model: answer("Moda") }), null, "no clues, no call");
});

test("Google addresses split into street, number, complement, neighborhood, city, UF and CEP", () => {
	assert.deepEqual(parseGoogleAddress("R. Vinte, 1078 - Centro, Ituiutaba - MG, 38300-110, Brasil"), {
		cep: "38300-110",
		estado: "MG",
		cidade: "Ituiutaba",
		bairro: "Centro",
		logradouro: "R. Vinte",
		numero: "1078",
		complemento: null,
	});
	assert.deepEqual(parseGoogleAddress("Av. Paulista, 1000 - Sala 2 - Bela Vista, São Paulo - SP, 01310100"), {
		cep: "01310-100",
		estado: "SP",
		cidade: "São Paulo",
		bairro: "Bela Vista",
		logradouro: "Av. Paulista",
		numero: "1000",
		complemento: "Sala 2",
	});
	assert.deepEqual(parseGoogleAddress("Rua Sem Número - Jardim, Uberlândia - MG"), {
		cep: null,
		estado: "MG",
		cidade: "Uberlândia",
		bairro: "Jardim",
		logradouro: "Rua Sem Número",
		numero: null,
		complemento: null,
	});
	assert.equal(parseGoogleAddress("Somewhere in Paris, France"), null, "no Brazilian city and UF: nothing");
	assert.equal(parseGoogleAddress(""), null);
});

test("Receita addresses come out in title case", () => {
	assert.deepEqual(parseReceitaAddress("R VOLUNTARIOS DA FRANCA, 1465, CENTRO, 14.400-490 FRANCA, SP"), {
		cep: "14400-490",
		estado: "SP",
		cidade: "Franca",
		bairro: "Centro",
		logradouro: "R Voluntarios da Franca",
		numero: "1465",
		complemento: null,
	});
	assert.equal(parseReceitaAddress("R X, 10, CENTRO, SEM CEP, SP"), null);
});

test("brand color: the dominant saturated color, never white, black or grey", async () => {
	const pixels = (colors: [number, number, number, number][], counts: number[]) =>
		Uint8Array.from(colors.flatMap((color, i) => Array.from({ length: counts[i] }, () => color).flat()));
	// White background, black outline, a red mark.
	assert.equal(
		dominantBrandColor(
			pixels(
				[
					[255, 255, 255, 255],
					[0, 0, 0, 255],
					[200, 30, 40, 255],
				],
				[600, 200, 200],
			),
		),
		"#c81e28",
	);
	// Black and white only: no brand color.
	assert.equal(
		dominantBrandColor(
			pixels(
				[
					[255, 255, 255, 255],
					[10, 10, 10, 255],
				],
				[500, 500],
			),
		),
		null,
	);
	// Transparent pixels do not count.
	assert.equal(dominantBrandColor(pixels([[200, 30, 40, 0]], [100])), null);
	assert.equal(foregroundFor("#c81e28"), "#ffffff");
	assert.equal(foregroundFor("#ffd400"), "#111111");

	const png = await sharp({ create: { width: 20, height: 20, channels: 4, background: { r: 36, g: 84, b: 156, alpha: 1 } } })
		.png()
		.toBuffer();
	assert.deepEqual(await extractBrandColors(png), { corPrimaria: "#24549c", corPrimariaForeground: "#ffffff" });
	assert.equal(await extractBrandColors(Uint8Array.from([1, 2, 3])), null, "not an image");
});

test("phones and platforms", () => {
	assert.equal(formatBrazilianPhone("(34) 3268-2829"), "(34) 3268-2829");
	assert.equal(formatBrazilianPhone("5534999887766"), "(34) 99988-7766");
	assert.equal(formatBrazilianPhone("+1 415 555 0100"), null);
	assert.deepEqual(
		detectPlatforms([
			"https://www.ifood.com.br/delivery/ituiutaba-mg/loja/abc",
			"https://loja.lojavirtualnuvem.com.br/",
			"https://www.ifood.com.br/outra",
			"https://empresa.com.br/",
		]),
		[
			{ tipo: "IFOOD", url: "https://www.ifood.com.br/delivery/ituiutaba-mg/loja/abc" },
			{ tipo: "NUVEM-SHOP", url: "https://loja.lojavirtualnuvem.com.br/" },
		],
	);
	assert.equal(sourceKind("https://www.google.com/maps/place/?q=place_id:abc"), "GOOGLE_MAPS");
	assert.equal(sourceKind("https://www.instagram.com/empresa/"), "INSTAGRAM");
	assert.equal(sourceKind("https://empresa.com.br/"), "SITE");
});

const mapsUrl = "https://www.google.com/maps/place/?q=place_id:ChIJ123";
const igUrl = "https://www.instagram.com/umaisum/";
function research(perfil: Partial<NonNullable<TResearchOrganizationOutput["perfil"]>>, identidadeConfirmada = true) {
	return {
		identidadeConfirmada,
		perfil: {
			nome: { valor: "Um + 1 Homem", fonteUrl: mapsUrl },
			categoria: { valor: "Men's clothing store", fonteUrl: mapsUrl },
			nichoSugerido: "Moda",
			descricao: null,
			endereco: { valor: "R. Vinte, 1078 - Centro, Ituiutaba - MG, 38300-110, Brasil", fonteUrl: mapsUrl },
			telefone: { valor: "(34) 3268-2829", fonteUrl: mapsUrl },
			whatsapp: null,
			telefoneCelular: false,
			site: null,
			instagram: { valor: "umaisum", fonteUrl: igUrl },
			logoUrl: { valor: "https://scontent.cdninstagram.com/logo.jpg", fonteUrl: igUrl },
			horarios: null,
			avaliacao: null,
			coordenadas: null,
			googlePlaceId: "ChIJ123",
			linksPublicados: ["https://www.ifood.com.br/delivery/loja"],
			...perfil,
		},
	} as unknown as TResearchOrganizationOutput;
}
const receita = (overrides: Partial<TCnpjCompany> = {}): TCnpjCompany => ({
	cnpj: "47960950000121",
	razaoSocial: "UM MAIS UM COMERCIO LTDA",
	nomeFantasia: "UM MAIS UM",
	situacao: "ATIVA",
	matriz: true,
	endereco: "R DOZE, 10, CENTRO, 38.300-000 ITUIUTABA, MG",
	cep: "38300000",
	cidade: "ITUIUTABA",
	uf: "MG",
	abertura: null,
	naturezaJuridica: null,
	porte: null,
	atividadePrincipal: { codigo: "47.81-4-00", descricao: "Comércio varejista de artigos do vestuário e acessórios" },
	atividadesSecundarias: [],
	...overrides,
});

test("proposal: every field carries its source; the storefront address beats the registered one", () => {
	const proposal = buildOnboardingSetupProposal({ resultado: research({}), empresa: receita() });
	assert.deepEqual(proposal.nome, { valor: "Um + 1 Homem", fonte: "GOOGLE_MAPS", fonteUrl: mapsUrl });
	assert.deepEqual(proposal.telefone, { valor: "(34) 3268-2829", fonte: "GOOGLE_MAPS", fonteUrl: mapsUrl });
	assert.deepEqual(proposal.nicho, { valor: "Moda", fonte: "RECEITA", fonteUrl: null });
	assert.equal(proposal.endereco?.fonte, "GOOGLE_MAPS");
	assert.equal(proposal.endereco?.valor.logradouro, "R. Vinte");
	assert.equal(proposal.logo?.fonte, "INSTAGRAM");
	assert.deepEqual(proposal.plataformas, [{ tipo: "IFOOD", url: "https://www.ifood.com.br/delivery/loja" }]);
});

test("proposal: the published WhatsApp wins over the Google landline", () => {
	const proposal = buildOnboardingSetupProposal({ resultado: research({ whatsapp: { valor: "5534999887766", fonteUrl: igUrl } }) });
	assert.deepEqual(proposal.telefone, { valor: "(34) 99988-7766", fonte: "INSTAGRAM", fonteUrl: igUrl });
});

test("proposal: the CNAE decides the niche; Google's category, then the model, only when it can't", () => {
	// Belle Petit: children's clothing, filed on Google as a toy store; the CNAE says clothing.
	const toyStore = research({ nichoSugerido: "Brinquedos & Infantil" });
	assert.deepEqual(buildOnboardingSetupProposal({ resultado: toyStore, empresa: receita() }).nicho, {
		valor: "Moda",
		fonte: "RECEITA",
		fonteUrl: null,
	});
	// A CNAE that says nothing about the store (a Correios franchise) leaves it to Google.
	const correios = receita({ atividadePrincipal: { codigo: "53.10-5-02", descricao: "Atividades de franqueadas do Correio Nacional" } });
	assert.deepEqual(buildOnboardingSetupProposal({ resultado: research({ nichoSugerido: "Alimentação" }), empresa: correios }).nicho, {
		valor: "Alimentação",
		fonte: "GOOGLE_MAPS",
		fonteUrl: mapsUrl,
	});

	const noRule = research({ nichoSugerido: null, categoria: { valor: "Department store", fonteUrl: mapsUrl } });
	assert.deepEqual(buildOnboardingSetupProposal({ resultado: noRule, empresa: receita() }).nicho, { valor: "Moda", fonte: "RECEITA", fonteUrl: null });
	assert.deepEqual(buildOnboardingSetupProposal({ resultado: noRule, nichoSugerido: "Casa & Decoração", nichoOrigem: "MODELO" }).nicho, {
		valor: "Casa & Decoração",
		fonte: "MODELO",
		fonteUrl: mapsUrl,
	});
	assert.equal(buildOnboardingSetupProposal({ resultado: noRule, nichoSugerido: "Valor antigo" }).nicho, null, "an unknown stored value is ignored");
});

test("proposal: an unconfirmed research suggests nothing; the Receita alone still fills name and address", () => {
	const empty = buildOnboardingSetupProposal({ resultado: research({}, false) });
	assert.deepEqual(empty, { nome: null, telefone: null, nicho: null, endereco: null, logo: null, instagram: null, site: null, plataformas: [] });
	const fromReceita = buildOnboardingSetupProposal({ resultado: null, empresa: receita() });
	assert.deepEqual(fromReceita.nome, { valor: "Um Mais Um", fonte: "RECEITA", fonteUrl: null });
	assert.equal(fromReceita.endereco?.valor.cidade, "Ituiutaba");
	assert.equal(fromReceita.nicho?.valor, "Moda");
	assert.equal(fromReceita.telefone, null, "the Receita phone is the accountant's as often as the store's: never suggested");
});
