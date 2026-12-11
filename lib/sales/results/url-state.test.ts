import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_COMPARISON_PRESET_ID } from "@/lib/period-presets";
import { createSerializer } from "nuqs";
import {
	NO_COMPARISON,
	resolveDefaultSalesResultsPeriod,
	resolveScopedSellersIds,
	salesResultsParsers,
	type TSalesResultsUrlState,
	toComparisonSelection,
	toComparisonUrlPatch,
	toSalesResultsUrlPatch,
	toSalesStatsQueryParams,
} from "./url-state";

const EMPTY_STATE: TSalesResultsUrlState = {
	after: null,
	before: null,
	sellersIds: [],
	integrationsIds: [],
	clientRFMTitles: [],
	excludedSalesIds: [],
	totalMin: null,
	totalMax: null,
	compare: null,
	compareAfter: null,
	compareBefore: null,
};

test("sem período na URL, o padrão é o mês até o fim do dia", () => {
	const period = resolveDefaultSalesResultsPeriod("2026-12-11");
	assert.equal(period.after.getDate(), 1);
	assert.equal(period.after.getMonth(), 11);
	assert.equal(period.after.getHours(), 0);
	assert.equal(period.before.getDate(), 11);
	assert.equal(period.before.getHours(), 23);
});

test("o período da URL vai às rotas como está", () => {
	const after = new Date("2026-12-07T03:00:00.000Z");
	const before = new Date("2026-12-10T02:59:59.999Z");
	const params = toSalesStatsQueryParams({ ...EMPTY_STATE, after, before }, { dayKey: "2026-12-11", scopeSellersIds: null });
	assert.deepEqual(params.period, { after: after.toISOString(), before: before.toISOString() });
});

test("sem escopo, vendedores vazios continuam vazios (todos)", () => {
	assert.deepEqual(resolveScopedSellersIds([], null), []);
	assert.deepEqual(resolveScopedSellersIds(["a"], null), ["a"]);
});

test("com escopo, 'todos' vira o escopo — as rotas recusam lista vazia de quem tem escopo", () => {
	assert.deepEqual(resolveScopedSellersIds([], ["a", "b"]), ["a", "b"]);
});

test("com escopo, um vendedor de fora (link de outra pessoa) sai do filtro", () => {
	assert.deepEqual(resolveScopedSellersIds(["a", "x"], ["a", "b"]), ["a"]);
	assert.deepEqual(resolveScopedSellersIds(["x"], ["a", "b"]), ["a", "b"]);
});

test("a atualização da linha de filtros só toca as chaves informadas", () => {
	assert.deepEqual(toSalesResultsUrlPatch({ sellersIds: ["a"] }), { sellersIds: ["a"] });
	assert.deepEqual(toSalesResultsUrlPatch({ total: {} }), { totalMin: null, totalMax: null });
	const patch = toSalesResultsUrlPatch({ period: { after: "2026-12-07T03:00:00.000Z", before: "2026-12-08T02:59:59.999Z" } });
	assert.equal(patch.after?.toISOString(), "2026-12-07T03:00:00.000Z");
	assert.equal(patch.before?.toISOString(), "2026-12-08T02:59:59.999Z");
});

test("a comparação padrão não ocupa a URL", () => {
	assert.deepEqual(toComparisonSelection(EMPTY_STATE, { allowNone: true }), { kind: "preset", presetId: DEFAULT_COMPARISON_PRESET_ID });
	assert.deepEqual(toComparisonUrlPatch({ kind: "preset", presetId: DEFAULT_COMPARISON_PRESET_ID }), {
		compare: null,
		compareAfter: null,
		compareBefore: null,
	});
});

test("'sem comparação' só vale na análise comercial; o comparativo cai na regra padrão", () => {
	const state = { ...EMPTY_STATE, ...toComparisonUrlPatch({ kind: "none" }) };
	assert.equal(state.compare, NO_COMPARISON);
	assert.deepEqual(toComparisonSelection(state, { allowNone: true }), { kind: "none" });
	assert.deepEqual(toComparisonSelection(state, { allowNone: false }), { kind: "preset", presetId: DEFAULT_COMPARISON_PRESET_ID });
});

test("recorte personalizado guarda as datas e vence a regra", () => {
	const after = new Date("2026-11-01T03:00:00.000Z");
	const before = new Date("2026-11-08T02:59:59.999Z");
	const state = { ...EMPTY_STATE, ...toComparisonUrlPatch({ kind: "custom", after, before }) };
	assert.deepEqual(toComparisonSelection(state, { allowNone: false }), { kind: "custom", after, before });
});

test("um link com filtros volta ao mesmo estado", () => {
	const serialize = createSerializer(salesResultsParsers);
	const url = serialize("/dashboard/sales/results", {
		after: new Date("2026-12-07T03:00:00.000Z"),
		before: new Date("2026-12-10T02:59:59.999Z"),
		sellersIds: ["a", "b"],
		compare: "previous-period",
		totalMin: 10,
	});
	const search = new URL(url, "https://app.local").searchParams;
	assert.equal(salesResultsParsers.after.parse(search.get("after") ?? "")?.toISOString(), "2026-12-07T03:00:00.000Z");
	assert.deepEqual(salesResultsParsers.sellersIds.parse(search.get("sellersIds") ?? ""), ["a", "b"]);
	assert.equal(salesResultsParsers.compare.parse(search.get("compare") ?? ""), "previous-period");
	assert.equal(salesResultsParsers.totalMin.parse(search.get("totalMin") ?? ""), 10);
});
