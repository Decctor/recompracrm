import type { TComparisonSelection } from "@/lib/period-presets";
import {
	salesResultsParsers,
	toComparisonSelection,
	toComparisonUrlPatch,
	toSalesResultsUrlPatch,
	toSalesStatsQueryParams,
} from "@/lib/sales/results/url-state";
import type { TSaleStatsGeneralQueryParams } from "@/schemas/query-params-utils";
import dayjs from "dayjs";
import { useQueryStates } from "nuqs";
import { useCallback, useMemo } from "react";

/**
 * Filtros de Vendas › Resultados lidos e escritos na URL (`lib/sales/results/url-state.ts`).
 *
 * Os objetos devolvidos são memoizados sobre o estado do nuqs, que só muda quando a URL muda: os
 * blocos da análise comercial sincronizam cópias locais a cada nova referência, e um objeto novo a
 * cada render fecharia o detalhamento aberto e refaria as consultas.
 */
export function useSalesResultsUrlState({ scopeSellersIds, allowNoComparison }: { scopeSellersIds: string[] | null; allowNoComparison: boolean }) {
	const [state, setState] = useQueryStates(salesResultsParsers, { history: "replace" });
	// Muda na virada do dia: o período padrão (mês até hoje) acompanha uma tela que ficou aberta.
	const dayKey = dayjs().format("YYYY-MM-DD");

	const queryParams = useMemo(() => toSalesStatsQueryParams(state, { dayKey, scopeSellersIds }), [state, dayKey, scopeSellersIds]);
	const base = useMemo(() => ({ after: new Date(queryParams.period.after), before: new Date(queryParams.period.before) }), [queryParams]);
	const comparisonSelection = useMemo(() => toComparisonSelection(state, { allowNone: allowNoComparison }), [state, allowNoComparison]);

	const updateQueryParams = useCallback((next: Partial<TSaleStatsGeneralQueryParams>) => void setState(toSalesResultsUrlPatch(next)), [setState]);
	const updateComparison = useCallback((next: TComparisonSelection) => void setState(toComparisonUrlPatch(next)), [setState]);

	return { queryParams, updateQueryParams, base, comparisonSelection, updateComparison };
}
