import type { TStatsPeriod } from "@/lib/campaigns/stats-period";
import { resolveStatsPeriod, statsPeriodParsers, toStatsPeriodUrlPatch } from "@/lib/campaigns/stats-period-url-state";
import dayjs from "dayjs";
import { useQueryStates } from "nuqs";
import { useCallback, useMemo } from "react";

/**
 * Período das telas de estatística (campanhas, detalhe da campanha, produção) lido e escrito na URL
 * (`lib/campaigns/stats-period-url-state.ts`). `period` é memoizado sobre o estado do nuqs, que só
 * muda quando a URL muda.
 */
export function useStatsPeriodUrlState() {
	const [urlState, setUrlState] = useQueryStates(statsPeriodParsers, { history: "replace" });
	// Muda na virada do dia: o período padrão acompanha uma tela que ficou aberta.
	const dayKey = dayjs().format("YYYY-MM-DD");
	const period = useMemo(() => resolveStatsPeriod(urlState, dayjs(dayKey).toDate()), [urlState, dayKey]);
	const setPeriod = useCallback((next: TStatsPeriod) => void setUrlState(toStatsPeriodUrlPatch(next)), [setUrlState]);
	return { period, setPeriod };
}
