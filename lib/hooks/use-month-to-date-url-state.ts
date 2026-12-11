import dayjs from "dayjs";
import { parseAsIsoDateTime, useQueryStates } from "nuqs";
import { useCallback, useMemo } from "react";

const monthToDateParsers = {
	startDate: parseAsIsoDateTime,
	endDate: parseAsIsoDateTime,
};

/**
 * Período das estatísticas de atendimento (Conversas › Estatísticas e o desempenho do agente de IA)
 * na URL (`?startDate=&endDate=`): o recorte vai num link e sobrevive ao recarregar. Sem período na
 * URL vale o mês até hoje, resolvido na leitura para acompanhar uma tela que ficou aberta.
 */
export function useMonthToDateUrlState() {
	const [urlState, setUrlState] = useQueryStates(monthToDateParsers, { history: "replace" });
	// Muda na virada do dia: o padrão acompanha uma tela que ficou aberta.
	const dayKey = dayjs().format("YYYY-MM-DD");
	const period = useMemo(
		() =>
			urlState.startDate && urlState.endDate
				? { startDate: urlState.startDate, endDate: urlState.endDate }
				: { startDate: dayjs(dayKey).startOf("month").toDate(), endDate: dayjs(dayKey).endOf("day").toDate() },
		[urlState.startDate, urlState.endDate, dayKey],
	);
	// O calendário devolve a meia-noite dos extremos e as rotas usam o fim como chega: sem fechar o
	// dia, o último dia escolhido ficava de fora, e um dia só virava um intervalo vazio.
	const setPeriod = useCallback(
		(next: { startDate: Date; endDate: Date }) =>
			void setUrlState({ startDate: dayjs(next.startDate).startOf("day").toDate(), endDate: dayjs(next.endDate).endOf("day").toDate() }),
		[setUrlState],
	);
	return { period, setPeriod };
}
