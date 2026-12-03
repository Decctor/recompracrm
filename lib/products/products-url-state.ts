import type { TGetProductsDefaultInput } from "@/app/api/products/route";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { parseAsArrayOf, parseAsBoolean, parseAsFloat, parseAsInteger, parseAsIsoDateTime, parseAsString, parseAsStringEnum } from "nuqs";

/**
 * Filtros da página de Produtos como estado na URL (nuqs) — o mesmo padrão de
 * `lib/clients/database-url-state.ts`. As abas dividem a mesma URL, então cada uma usa chaves que
 * não colidem com as das outras (`statsPeriodAfter` no banco de dados, `periodAfter` nas
 * estatísticas, `channelSearch` nos canais).
 */

/**
 * Banco de dados. Os nomes das chaves são os do `TGetProductsDefaultInput`, então o objeto lido da
 * URL vira o input da API sem mapeamento.
 */
export const productsDatabaseParsers = {
	page: parseAsInteger.withDefault(1),
	pageSize: parseAsInteger.withDefault(DEFAULT_PAGE_SIZE),
	search: parseAsArrayOf(parseAsString).withDefault([]),
	groups: parseAsArrayOf(parseAsString).withDefault([]),
	statsPeriodAfter: parseAsIsoDateTime,
	statsPeriodBefore: parseAsIsoDateTime,
	statsSellerIds: parseAsArrayOf(parseAsString).withDefault([]),
	statsIntegrationsIds: parseAsArrayOf(parseAsString).withDefault([]),
	statsExcludedSalesIds: parseAsArrayOf(parseAsString).withDefault([]),
	statsTotalMin: parseAsFloat,
	statsTotalMax: parseAsFloat,
	// `stockStatus` e `abcClasses` são texto livre no input da API ("out", "low"…; "A", "B", "C").
	stockStatus: parseAsArrayOf(parseAsString).withDefault([]),
	mainSupplierIds: parseAsArrayOf(parseAsString).withDefault([]),
	withoutMainSupplier: parseAsBoolean.withDefault(false),
	sellability: parseAsArrayOf(parseAsStringEnum<"sellable" | "internal">(["sellable", "internal"])).withDefault([]),
	activeState: parseAsArrayOf(parseAsStringEnum<"active" | "inactive">(["active", "inactive"])).withDefault([]),
	trackedOnly: parseAsBoolean.withDefault(false),
	abcClasses: parseAsArrayOf(parseAsString).withDefault([]),
	priceMin: parseAsFloat,
	priceMax: parseAsFloat,
	orderByField: parseAsStringEnum([
		"nome",
		"codigo",
		"grupo",
		"vendasValorTotal",
		"vendasQtdeTotal",
		"quantidade",
		"precoCusto",
		"valorEstoque",
		"dataInsercao",
		"dataAtualizacao",
	]).withDefault("nome"),
	orderByDirection: parseAsStringEnum(["asc", "desc"]).withDefault("asc"),
};

export type TProductsDatabaseUrlState = {
	[K in keyof typeof productsDatabaseParsers]: NonNullable<ReturnType<(typeof productsDatabaseParsers)[K]["parse"]>> extends infer V
		? (typeof productsDatabaseParsers)[K] extends { defaultValue: unknown }
			? V
			: V | null
		: never;
};

/** Atualização parcial da URL; `null` volta a chave ao padrão (e a tira da URL). */
export type TProductsDatabaseUrlChanges = { [K in keyof TProductsDatabaseUrlState]?: TProductsDatabaseUrlState[K] | null };

/** Estado da URL → input da API (a listagem por URL nunca limita resultados nem muda de modo). */
export function toProductsDatabaseInput(state: TProductsDatabaseUrlState): TGetProductsDefaultInput {
	return { ...state, resultLimit: null };
}

/**
 * Chaves que o dispositivo guarda como preferência (`products-filters-storage.ts`). Busca e página
 * não contam: são da tarefa do momento. Quando a URL não traz nenhuma delas, a tela restaura as
 * preferências gravadas; quando traz, a URL manda — é um link compartilhado ou a própria sessão.
 */
const PERSISTED_URL_KEYS = Object.keys(productsDatabaseParsers).filter((key) => key !== "page" && key !== "pageSize" && key !== "search");

export function hasPersistedProductsFiltersInUrl(searchParams: URLSearchParams) {
	return PERSISTED_URL_KEYS.some((key) => searchParams.has(key));
}

/**
 * Estatísticas. Sem período na URL, vale o mês corrente; a comparação é sempre o mesmo intervalo um
 * mês antes, derivada na tela.
 */
export const productsStatsParsers = {
	periodAfter: parseAsIsoDateTime,
	periodBefore: parseAsIsoDateTime,
};

/**
 * Canais. `channel` (foco) já era aceito como link da vitrine da loja, com o id do canal ou o tipo
 * de um canal interno ("SHOP"). `hiddenChannels` ausente (null) deixa a tela decidir: com foco vindo
 * de link, só o foco aparece; sem, todos. Vazio (`?hiddenChannels=`) é "todos visíveis" explícito.
 */
export const productsChannelsParsers = {
	channel: parseAsString,
	hiddenChannels: parseAsArrayOf(parseAsString),
	channelSearch: parseAsString.withDefault(""),
};
