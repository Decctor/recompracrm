import dayjs from "dayjs";
import { parseAsBoolean, parseAsIsoDateTime } from "nuqs";

/**
 * Período com o mês corrente inteiro como padrão, como estado na URL (nuqs): painéis financeiros e
 * estatísticas do cashback. As chaves são as do input das rotas financeiras (`periodAfter`/
 * `periodBefore`), então lá o estado lido vira o input sem mapeamento.
 *
 * Nulo na URL até o usuário escolher; o padrão (o mês corrente inteiro) é resolvido na leitura, para
 * não congelar numa constante de módulo quando a tela fica aberta de um mês para o outro.
 */
export const monthPeriodParsers = {
	periodAfter: parseAsIsoDateTime,
	periodBefore: parseAsIsoDateTime,
};

export type TMonthPeriodUrlState = { periodAfter: Date | null; periodBefore: Date | null };
export type TMonthPeriod = { periodAfter: Date; periodBefore: Date };

/** O mês do dia `dayKey` ("YYYY-MM-DD") inteiro, na hora local do navegador. */
export function resolveDefaultMonthPeriod(dayKey: string): TMonthPeriod {
	const day = dayjs(dayKey);
	return { periodAfter: day.startOf("month").toDate(), periodBefore: day.endOf("month").toDate() };
}

export function resolveMonthPeriod(state: TMonthPeriodUrlState, dayKey: string): TMonthPeriod {
	const fallback = resolveDefaultMonthPeriod(dayKey);
	return { periodAfter: state.periodAfter ?? fallback.periodAfter, periodBefore: state.periodBefore ?? fallback.periodBefore };
}

/**
 * Seleção do calendário → atualização da URL. O calendário devolve a meia-noite dos dois extremos, e
 * as rotas usam `periodBefore` como está: 01/12 a 15/12 chegava como "até 15/12 00:00" e o dia 15
 * sumia do resumo e do DRE. Aqui o início abre e o fim fecha o dia. Só os extremos escolhidos mudam
 * (o primeiro clique do calendário traz só o início).
 */
export function toMonthPeriodUrlPatch(value: { after?: Date; before?: Date }): Partial<TMonthPeriodUrlState> {
	return {
		...(value.after ? { periodAfter: dayjs(value.after).startOf("day").toDate() } : {}),
		...(value.before ? { periodBefore: dayjs(value.before).endOf("day").toDate() } : {}),
	};
}

/**
 * Mesmo período, para telas em que limpar o filtro significa "todo o histórico" (estatísticas de um
 * cliente ou de um produto). Sem a marca `allTime`, limpar só apagaria as datas da URL e o padrão (o
 * mês) voltaria; com ela, a URL guarda a escolha de não ter período.
 */
export const clearableMonthPeriodParsers = {
	...monthPeriodParsers,
	allTime: parseAsBoolean,
};

export type TClearableMonthPeriodUrlState = TMonthPeriodUrlState & { allTime: boolean | null };
export type TClearableMonthPeriod = { periodAfter: Date | null; periodBefore: Date | null };

export function resolveClearableMonthPeriod(state: TClearableMonthPeriodUrlState, dayKey: string): TClearableMonthPeriod {
	if (state.allTime) return { periodAfter: null, periodBefore: null };
	return resolveMonthPeriod(state, dayKey);
}

/** Escolher datas desfaz o "todo o histórico"; limpar grava a marca e apaga as datas. */
export function toClearableMonthPeriodUrlPatch(value: { after?: Date; before?: Date } | null): Partial<TClearableMonthPeriodUrlState> {
	if (!value) return { periodAfter: null, periodBefore: null, allTime: true };
	return { ...toMonthPeriodUrlPatch(value), allTime: null };
}
