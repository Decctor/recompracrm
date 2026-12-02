import { z } from "zod";

/**
 * Filtros próprios da listagem de estoque (`GET /api/products?mode=stock`), somados aos filtros
 * comuns da listagem de produtos (`GetProductsDefaultInputSchema`).
 *
 * Saldo, situação e valor em estoque só existem para produto rastreado: um produto sem rastreamento
 * não tem saldo confiável, então nunca entra num filtro de saldo (nem como zero).
 */

export const StockTrackingFilterEnum = z.enum(["tracked", "untracked"]);
export type TStockTrackingFilter = z.infer<typeof StockTrackingFilterEnum>;

// Lotes ativos com saldo: vencidos, vencendo em até 7 / 30 dias, ou nenhum lote ativo válido.
export const StockLotFilterEnum = z.enum(["expired", "expiring7", "expiring30", "noActiveLot"]);
export type TStockLotFilter = z.infer<typeof StockLotFilterEnum>;

// Movimento dentro do período da tela (`statsPeriodAfter`/`statsPeriodBefore`).
export const StockMovementFilterEnum = z.enum(["moved", "idle"]);
export type TStockMovementFilter = z.infer<typeof StockMovementFilterEnum>;

function enumListParam<T extends [string, ...string[]]>(values: z.ZodEnum<T>, label: string) {
	return z
		.string({ invalid_type_error: `Tipo não válido para o filtro de ${label}.` })
		.optional()
		.nullable()
		.transform((val) => (val ? val.split(",").filter((item): item is T[number] => values.safeParse(item).success) : []));
}

function numberParam(label: string) {
	return z
		.string({ invalid_type_error: `Tipo não válido para ${label}.` })
		.optional()
		.nullable()
		.transform((val) => {
			if (val == null || val === "") return null;
			const parsed = Number(val);
			return Number.isFinite(parsed) ? parsed : null;
		});
}

export const StockListFiltersSchema = z.object({
	tracking: enumListParam(StockTrackingFilterEnum, "rastreamento"),
	quantityMin: numberParam("saldo mínimo"),
	quantityMax: numberParam("saldo máximo"),
	// Ignorados no servidor para quem não vê custos: filtrar por faixa revelaria o custo.
	costMin: numberParam("custo mínimo"),
	costMax: numberParam("custo máximo"),
	lotStatus: enumListParam(StockLotFilterEnum, "lotes"),
	movementStatus: enumListParam(StockMovementFilterEnum, "movimentação"),
});
export type TStockListFilters = z.infer<typeof StockListFiltersSchema>;

export const DEFAULT_STOCK_LIST_FILTERS: TStockListFilters = {
	tracking: [],
	quantityMin: null,
	quantityMax: null,
	costMin: null,
	costMax: null,
	lotStatus: [],
	movementStatus: [],
};
