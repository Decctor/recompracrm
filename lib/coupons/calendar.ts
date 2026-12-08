import { addDaysToKey, instantToDayKey, type TDayKey, weekdayOfKey } from "@/lib/seller-competitions/calendar";
import type { TCouponCalendarRule } from "@/schemas/coupons";
import type { TWeekdayEnum } from "@/schemas/enums";

/**
 * Calendário de uso do cupom (`coupons.condicaoCalendario`): em que dias, dentro da vigência, o
 * cupom vale. Puro e testado (`calendar.test.ts`).
 *
 * - Sem regras = todos os dias.
 * - Basta uma regra casar com o dia (semântica OU entre regras).
 * - O dia é sempre o dia local da operação (São Paulo), nunca o dia UTC: um pedido às 22h de quarta
 *   é quarta, não quinta. A conversão passa pelo calendário da operação, nunca pelo fuso do processo.
 * - Vale o instante em que o desconto é concedido (o pedido), não a data de entrega agendada.
 */

export type TCouponCalendar = TCouponCalendarRule[] | null | undefined;

/** Índice de `Date.getDay()` (0 = domingo) de cada valor do enum. */
const WEEKDAY_BY_INDEX: TWeekdayEnum[] = ["DOMINGO", "SEGUNDA", "TERCA", "QUARTA", "QUINTA", "SEXTA", "SABADO"];

/** Ordem de exibição: semana de segunda a domingo, como no varejo. */
export const COUPON_CALENDAR_WEEKDAYS_DISPLAY_ORDER: TWeekdayEnum[] = ["SEGUNDA", "TERCA", "QUARTA", "QUINTA", "SEXTA", "SABADO", "DOMINGO"];

export const COUPON_CALENDAR_WEEKDAY_LABELS: Record<TWeekdayEnum, { curto: string; singular: string; plural: string; masculino: boolean }> = {
	SEGUNDA: { curto: "SEG", singular: "segunda-feira", plural: "segundas", masculino: false },
	TERCA: { curto: "TER", singular: "terça-feira", plural: "terças", masculino: false },
	QUARTA: { curto: "QUA", singular: "quarta-feira", plural: "quartas", masculino: false },
	QUINTA: { curto: "QUI", singular: "quinta-feira", plural: "quintas", masculino: false },
	SEXTA: { curto: "SEX", singular: "sexta-feira", plural: "sextas", masculino: false },
	SABADO: { curto: "SÁB", singular: "sábado", plural: "sábados", masculino: true },
	DOMINGO: { curto: "DOM", singular: "domingo", plural: "domingos", masculino: true },
};

export const COUPON_CALENDAR_ORDINALS = [1, 2, 3, 4, -1] as const;
export type TCouponCalendarOrdinal = (typeof COUPON_CALENDAR_ORDINALS)[number];

const ORDINAL_LABELS: Record<TCouponCalendarOrdinal, { feminino: string; masculino: string; curto: string }> = {
	1: { feminino: "primeira", masculino: "primeiro", curto: "1ª" },
	2: { feminino: "segunda", masculino: "segundo", curto: "2ª" },
	3: { feminino: "terceira", masculino: "terceiro", curto: "3ª" },
	4: { feminino: "quarta", masculino: "quarto", curto: "4ª" },
	[-1]: { feminino: "última", masculino: "último", curto: "Última" },
};

export function getCouponCalendarOrdinalShortLabel(ordinal: TCouponCalendarOrdinal) {
	return ORDINAL_LABELS[ordinal].curto;
}

function daysInMonthOfKey(key: TDayKey): number {
	const [year, month] = key.split("-").map(Number);
	return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function dayOfMonthOfKey(key: TDayKey): number {
	return Number(key.slice(8, 10));
}

function ruleMatchesDay(rule: TCouponCalendarRule, key: TDayKey): boolean {
	switch (rule.tipo) {
		case "SEMANAL":
			return rule.diasSemana.includes(WEEKDAY_BY_INDEX[weekdayOfKey(key)]);
		case "MENSAL_DIA":
			// Literal: "dia 31" não acontece em meses de 30 dias, e a tela avisa isso.
			return rule.diasMes.includes(dayOfMonthOfKey(key));
		case "MENSAL_ORDINAL": {
			if (WEEKDAY_BY_INDEX[weekdayOfKey(key)] !== rule.diaSemana) return false;
			const day = dayOfMonthOfKey(key);
			if (rule.ordinal === -1) return day + 7 > daysInMonthOfKey(key);
			return Math.ceil(day / 7) === rule.ordinal;
		}
	}
}

/** O cupom vale neste dia local? Sem regras, vale todos os dias. */
export function couponCalendarMatchesDay(calendar: TCouponCalendar, key: TDayKey): boolean {
	if (!calendar || calendar.length === 0) return true;
	return calendar.some((rule) => ruleMatchesDay(rule, key));
}

/** O cupom vale neste instante, lido no dia local da operação? */
export function isCouponCalendarOpen(calendar: TCouponCalendar, now: Date): boolean {
	return couponCalendarMatchesDay(calendar, instantToDayKey(now));
}

/**
 * Os próximos `count` dias em que o cupom vale, a partir de `fromKey` (inclusive). A busca para em
 * um ano e meio: toda regra válida casa ao menos uma vez nesse intervalo (dia 31 casa em 7 meses do ano).
 */
export function listNextCouponCalendarDays(calendar: TCouponCalendar, fromKey: TDayKey, count: number): TDayKey[] {
	const days: TDayKey[] = [];
	let key = fromKey;
	for (let scanned = 0; scanned < 550 && days.length < count; scanned++) {
		if (couponCalendarMatchesDay(calendar, key)) days.push(key);
		key = addDaysToKey(key, 1);
	}
	return days;
}

function joinWithAnd(items: string[]): string {
	if (items.length <= 1) return items.join("");
	return `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
}

function describeWeekdays(weekdays: TWeekdayEnum[]): string {
	const ordered = COUPON_CALENDAR_WEEKDAYS_DISPLAY_ORDER.filter((weekday) => weekdays.includes(weekday));
	if (ordered.length === 7) return "todos os dias";

	// Três ou mais dias seguidos na semana de segunda a domingo viram intervalo: "de segunda a quarta".
	const indexes = ordered.map((weekday) => COUPON_CALENDAR_WEEKDAYS_DISPLAY_ORDER.indexOf(weekday));
	const isContiguous = indexes.every((index, position) => position === 0 || index === indexes[position - 1] + 1);
	if (ordered.length >= 3 && isContiguous) {
		const first = COUPON_CALENDAR_WEEKDAY_LABELS[ordered[0]].singular.replace("-feira", "");
		const last = COUPON_CALENDAR_WEEKDAY_LABELS[ordered[ordered.length - 1]].singular.replace("-feira", "");
		return `de ${first} a ${last}`;
	}

	// "às segundas e quartas", "aos sábados e domingos", "às sextas e aos sábados".
	const feminine = ordered.filter((weekday) => !COUPON_CALENDAR_WEEKDAY_LABELS[weekday].masculino);
	const masculine = ordered.filter((weekday) => COUPON_CALENDAR_WEEKDAY_LABELS[weekday].masculino);
	const parts: string[] = [];
	if (feminine.length > 0) parts.push(`às ${joinWithAnd(feminine.map((weekday) => COUPON_CALENDAR_WEEKDAY_LABELS[weekday].plural))}`);
	if (masculine.length > 0) parts.push(`aos ${joinWithAnd(masculine.map((weekday) => COUPON_CALENDAR_WEEKDAY_LABELS[weekday].plural))}`);
	return parts.join(" e ");
}

function describeRule(rule: TCouponCalendarRule): string {
	switch (rule.tipo) {
		case "SEMANAL":
			return describeWeekdays(rule.diasSemana);
		case "MENSAL_DIA": {
			const days = [...new Set(rule.diasMes)].sort((a, b) => a - b);
			return days.length === 1 ? `no dia ${days[0]} de cada mês` : `nos dias ${joinWithAnd(days.map(String))} de cada mês`;
		}
		case "MENSAL_ORDINAL": {
			const weekday = COUPON_CALENDAR_WEEKDAY_LABELS[rule.diaSemana];
			const ordinal = ORDINAL_LABELS[rule.ordinal];
			return weekday.masculino ? `no ${ordinal.masculino} ${weekday.singular} do mês` : `na ${ordinal.feminino} ${weekday.singular} do mês`;
		}
	}
}

/**
 * Os dias de uso em linguagem natural, para completar "Válido …" ("de segunda a quarta", "na
 * terceira quinta-feira do mês"). `null` quando o cupom vale todos os dias.
 */
export function describeCouponCalendar(calendar: TCouponCalendar): string | null {
	if (!calendar || calendar.length === 0) return null;
	const descriptions = [...new Set(calendar.map(describeRule))];
	if (descriptions.includes("todos os dias")) return null;
	return joinWithAnd(descriptions);
}

/** Frase pronta para o cliente: "Válido de segunda a quarta". `null` quando vale todos os dias. */
export function formatCouponCalendarLabel(calendar: TCouponCalendar): string | null {
	const description = describeCouponCalendar(calendar);
	return description ? `Válido ${description}` : null;
}

/**
 * Regra incompleta no rascunho da tela (uma regra semanal sem dia marcado). O Zod da rota recusa o
 * mesmo caso; aqui a mensagem chega na etapa que o resolve.
 */
export function getCouponCalendarDraftIssue(calendar: TCouponCalendar): string | null {
	for (const rule of calendar ?? []) {
		if (rule.tipo === "SEMANAL" && rule.diasSemana.length === 0) return "Marque pelo menos um dia da semana em cada regra de dias de uso.";
		if (rule.tipo === "MENSAL_DIA" && rule.diasMes.length === 0) return "Marque pelo menos um dia do mês em cada regra de dias de uso.";
	}
	return null;
}

/** Motivo de recusa do motor quando o dia não está no calendário do cupom. */
export function getCouponCalendarIssue(calendar: TCouponCalendar, now: Date): string | null {
	if (isCouponCalendarOpen(calendar, now)) return null;
	const description = describeCouponCalendar(calendar);
	return description ? `Cupom válido somente ${description}.` : null;
}
