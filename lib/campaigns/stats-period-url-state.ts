import dayjs from "dayjs";
import { parseAsIsoDateTime } from "nuqs";
import { CAMPAIGN_STATS_PERIOD_PRESETS, type TStatsPeriod } from "./stats-period";

/**
 * Período das telas de estatística que usam os atalhos de `stats-period.ts` (campanhas, detalhe da
 * campanha, produção) como estado na URL. As chaves são as do `TStatsPeriod`.
 *
 * Nulo na URL até o usuário escolher; o padrão (o primeiro atalho, "este mês") é resolvido na leitura,
 * para não congelar quando a tela fica aberta de um mês para o outro.
 */
export const statsPeriodParsers = {
	startDate: parseAsIsoDateTime,
	endDate: parseAsIsoDateTime,
};

export type TStatsPeriodUrlState = { startDate: Date | null; endDate: Date | null };

/** `reference` é o "hoje" da tela (o dia corrente, em hora local). */
export function resolveStatsPeriod(state: TStatsPeriodUrlState, reference: Date): TStatsPeriod {
	if (state.startDate && state.endDate) return { startDate: state.startDate, endDate: state.endDate };
	return CAMPAIGN_STATS_PERIOD_PRESETS[0].getValue(reference);
}

/**
 * Período escolhido → atualização da URL. O calendário devolve a meia-noite dos extremos; aqui o início
 * abre e o fim fecha o dia, para o último dia escolhido entrar inteiro.
 */
export function toStatsPeriodUrlPatch(period: TStatsPeriod): TStatsPeriodUrlState {
	return { startDate: dayjs(period.startDate).startOf("day").toDate(), endDate: dayjs(period.endDate).endOf("day").toDate() };
}
