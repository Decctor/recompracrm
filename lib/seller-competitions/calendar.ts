import { OPERATION_TIMEZONE } from "@/lib/operation-timezone";

/**
 * Calendário da operação para as competições. Um período de competição é feito de **dias locais**
 * (a semana de segunda a domingo em São Paulo), e o banco guarda instantes UTC. Tudo que cruza essa
 * fronteira passa por aqui — nunca por `dayjs().startOf("day")`, que usa o fuso do processo (UTC no
 * Vercel) e deslocaria a virada do dia em três horas.
 *
 * Um "dia" é a chave `YYYY-MM-DD`. Aritmética de dias é feita na chave (calendário puro, sem fuso);
 * só a conversão para instante consulta o fuso.
 */

export type TDayKey = string;

const PARTS_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
function getPartsFormatter(timeZone: string) {
	let formatter = PARTS_FORMATTERS.get(timeZone);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat("en-US", {
			timeZone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
			hourCycle: "h23",
		});
		PARTS_FORMATTERS.set(timeZone, formatter);
	}
	return formatter;
}

function getZonedParts(instant: Date, timeZone: string) {
	const parts: Record<string, string> = {};
	for (const part of getPartsFormatter(timeZone).formatToParts(instant)) parts[part.type] = part.value;
	return {
		year: Number(parts.year),
		month: Number(parts.month),
		day: Number(parts.day),
		hour: Number(parts.hour),
		minute: Number(parts.minute),
		second: Number(parts.second),
	};
}

/** Diferença (ms) entre o relógio local do fuso e o UTC naquele instante. São Paulo: -3 h. */
function getTimeZoneOffsetMs(instant: Date, timeZone: string) {
	const parts = getZonedParts(instant, timeZone);
	const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
	return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

function parseDayKey(key: TDayKey) {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
	if (!match) throw new Error(`Dia inválido: ${key}`);
	return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function formatDayKey(year: number, month: number, day: number): TDayKey {
	return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isValidDayKey(key: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
	const { year, month, day } = parseDayKey(key);
	const date = new Date(Date.UTC(year, month - 1, day));
	return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** O instante UTC em que o dia local começa (ou a `hour` local daquele dia). */
export function dayKeyToInstant(key: TDayKey, hour = 0, timeZone: string = OPERATION_TIMEZONE): Date {
	const { year, month, day } = parseDayKey(key);
	const wallClockAsUtc = Date.UTC(year, month - 1, day, hour);
	// Duas passadas: a segunda corrige o caso em que o deslocamento muda entre o palpite e o resultado (horário de verão).
	const firstGuess = wallClockAsUtc - getTimeZoneOffsetMs(new Date(wallClockAsUtc), timeZone);
	return new Date(wallClockAsUtc - getTimeZoneOffsetMs(new Date(firstGuess), timeZone));
}

/** O dia local de um instante. */
export function instantToDayKey(instant: Date, timeZone: string = OPERATION_TIMEZONE): TDayKey {
	const parts = getZonedParts(instant, timeZone);
	return formatDayKey(parts.year, parts.month, parts.day);
}

/** A hora local (0–23) de um instante. */
export function instantLocalHour(instant: Date, timeZone: string = OPERATION_TIMEZONE): number {
	return getZonedParts(instant, timeZone).hour;
}

export function addDaysToKey(key: TDayKey, days: number): TDayKey {
	const { year, month, day } = parseDayKey(key);
	const date = new Date(Date.UTC(year, month - 1, day + days));
	return formatDayKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Soma meses mantendo o dia; quando o mês não tem o dia (31 → fevereiro), cai no último dia dele. */
export function addMonthsToKey(key: TDayKey, months: number): TDayKey {
	const { year, month, day } = parseDayKey(key);
	const firstOfTarget = new Date(Date.UTC(year, month - 1 + months, 1));
	const lastDayOfTarget = new Date(Date.UTC(firstOfTarget.getUTCFullYear(), firstOfTarget.getUTCMonth() + 1, 0)).getUTCDate();
	return formatDayKey(firstOfTarget.getUTCFullYear(), firstOfTarget.getUTCMonth() + 1, Math.min(day, lastDayOfTarget));
}

/** 0 = domingo … 6 = sábado. Dia da semana é propriedade do calendário, não do fuso. */
export function weekdayOfKey(key: TDayKey): number {
	const { year, month, day } = parseDayKey(key);
	return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Número de dias de `fromKey` até `toKey` (negativo se `toKey` vem antes). */
export function daysBetweenKeys(fromKey: TDayKey, toKey: TDayKey): number {
	const from = parseDayKey(fromKey);
	const to = parseDayKey(toKey);
	return Math.round((Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / 86_400_000);
}

/** A segunda-feira da semana do dia (semana de segunda a domingo, como no varejo). */
export function mondayOfWeekKey(key: TDayKey): TDayKey {
	const weekday = weekdayOfKey(key);
	return addDaysToKey(key, weekday === 0 ? -6 : 1 - weekday);
}

export function firstDayOfMonthKey(key: TDayKey): TDayKey {
	const { year, month } = parseDayKey(key);
	return formatDayKey(year, month, 1);
}

const DAY_LABEL_FORMATTER = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });

/** "01/12" — rótulo curto de um dia, para mensagens e cabeçalhos. */
export function formatDayKeyShort(key: TDayKey): string {
	const { year, month, day } = parseDayKey(key);
	return DAY_LABEL_FORMATTER.format(new Date(Date.UTC(year, month - 1, day)));
}
