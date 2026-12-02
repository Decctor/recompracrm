import dayjs from "dayjs";
import { z } from "zod";
import type { TGetProductsDefaultInput } from "@/lib/products/list";
import { StoredStatsPeriodSchema, resolveStatsPeriod, serializeStatsPeriod } from "@/lib/products/products-filters-storage";
import { StockLotFilterEnum, StockMovementFilterEnum, StockTrackingFilterEnum, type TStockListFilters } from "@/lib/stock/stock-list-filters";

/**
 * Filtros da listagem de estoque guardados no dispositivo — mesmo contrato da listagem de produtos
 * (`lib/products/products-filters-storage.ts`): busca e página ficam de fora, período relativo é
 * gravado como relativo, e um campo ilegível é descartado sozinho.
 */
const STORAGE_PREFIX = "ampmais:stock-filters:v1";

export type TPersistedStockFilters = Pick<
	TGetProductsDefaultInput,
	| "statsPeriodAfter"
	| "statsPeriodBefore"
	| "groups"
	| "stockStatus"
	| "sellability"
	| "mainSupplierIds"
	| "withoutMainSupplier"
	| "priceMin"
	| "priceMax"
	| "orderByField"
	| "orderByDirection"
> &
	TStockListFilters;

const StringListSchema = z.array(z.string()).optional().catch(undefined);
const NumberOrNullSchema = z.number().nullable().optional().catch(undefined);

const StoredStockFiltersSchema = z.object({
	period: StoredStatsPeriodSchema.optional().catch(undefined),
	filters: z.object({
		groups: StringListSchema,
		stockStatus: StringListSchema,
		sellability: z
			.array(z.enum(["sellable", "internal"]))
			.optional()
			.catch(undefined),
		mainSupplierIds: StringListSchema,
		withoutMainSupplier: z.boolean().optional().catch(undefined),
		priceMin: NumberOrNullSchema,
		priceMax: NumberOrNullSchema,
		tracking: z.array(StockTrackingFilterEnum).optional().catch(undefined),
		quantityMin: NumberOrNullSchema,
		quantityMax: NumberOrNullSchema,
		costMin: NumberOrNullSchema,
		costMax: NumberOrNullSchema,
		lotStatus: z.array(StockLotFilterEnum).optional().catch(undefined),
		movementStatus: z.array(StockMovementFilterEnum).optional().catch(undefined),
		orderByField: z
			.enum(["nome", "codigo", "grupo", "quantidade", "precoCusto", "valorEstoque", "dataInsercao", "dataAtualizacao"])
			.nullable()
			.optional()
			.catch(undefined),
		orderByDirection: z.enum(["asc", "desc"]).nullable().optional().catch(undefined),
	}),
});
type TStoredStockFilters = z.infer<typeof StoredStockFiltersSchema>;

export function getStockFiltersStorageKey({ organizationId, userId }: { organizationId: string; userId: string }) {
	return `${STORAGE_PREFIX}:${organizationId}:${userId}`;
}

/** Estado padrão da listagem de estoque: movimentação do mês corrente, todos os produtos, por nome. */
export function getDefaultStockFilters(referenceDate: Date): TPersistedStockFilters {
	return {
		statsPeriodAfter: dayjs(referenceDate).startOf("month").toDate(),
		statsPeriodBefore: dayjs(referenceDate).endOf("month").toDate(),
		groups: [],
		stockStatus: [],
		sellability: [],
		mainSupplierIds: [],
		withoutMainSupplier: false,
		priceMin: null,
		priceMax: null,
		tracking: [],
		quantityMin: null,
		quantityMax: null,
		costMin: null,
		costMax: null,
		lotStatus: [],
		movementStatus: [],
		orderByField: "nome",
		orderByDirection: "asc",
	};
}

export function serializeStockFilters(filters: TPersistedStockFilters, referenceDate: Date): TStoredStockFilters {
	const orderByField = StoredStockFiltersSchema.shape.filters.shape.orderByField.parse(filters.orderByField);
	return {
		period: serializeStatsPeriod(filters.statsPeriodAfter, filters.statsPeriodBefore, referenceDate),
		filters: {
			groups: filters.groups,
			stockStatus: filters.stockStatus,
			sellability: filters.sellability,
			mainSupplierIds: filters.mainSupplierIds,
			withoutMainSupplier: filters.withoutMainSupplier,
			priceMin: filters.priceMin,
			priceMax: filters.priceMax,
			tracking: filters.tracking,
			quantityMin: filters.quantityMin,
			quantityMax: filters.quantityMax,
			costMin: filters.costMin,
			costMax: filters.costMax,
			lotStatus: filters.lotStatus,
			movementStatus: filters.movementStatus,
			orderByField,
			orderByDirection: filters.orderByDirection,
		},
	};
}

/** Se os filtros na tela diferem do padrão em algo que seria gravado (busca e página não contam). */
export function differsFromDefaultStockFilters(filters: TPersistedStockFilters, referenceDate: Date) {
	const current = serializeStockFilters(filters, referenceDate);
	const defaults = serializeStockFilters(getDefaultStockFilters(referenceDate), referenceDate);
	return JSON.stringify(current) !== JSON.stringify(defaults);
}

/** JSON gravado → filtros que sobreviveram à validação. Ilegível resulta em `{}`: a tela abre no padrão. */
export function parseStoredStockFilters(raw: string | null, referenceDate: Date): Partial<TPersistedStockFilters> {
	if (!raw) return {};
	let json: unknown;
	try {
		json = JSON.parse(raw);
	} catch {
		return {};
	}
	const parsed = StoredStockFiltersSchema.safeParse(json);
	if (!parsed.success) return {};
	const restored: Partial<TPersistedStockFilters> = {};
	for (const [key, value] of Object.entries(parsed.data.filters)) {
		if (value !== undefined) (restored as Record<string, unknown>)[key] = value;
	}
	const period = parsed.data.period ? resolveStatsPeriod(parsed.data.period, referenceDate) : null;
	if (period) Object.assign(restored, period);
	return restored;
}

export function readStoredStockFilters(storageKey: string, referenceDate: Date): Partial<TPersistedStockFilters> {
	try {
		return parseStoredStockFilters(window.localStorage.getItem(storageKey), referenceDate);
	} catch {
		return {};
	}
}

export function writeStoredStockFilters(storageKey: string, filters: TPersistedStockFilters, referenceDate: Date) {
	try {
		window.localStorage.setItem(storageKey, JSON.stringify(serializeStockFilters(filters, referenceDate)));
	} catch {
		// Modo privativo ou cota estourada: os filtros continuam valendo nesta sessão.
	}
}
