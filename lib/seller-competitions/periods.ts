import type { TSellerCompetitionRecurrenceEnum } from "@/schemas/enums";
import {
	addDaysToKey,
	addMonthsToKey,
	dayKeyToInstant,
	daysBetweenKeys,
	formatDayKeyShort,
	instantToDayKey,
	isValidDayKey,
	type TDayKey,
} from "./calendar";

/**
 * Períodos de uma competição. Uma competição recorrente é UMA regra que gera vários períodos —
 * nunca uma cópia da competição por semana. Todos os intervalos são `[inicio, fim)`, com as duas
 * pontas na meia-noite do fuso da operação.
 */

export type TCompetitionInterval = { inicio: Date; fim: Date };

/** Limite de segurança: uma competição semanal sem fim gera ~52 períodos por ano, nunca milhares de uma vez. */
const MAX_PERIODS_PER_BUILD = 400;

export type TResolveCompetitionBoundsResult = { ok: true; dataInicio: Date; dataFim: Date | null } | { ok: false; erro: string };

/** Converte os dias que a tela edita (último dia incluído) no intervalo gravado. */
export function resolveCompetitionBounds({
	recorrencia,
	startDay,
	lastDay,
}: {
	recorrencia: TSellerCompetitionRecurrenceEnum;
	startDay: TDayKey;
	lastDay: TDayKey | null | undefined;
}): TResolveCompetitionBoundsResult {
	if (!isValidDayKey(startDay)) return { ok: false, erro: "Data de início inválida." };
	if (lastDay && !isValidDayKey(lastDay)) return { ok: false, erro: "Data de fim inválida." };
	if (!lastDay && recorrencia === "NENHUMA") return { ok: false, erro: "Uma competição sem recorrência precisa de data de fim." };
	if (lastDay && daysBetweenKeys(startDay, lastDay) < 0) return { ok: false, erro: "A data de fim precisa ser igual ou posterior à de início." };
	return {
		ok: true,
		dataInicio: dayKeyToInstant(startDay),
		dataFim: lastDay ? dayKeyToInstant(addDaysToKey(lastDay, 1)) : null,
	};
}

/** O inverso: os dias que a tela mostra para um intervalo gravado. */
export function describeCompetitionBoundsAsDays({ dataInicio, dataFim }: { dataInicio: Date; dataFim: Date | null }) {
	return {
		startDay: instantToDayKey(dataInicio),
		lastDay: dataFim ? addDaysToKey(instantToDayKey(dataFim), -1) : null,
	};
}

/**
 * Períodos que já começaram até `until` (inclusive), cortados pelo fim da competição.
 * NENHUMA: um período só, o intervalo inteiro. SEMANAL: blocos de 7 dias a partir do início.
 * MENSAL: do dia de início ao mesmo dia do mês seguinte.
 */
export function buildCompetitionPeriods({
	recorrencia,
	dataInicio,
	dataFim,
	until,
}: {
	recorrencia: TSellerCompetitionRecurrenceEnum;
	dataInicio: Date;
	dataFim: Date | null;
	until: Date;
}): TCompetitionInterval[] {
	if (dataInicio > until) return [];
	if (recorrencia === "NENHUMA") return dataFim ? [{ inicio: dataInicio, fim: dataFim }] : [];

	const startKey = instantToDayKey(dataInicio);
	const periods: TCompetitionInterval[] = [];
	for (let index = 0; index < MAX_PERIODS_PER_BUILD; index++) {
		// Cada período sai da chave de início, não do anterior: somar mês a mês arrastaria o 31 para o 28.
		const periodStartKey = recorrencia === "SEMANAL" ? addDaysToKey(startKey, index * 7) : addMonthsToKey(startKey, index);
		const periodEndKey = recorrencia === "SEMANAL" ? addDaysToKey(startKey, (index + 1) * 7) : addMonthsToKey(startKey, index + 1);
		const inicio = dayKeyToInstant(periodStartKey);
		if (inicio > until) break;
		if (dataFim && inicio >= dataFim) break;
		const naturalEnd = dayKeyToInstant(periodEndKey);
		periods.push({ inicio, fim: dataFim && dataFim < naturalEnd ? dataFim : naturalEnd });
	}
	return periods;
}

/** O período que contém `at`, se a competição já tiver começado e ainda não acabado nesse instante. */
export function findPeriodContaining({
	recorrencia,
	dataInicio,
	dataFim,
	at,
}: {
	recorrencia: TSellerCompetitionRecurrenceEnum;
	dataInicio: Date;
	dataFim: Date | null;
	at: Date;
}): TCompetitionInterval | null {
	const periods = buildCompetitionPeriods({ recorrencia, dataInicio, dataFim, until: at });
	const last = periods.at(-1);
	return last && last.inicio <= at && at < last.fim ? last : null;
}

/**
 * Quando o período fechado é apurado sozinho: na `hora` local do dia em que ele termina (o fim é a
 * meia-noite do dia seguinte ao último dia). As integrações sincronizam vendas com algumas horas de
 * atraso; essa janela é a carência.
 */
export function resolveSettlementDueAt({ fim, hora }: { fim: Date; hora: number }): Date {
	return dayKeyToInstant(instantToDayKey(fim), hora);
}

export function getPeriodLengthDays({ inicio, fim }: TCompetitionInterval): number {
	return daysBetweenKeys(instantToDayKey(inicio), instantToDayKey(fim));
}

/** "01/12 a 07/12" — o último dia é o anterior ao fim exclusivo. */
export function formatPeriodLabel({ inicio, fim }: TCompetitionInterval): string {
	const startKey = instantToDayKey(inicio);
	const lastKey = addDaysToKey(instantToDayKey(fim), -1);
	return startKey === lastKey ? formatDayKeyShort(startKey) : `${formatDayKeyShort(startKey)} a ${formatDayKeyShort(lastKey)}`;
}

export type TSellerCompetitionLifecycle = "RASCUNHO" | "CANCELADA" | "AGENDADA" | "EM_ANDAMENTO" | "ENCERRADA";

/** Estado da competição, derivado das decisões gravadas e das datas. */
export function resolveCompetitionLifecycle(
	competition: { dataPublicacao: Date | null; dataCancelamento: Date | null; dataInicio: Date; dataFim: Date | null },
	now: Date = new Date(),
): TSellerCompetitionLifecycle {
	if (competition.dataCancelamento) return "CANCELADA";
	if (!competition.dataPublicacao) return "RASCUNHO";
	if (now < competition.dataInicio) return "AGENDADA";
	if (competition.dataFim && now >= competition.dataFim) return "ENCERRADA";
	return "EM_ANDAMENTO";
}

/** Dois intervalos `[a, b)` se sobrepõem? `null` no fim = sem fim. Mesma regra da restrição do banco. */
export function intervalsOverlap(a: { dataInicio: Date; dataFim: Date | null }, b: { dataInicio: Date; dataFim: Date | null }): boolean {
	const aEndsAfterBStarts = !a.dataFim || a.dataFim > b.dataInicio;
	const bEndsAfterAStarts = !b.dataFim || b.dataFim > a.dataInicio;
	return aEndsAfterBStarts && bEndsAfterAStarts;
}
