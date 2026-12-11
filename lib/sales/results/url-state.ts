import { COMPARISON_PRESET_IDS, DEFAULT_COMPARISON_PRESET_ID, type TComparisonPresetId, type TComparisonSelection } from "@/lib/period-presets";
import type { TSaleStatsGeneralQueryParams } from "@/schemas/query-params-utils";
import dayjs from "dayjs";
import { parseAsArrayOf, parseAsFloat, parseAsIsoDateTime, parseAsString, parseAsStringLiteral } from "nuqs";

/** Valor de `compare` para "sem comparação" — só a análise comercial oferece. */
export const NO_COMPARISON = "nenhuma" as const;

/**
 * Filtros de Vendas › Resultados como estado na URL (nuqs), compartilhados pela análise comercial e
 * pelo comparativo: as duas abas mostram o mesmo recorte, e trocar de aba mantém o filtro. As chaves
 * de período e vendedores são as mesmas da visão operacional.
 *
 * O período fica nulo na URL até o usuário escolher um; o padrão (mês até hoje) é resolvido na
 * leitura, para não congelar numa constante de módulo quando a tela fica aberta de um dia para o
 * outro.
 */
export const salesResultsParsers = {
	after: parseAsIsoDateTime,
	before: parseAsIsoDateTime,
	sellersIds: parseAsArrayOf(parseAsString).withDefault([]),
	integrationsIds: parseAsArrayOf(parseAsString).withDefault([]),
	clientRFMTitles: parseAsArrayOf(parseAsString).withDefault([]),
	excludedSalesIds: parseAsArrayOf(parseAsString).withDefault([]),
	totalMin: parseAsFloat,
	totalMax: parseAsFloat,
	/** Regra de comparação; nula = a regra padrão. Uma regra acompanha o período base. */
	compare: parseAsStringLiteral([...COMPARISON_PRESET_IDS, NO_COMPARISON]),
	/** Recorte de comparação personalizado: o único que fixa datas. */
	compareAfter: parseAsIsoDateTime,
	compareBefore: parseAsIsoDateTime,
};

export type TSalesResultsUrlState = {
	after: Date | null;
	before: Date | null;
	sellersIds: string[];
	integrationsIds: string[];
	clientRFMTitles: string[];
	excludedSalesIds: string[];
	totalMin: number | null;
	totalMax: number | null;
	compare: TComparisonPresetId | typeof NO_COMPARISON | null;
	compareAfter: Date | null;
	compareBefore: Date | null;
};

/** Mês até o fim do dia `dayKey` ("YYYY-MM-DD"), na hora local do navegador. */
export function resolveDefaultSalesResultsPeriod(dayKey: string) {
	const day = dayjs(dayKey);
	return { after: day.startOf("month").toDate(), before: day.endOf("day").toDate() };
}

/**
 * Vendedores que a consulta pode pedir. As rotas da análise comercial recusam (401) um membro com
 * escopo de resultados que peça "todos" (lista vazia) ou alguém fora do escopo. Na URL, vazio
 * continua significando "todos que posso ver"; aqui isso vira o escopo inteiro.
 */
export function resolveScopedSellersIds(sellersIds: string[], scopeSellersIds: string[] | null) {
	if (!scopeSellersIds) return sellersIds;
	const withinScope = sellersIds.filter((id) => scopeSellersIds.includes(id));
	return withinScope.length > 0 ? withinScope : scopeSellersIds;
}

/** Estado da URL → filtros das rotas de estatísticas de vendas. */
export function toSalesStatsQueryParams(
	state: TSalesResultsUrlState,
	{ dayKey, scopeSellersIds }: { dayKey: string; scopeSellersIds: string[] | null },
): TSaleStatsGeneralQueryParams {
	const fallback = resolveDefaultSalesResultsPeriod(dayKey);
	return {
		period: { after: (state.after ?? fallback.after).toISOString(), before: (state.before ?? fallback.before).toISOString() },
		total: { min: state.totalMin, max: state.totalMax },
		sellersIds: resolveScopedSellersIds(state.sellersIds, scopeSellersIds),
		integrationsIds: state.integrationsIds,
		clientRFMTitles: state.clientRFMTitles,
		excludedSalesIds: state.excludedSalesIds,
	};
}

/** Mudança vinda da linha de filtros → atualização da URL. Só as chaves informadas mudam. */
export function toSalesResultsUrlPatch(next: Partial<TSaleStatsGeneralQueryParams>): Partial<TSalesResultsUrlState> {
	return {
		...(next.period ? { after: new Date(next.period.after), before: new Date(next.period.before) } : {}),
		...(next.total ? { totalMin: next.total.min ?? null, totalMax: next.total.max ?? null } : {}),
		...(next.sellersIds ? { sellersIds: next.sellersIds } : {}),
		...(next.integrationsIds ? { integrationsIds: next.integrationsIds } : {}),
		...(next.clientRFMTitles ? { clientRFMTitles: next.clientRFMTitles } : {}),
		...(next.excludedSalesIds ? { excludedSalesIds: next.excludedSalesIds } : {}),
	};
}

/**
 * O que comparar, lido da URL. O comparativo existe para comparar: lá "sem comparação" (vinda da aba
 * comercial pela URL compartilhada) cai na regra padrão.
 */
export function toComparisonSelection(
	state: Pick<TSalesResultsUrlState, "compare" | "compareAfter" | "compareBefore">,
	{ allowNone }: { allowNone: boolean },
): TComparisonSelection {
	if (state.compareAfter && state.compareBefore) return { kind: "custom", after: state.compareAfter, before: state.compareBefore };
	if (state.compare === NO_COMPARISON) return allowNone ? { kind: "none" } : { kind: "preset", presetId: DEFAULT_COMPARISON_PRESET_ID };
	return { kind: "preset", presetId: state.compare ?? DEFAULT_COMPARISON_PRESET_ID };
}

/** Seleção de comparação → atualização da URL. A regra padrão não ocupa a URL. */
export function toComparisonUrlPatch(selection: TComparisonSelection): Pick<TSalesResultsUrlState, "compare" | "compareAfter" | "compareBefore"> {
	if (selection.kind === "custom") return { compare: null, compareAfter: selection.after, compareBefore: selection.before };
	if (selection.kind === "none") return { compare: NO_COMPARISON, compareAfter: null, compareBefore: null };
	return { compare: selection.presetId === DEFAULT_COMPARISON_PRESET_ID ? null : selection.presetId, compareAfter: null, compareBefore: null };
}
