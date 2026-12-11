import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import type { TProductsStockFilters } from "@/lib/queries/products";
import { StockLotFilterEnum, StockMovementFilterEnum, StockTrackingFilterEnum } from "@/lib/stock/stock-list-filters";
import { parseAsArrayOf, parseAsBoolean, parseAsFloat, parseAsInteger, parseAsIsoDateTime, parseAsString, parseAsStringLiteral } from "nuqs";

/**
 * Filtros da listagem de estoque (saldos) como estado na URL (nuqs) — o mesmo contrato da listagem de
 * produtos (`lib/products/products-url-state.ts`): a URL manda, e as preferências gravadas no
 * dispositivo (`stock-filters-storage.ts`) só entram quando ela não traz filtro nenhum. As chaves
 * são as do input da API (`GET /api/products?mode=stock`), sem mapeamento.
 */
export const stocksParsers = {
	page: parseAsInteger.withDefault(1),
	pageSize: parseAsInteger.withDefault(DEFAULT_PAGE_SIZE),
	search: parseAsArrayOf(parseAsString).withDefault([]),
	groups: parseAsArrayOf(parseAsString).withDefault([]),
	statsPeriodAfter: parseAsIsoDateTime,
	statsPeriodBefore: parseAsIsoDateTime,
	// Texto livre no input da API ("out", "low"…).
	stockStatus: parseAsArrayOf(parseAsString).withDefault([]),
	sellability: parseAsArrayOf(parseAsStringLiteral(["sellable", "internal"] as const)).withDefault([]),
	mainSupplierIds: parseAsArrayOf(parseAsString).withDefault([]),
	withoutMainSupplier: parseAsBoolean.withDefault(false),
	priceMin: parseAsFloat,
	priceMax: parseAsFloat,
	tracking: parseAsArrayOf(parseAsStringLiteral(StockTrackingFilterEnum.options)).withDefault([]),
	quantityMin: parseAsFloat,
	quantityMax: parseAsFloat,
	costMin: parseAsFloat,
	costMax: parseAsFloat,
	lotStatus: parseAsArrayOf(parseAsStringLiteral(StockLotFilterEnum.options)).withDefault([]),
	movementStatus: parseAsArrayOf(parseAsStringLiteral(StockMovementFilterEnum.options)).withDefault([]),
	orderByField: parseAsStringLiteral([
		"nome",
		"codigo",
		"grupo",
		"quantidade",
		"precoCusto",
		"valorEstoque",
		"dataInsercao",
		"dataAtualizacao",
	] as const).withDefault("nome"),
	orderByDirection: parseAsStringLiteral(["asc", "desc"] as const).withDefault("asc"),
};

export type TStocksUrlState = {
	[K in keyof typeof stocksParsers]: NonNullable<ReturnType<(typeof stocksParsers)[K]["parse"]>> extends infer V
		? (typeof stocksParsers)[K] extends { defaultValue: unknown }
			? V
			: V | null
		: never;
};

/** Atualização parcial da URL; `null` volta a chave ao padrão (e a tira da URL). */
export type TStocksUrlChanges = { [K in keyof TStocksUrlState]?: TStocksUrlState[K] | null };

/** Estado da URL → input da API. O que a listagem de estoque não filtra vai vazio. */
export function toProductsStockInput(state: TStocksUrlState): TProductsStockFilters {
	return {
		...state,
		statsSellerIds: [],
		statsIntegrationsIds: [],
		statsExcludedSalesIds: [],
		statsTotalMin: null,
		statsTotalMax: null,
		activeState: [],
		trackedOnly: false,
		abcClasses: [],
		resultLimit: null,
	};
}

/** Chaves que o dispositivo guarda como preferência; busca e página são da tarefa do momento. */
const PERSISTED_URL_KEYS = Object.keys(stocksParsers).filter((key) => key !== "page" && key !== "pageSize" && key !== "search");

export function hasPersistedStockFiltersInUrl(searchParams: URLSearchParams) {
	return PERSISTED_URL_KEYS.some((key) => searchParams.has(key));
}
