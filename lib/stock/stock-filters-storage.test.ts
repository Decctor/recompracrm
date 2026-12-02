import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	differsFromDefaultStockFilters,
	getDefaultStockFilters,
	parseStoredStockFilters,
	serializeStockFilters,
} from "@/lib/stock/stock-filters-storage";
import { StockListFiltersSchema } from "@/lib/stock/stock-list-filters";

const REFERENCE = new Date("2026-12-02T15:00:00.000Z");

describe("StockListFiltersSchema", () => {
	it("keeps only known enum values and parses numbers", () => {
		const parsed = StockListFiltersSchema.parse({
			tracking: "tracked,bogus",
			quantityMin: "2.5",
			quantityMax: "",
			costMin: "abc",
			costMax: null,
			lotStatus: "expired,expiring30,whatever",
			movementStatus: "idle",
		});
		assert.deepEqual(parsed, {
			tracking: ["tracked"],
			quantityMin: 2.5,
			quantityMax: null,
			costMin: null,
			costMax: null,
			lotStatus: ["expired", "expiring30"],
			movementStatus: ["idle"],
		});
	});

	it("keeps zero as a real bound", () => {
		assert.equal(StockListFiltersSchema.parse({ quantityMax: "0" }).quantityMax, 0);
	});
});

describe("stock filters storage", () => {
	it("defaults do not count as a change", () => {
		assert.equal(differsFromDefaultStockFilters(getDefaultStockFilters(REFERENCE), REFERENCE), false);
	});

	it("round-trips the stock-only filters", () => {
		const filters = {
			...getDefaultStockFilters(REFERENCE),
			tracking: ["untracked" as const],
			quantityMin: 1,
			costMax: 30,
			lotStatus: ["noActiveLot" as const],
			movementStatus: ["idle" as const],
			orderByField: "valorEstoque" as const,
			orderByDirection: "desc" as const,
		};
		assert.equal(differsFromDefaultStockFilters(filters, REFERENCE), true);
		const restored = parseStoredStockFilters(JSON.stringify(serializeStockFilters(filters, REFERENCE)), REFERENCE);
		assert.deepEqual(restored.tracking, ["untracked"]);
		assert.equal(restored.quantityMin, 1);
		assert.equal(restored.costMax, 30);
		assert.deepEqual(restored.lotStatus, ["noActiveLot"]);
		assert.deepEqual(restored.movementStatus, ["idle"]);
		assert.equal(restored.orderByField, "valorEstoque");
		// Mês corrente volta como recorte relativo, não como datas congeladas.
		assert.equal(restored.statsPeriodAfter?.getTime(), getDefaultStockFilters(REFERENCE).statsPeriodAfter?.getTime());
	});

	it("drops an invalid field without losing the others", () => {
		const restored = parseStoredStockFilters(
			JSON.stringify({ filters: { tracking: ["nope"], lotStatus: ["expired"], orderByField: "vendasValorTotal" } }),
			REFERENCE,
		);
		assert.equal(restored.tracking, undefined);
		assert.equal(restored.orderByField, undefined);
		assert.deepEqual(restored.lotStatus, ["expired"]);
	});

	it("unreadable JSON opens the defaults", () => {
		assert.deepEqual(parseStoredStockFilters("{oops", REFERENCE), {});
	});
});
