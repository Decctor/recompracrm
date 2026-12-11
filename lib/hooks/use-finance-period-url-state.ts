import { financePeriodParsers, resolveFinancePeriod, toFinancePeriodUrlPatch } from "@/lib/finances/analytics/url-state";
import dayjs from "dayjs";
import { useQueryStates } from "nuqs";
import { useCallback, useMemo } from "react";

/**
 * Período dos painéis financeiros lido e escrito na URL (`lib/finances/analytics/url-state.ts`).
 * `params` é memoizado sobre o estado do nuqs, que só muda quando a URL muda.
 */
export function useFinancePeriodUrlState() {
	const [urlState, setUrlState] = useQueryStates(financePeriodParsers, { history: "replace" });
	// Muda na virada do dia: o período padrão (o mês corrente) acompanha uma tela que ficou aberta.
	const dayKey = dayjs().format("YYYY-MM-DD");
	const params = useMemo(() => resolveFinancePeriod(urlState, dayKey), [urlState, dayKey]);
	const updatePeriod = useCallback((value: { after?: Date; before?: Date }) => void setUrlState(toFinancePeriodUrlPatch(value)), [setUrlState]);
	return { params, updatePeriod };
}
