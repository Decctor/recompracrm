import { normalizeText } from "./text";

/*
 * Segmento (nicho) da loja a partir do que a pesquisa encontrou. Os valores são os de
 * `OrganizationNicheOptions` (config/onboarding.tsx), que escolhem o cashback e as campanhas
 * sugeridas; `niche.test.ts` confere que as duas listas não divergem.
 *
 * Ordem de confiança: CNAE principal da Receita (tabela) → categorias do Google Maps e do Instagram
 * (regras) → um modelo pequeno, só quando nenhuma regra decide (`niche-model.ts`, só no servidor). "Outro" nunca é sugerido: sem
 * certeza, a pessoa escolhe.
 */

export const RESEARCH_NICHE_VALUES = [
	"Alimentação",
	"Supermercado / Mercearia",
	"Moda",
	"Calçados",
	"Perfumaria & Cosméticos",
	"Farmácia",
	"Pet Shop",
	"Construção",
	"Autopeças",
	"Eletrônicos & Eletrodomésticos",
	"Ótica",
	"Joalheria & Acessórios",
	"Papelaria & Presentes",
	"Casa & Decoração",
	"Esportes & Lazer",
	"Brinquedos & Infantil",
	"Padaria & Confeitaria",
	"Açougue & Peixaria",
	"Materiais Elétricos & Hidráulicos",
] as const;
export type TResearchNiche = (typeof RESEARCH_NICHE_VALUES)[number];

export function isResearchNiche(value: unknown): value is TResearchNiche {
	return typeof value === "string" && (RESEARCH_NICHE_VALUES as readonly string[]).includes(value);
}

/**
 * Categorias do Google vêm em inglês ("Pet store", "Shoe store"); as do Instagram, em inglês ou
 * português. A ordem importa: o mais específico primeiro ("Children's clothing store" é infantil
 * antes de ser moda; "Fish market" é peixaria antes de ser mercado).
 */
const NICHE_RULES: [TResearchNiche, RegExp][] = [
	["Padaria & Confeitaria", /bakery|padaria|confeitaria|doceria|pastry|patisserie|cake shop|boleria/],
	["Açougue & Peixaria", /butcher|acougue|peixaria|fish market|seafood market|casa de carnes|\bmeat\b/],
	[
		"Supermercado / Mercearia",
		/supermarket|supermercado|grocery|mercearia|hypermarket|hipermercado|minimercado|convenience store|conveniencia|hortifruti|produce market|\bmercado\b|atacadista/,
	],
	["Farmácia", /pharmacy|farmacia|drogaria|drugstore|chemist|manipulacao|compounding/],
	["Pet Shop", /\bpet\b|pet store|pet shop|petshop|pet supply|veterinar|animal feed|racao|aquarium/],
	["Ótica", /optician|otica|optical|eyewear|oculos/],
	["Perfumaria & Cosméticos", /perfum|cosmetic|beauty supply|beauty product|maquiagem|make ?up|skin care/],
	["Joalheria & Acessórios", /jewel|joalheria|joias|semijoia|bijou|watch store|relojoaria|accessories store|acessorios/],
	["Brinquedos & Infantil", /\btoy|brinquedo|baby store|baby clothing|infantil|children|\bkids\b|\bbebe\b/],
	// Específico de propósito: "Sports bar" é alimentação, não esporte.
	[
		"Esportes & Lazer",
		/sporting goods|sports? (?:store|shop|equipment|nutrition)|sportswear|artigos esportivos|loja de esportes?|fitness equipment|bicycle|bike shop|bicicleta|camping|fishing (?:store|shop)|\bpesca\b|surf shop|outdoor (?:store|sports)/,
	],
	["Calçados", /shoe|calcad|footwear|sapataria|sneaker/],
	["Moda", /clothing|boutique|butique|fashion|\bmoda\b|roupa|vestuario|apparel|lingerie|underwear|jeans|bridal|uniform/],
	["Autopeças", /auto parts|autopeca|auto peca|car accessor|motorcycle parts|\btire|pneu|lubrificante|auto accessor/],
	["Materiais Elétricos & Hidráulicos", /electrical supply|electrical equipment|material eletrico|materiais eletricos|hidraulic|plumbing supply/],
	[
		"Construção",
		/hardware store|building material|material de construcao|materiais de construcao|construction|home improvement|ferragens|ferragista|tile store|lumber|madeireira|paint store|\btintas\b/,
	],
	["Eletrônicos & Eletrodomésticos", /electronic|eletronic|eletrodomestic|appliance|cell phone|celular|computer store|informatica|video game/],
	["Papelaria & Presentes", /stationery|papelaria|gift shop|presentes|book ?store|livraria|party store|artigos para festa|craft store|artesanato/],
	[
		"Casa & Decoração",
		/home goods|furniture|moveis|decoracao|\bdecor|bed ?& ?bath|cama,? mesa e banho|kitchen supply|utilidades domesticas|housewares|mattress|colch|carpet|curtain|lighting store|iluminacao/,
	],
	[
		"Alimentação",
		/restaurant|pizz|lanchonete|hamburg|burger|\bcafe\b|cafeteria|coffee|sorvet|ice cream|acai|\bfood|comida|delivery|esfiha|churrasc|sushi|\bbar\b|\bpub\b|bistro|marmit|snack|chocolate|candy|\bdoces\b|emporio|\bdeli\b|liquor|bebidas|adega|\bwine|cervej|brewery|juice|chopp/,
	],
];

/** Nicho pelas categorias (a primeira que decide manda); `null` se nenhuma regra serve. */
export function suggestNicheFromCategories(categories: (string | null | undefined)[]): TResearchNiche | null {
	for (const category of categories) {
		if (!category) continue;
		const value = normalizeText(category).replace(/_/g, " ");
		const rule = NICHE_RULES.find(([, pattern]) => pattern.test(value));
		if (rule) return rule[0];
	}
	return null;
}

/** Subclasse (7 dígitos) ou classe (5) ou grupo (4) da CNAE → nicho. O mais específico vence. */
const CNAE_NICHES: Record<string, TResearchNiche> = {
	// Varejo (47)
	"4711": "Supermercado / Mercearia",
	"4712": "Supermercado / Mercearia",
	"4721": "Padaria & Confeitaria",
	"4722": "Açougue & Peixaria",
	"4723": "Alimentação",
	"4724": "Supermercado / Mercearia",
	"4729": "Alimentação",
	"4732": "Autopeças",
	"4741": "Construção",
	"4742": "Materiais Elétricos & Hidráulicos",
	"4743": "Construção",
	"4744": "Construção",
	"4751": "Eletrônicos & Eletrodomésticos",
	"4752": "Eletrônicos & Eletrodomésticos",
	"4753": "Eletrônicos & Eletrodomésticos",
	"4754": "Casa & Decoração",
	"4755": "Casa & Decoração",
	"4757": "Eletrônicos & Eletrodomésticos",
	"4759": "Casa & Decoração",
	"4761": "Papelaria & Presentes",
	"4763601": "Brinquedos & Infantil",
	"4763602": "Esportes & Lazer",
	"4763603": "Esportes & Lazer",
	"4763604": "Esportes & Lazer",
	"4763605": "Esportes & Lazer",
	"4771": "Farmácia",
	"4772": "Perfumaria & Cosméticos",
	"4774": "Ótica",
	"4781": "Moda",
	"4782": "Calçados",
	"4783": "Joalheria & Acessórios",
	"4789001": "Papelaria & Presentes",
	"4789004": "Pet Shop",
	"4789007": "Papelaria & Presentes",
	"4789008": "Eletrônicos & Eletrodomésticos",
	// Veículos: peças e acessórios
	"4530": "Autopeças",
	// Fabricação de alimentos com venda ao consumidor
	"1053": "Alimentação", // sorvetes e açaí
	"1091": "Padaria & Confeitaria",
	"1092": "Padaria & Confeitaria", // biscoitos e bolachas
	"1093": "Padaria & Confeitaria", // chocolates, balas e confeitos
	"1096": "Alimentação", // pratos prontos
	// Restaurantes, lanchonetes e similares
	"5611": "Alimentação",
	"5612": "Alimentação",
	"5620": "Alimentação",
	// Veterinária
	"7500": "Pet Shop",
};

/** Nicho pela CNAE principal ("47.13-0-04", "4721-1/02"); `null` quando não dá para dizer. */
export function nicheFromCnae(code: string | null | undefined): TResearchNiche | null {
	const digits = (code ?? "").replace(/\D/g, "");
	if (digits.length < 4) return null;
	return CNAE_NICHES[digits.slice(0, 7)] ?? CNAE_NICHES[digits.slice(0, 5)] ?? CNAE_NICHES[digits.slice(0, 4)] ?? null;
}
