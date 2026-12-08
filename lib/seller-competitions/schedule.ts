import type { TSellerCompetitionRankingDelivery } from "@/schemas/seller-competitions";
import { instantLocalHour, instantToDayKey, weekdayOfKey } from "./calendar";
import { getPeriodLengthDays, resolveSettlementDueAt, type TCompetitionInterval } from "./periods";

/**
 * O resultado só sai para os vendedores se a apuração aconteceu perto da hora prevista. Uma rotina
 * parada por dias ainda apura (o fato precisa existir), mas não manda "saiu o ranking" de semanas
 * atrás.
 */
export const RESULT_MESSAGE_MAX_DELAY_MS = 48 * 60 * 60 * 1000;

/** Período encerrado e já na hora de apurar: `envioRanking.hora` do dia em que ele termina. */
export function isPeriodDueForSettlement({ period, hora, now }: { period: TCompetitionInterval & { dataApuracao: Date | null }; hora: number; now: Date }) {
	if (period.dataApuracao) return false;
	if (now < period.fim) return false;
	return now >= resolveSettlementDueAt({ fim: period.fim, hora });
}

export function isResultMessageTimely({ period, hora, now }: { period: TCompetitionInterval; hora: number; now: Date }) {
	return now.getTime() - resolveSettlementDueAt({ fim: period.fim, hora }).getTime() <= RESULT_MESSAGE_MAX_DELAY_MS;
}

/**
 * A parcial semanal: só em períodos mais longos que uma semana (no semanal, o resultado já é a
 * mensagem da semana), no dia da semana e a partir da hora escolhidos. Nunca no primeiro dia —
 * ninguém vendeu ainda — nem no dia em que o período termina, que é o dia do resultado.
 *
 * Devolve o dia local que identifica o envio, ou null.
 */
export function resolvePartialDispatchDay({
	period,
	envioRanking,
	now,
}: {
	period: TCompetitionInterval & { dataApuracao: Date | null };
	envioRanking: TSellerCompetitionRankingDelivery;
	now: Date;
}): string | null {
	if (!envioRanking.ativo || period.dataApuracao) return null;
	if (getPeriodLengthDays(period) <= 7) return null;
	if (now < period.inicio || now >= period.fim) return null;
	const today = instantToDayKey(now);
	if (today === instantToDayKey(period.inicio)) return null;
	if (today === instantToDayKey(new Date(period.fim.getTime() - 1))) return null;
	if (weekdayOfKey(today) !== envioRanking.diaSemana) return null;
	if (instantLocalHour(now) < envioRanking.hora) return null;
	return today;
}
