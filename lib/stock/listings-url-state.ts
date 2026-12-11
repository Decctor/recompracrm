import type { TGetProductStockLotsDefaultInput } from "@/app/api/products/stock-lots/route";
import type { TGetProductStockTransactionsDefaultInput } from "@/app/api/products/stock-transactions/route";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { resolveMonthPeriod } from "@/lib/period-url-state";
import { StockLotStatusEnum, StockMovementNatureEnum, StockMovementOriginEnum, StockMovementTypeEnum } from "@/schemas/enums";
import { parseAsArrayOf, parseAsInteger, parseAsIsoDateTime, parseAsString, parseAsStringLiteral } from "nuqs";

/**
 * Filtros das listagens do estoque (movimentações, lotes e recontagem) como estado na URL (nuqs): o
 * recorte vai num link e sobrevive ao recarregar. As chaves são as do input das rotas. Os saldos têm
 * o próprio arquivo (`stocks-url-state.ts`), por causa das preferências gravadas no dispositivo.
 */

/** Movimentações. Sem período na URL vale o mês corrente, resolvido na leitura. */
export const stockMovementsParsers = {
	page: parseAsInteger.withDefault(1),
	// Mesmo padrão da rota.
	pageSize: parseAsInteger.withDefault(50),
	search: parseAsString.withDefault(""),
	types: parseAsArrayOf(parseAsStringLiteral(StockMovementTypeEnum.options)).withDefault([]),
	natures: parseAsArrayOf(parseAsStringLiteral(StockMovementNatureEnum.options)).withDefault([]),
	origin: parseAsStringLiteral(StockMovementOriginEnum.options),
	periodAfter: parseAsIsoDateTime,
	periodBefore: parseAsIsoDateTime,
};

export type TStockMovementsUrlState = Omit<TGetProductStockTransactionsDefaultInput, "productId" | "productVariantId">;

/** Estado da URL → input da API: a listagem do módulo não fixa produto, e o período cai no mês do `dayKey`. */
export function toStockMovementsInput(state: TStockMovementsUrlState, dayKey: string): TGetProductStockTransactionsDefaultInput {
	return { ...state, ...resolveMonthPeriod(state, dayKey), productId: null, productVariantId: null };
}

/** Lotes. A rota não pagina por tamanho. */
export const stockLotsParsers = {
	page: parseAsInteger.withDefault(1),
	search: parseAsString.withDefault(""),
	status: parseAsArrayOf(parseAsStringLiteral(StockLotStatusEnum.options)).withDefault([]),
	dueInDays: parseAsInteger,
};

export type TStockLotsUrlState = Omit<TGetProductStockLotsDefaultInput, "productId" | "productVariantId">;

export function toStockLotsInput(state: TStockLotsUrlState): TGetProductStockLotsDefaultInput {
	return { ...state, productId: null, productVariantId: null };
}

/** Recontagem: só busca e paginação. O rascunho fica no navegador, fora da URL. */
export const stockRecountParsers = {
	page: parseAsInteger.withDefault(1),
	pageSize: parseAsInteger.withDefault(DEFAULT_PAGE_SIZE),
	search: parseAsString.withDefault(""),
};
