import dayjs from "dayjs";
import { parseAsIsoDateTime } from "nuqs";

/**
 * Período dos painéis financeiros como estado na URL (nuqs). As chaves são as do input das rotas
 * (`periodAfter`/`periodBefore`), então o estado lido vira o input sem mapeamento.
 *
 * Nulo na URL até o usuário escolher; o padrão (o mês corrente inteiro) é resolvido na leitura, para
 * não congelar numa constante de módulo quando a tela fica aberta de um mês para o outro.
 */
export const financePeriodParsers = {
	periodAfter: parseAsIsoDateTime,
	periodBefore: parseAsIsoDateTime,
};

export type TFinancePeriodUrlState = { periodAfter: Date | null; periodBefore: Date | null };
export type TFinancePeriod = { periodAfter: Date; periodBefore: Date };

/** O mês do dia `dayKey` ("YYYY-MM-DD") inteiro, na hora local do navegador. */
export function resolveDefaultFinancePeriod(dayKey: string): TFinancePeriod {
	const day = dayjs(dayKey);
	return { periodAfter: day.startOf("month").toDate(), periodBefore: day.endOf("month").toDate() };
}

export function resolveFinancePeriod(state: TFinancePeriodUrlState, dayKey: string): TFinancePeriod {
	const fallback = resolveDefaultFinancePeriod(dayKey);
	return { periodAfter: state.periodAfter ?? fallback.periodAfter, periodBefore: state.periodBefore ?? fallback.periodBefore };
}

/**
 * Seleção do calendário → atualização da URL. O calendário devolve a meia-noite dos dois extremos, e
 * as rotas usam `periodBefore` como está: 01/12 a 15/12 chegava como "até 15/12 00:00" e o dia 15
 * sumia do resumo e do DRE. Aqui o início abre e o fim fecha o dia. Só os extremos escolhidos mudam
 * (o primeiro clique do calendário traz só o início).
 */
export function toFinancePeriodUrlPatch(value: { after?: Date; before?: Date }): Partial<TFinancePeriodUrlState> {
	return {
		...(value.after ? { periodAfter: dayjs(value.after).startOf("day").toDate() } : {}),
		...(value.before ? { periodBefore: dayjs(value.before).endOf("day").toDate() } : {}),
	};
}
