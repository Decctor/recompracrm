import {
	clearableMonthPeriodParsers,
	monthPeriodParsers,
	resolveClearableMonthPeriod,
	resolveMonthPeriod,
	toClearableMonthPeriodUrlPatch,
	toMonthPeriodUrlPatch,
} from "@/lib/period-url-state";
import dayjs from "dayjs";
import { useQueryStates } from "nuqs";
import { useCallback, useMemo } from "react";

/**
 * Período com o mês corrente como padrão, lido e escrito na URL (`lib/period-url-state.ts`).
 * `params` é memoizado sobre o estado do nuqs, que só muda quando a URL muda.
 */
export function useMonthPeriodUrlState() {
	const [urlState, setUrlState] = useQueryStates(monthPeriodParsers, { history: "replace" });
	// Muda na virada do dia: o período padrão (o mês corrente) acompanha uma tela que ficou aberta.
	const dayKey = dayjs().format("YYYY-MM-DD");
	const params = useMemo(() => resolveMonthPeriod(urlState, dayKey), [urlState, dayKey]);
	const updatePeriod = useCallback((value: { after?: Date; before?: Date }) => void setUrlState(toMonthPeriodUrlPatch(value)), [setUrlState]);
	return { params, updatePeriod };
}

/**
 * Como `useMonthPeriodUrlState`, mas limpar o filtro deixa a tela sem período (todo o histórico) em
 * vez de voltar ao mês. `updatePeriod(null)` limpa.
 */
export function useClearableMonthPeriodUrlState() {
	const [urlState, setUrlState] = useQueryStates(clearableMonthPeriodParsers, { history: "replace" });
	const dayKey = dayjs().format("YYYY-MM-DD");
	const params = useMemo(() => resolveClearableMonthPeriod(urlState, dayKey), [urlState, dayKey]);
	const updatePeriod = useCallback(
		(value: { after?: Date; before?: Date } | null) => void setUrlState(toClearableMonthPeriodUrlPatch(value)),
		[setUrlState],
	);
	return { params, updatePeriod };
}
