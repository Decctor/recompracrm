import { db, type DBTransaction } from "@/services/drizzle";
import { sellerCompetitionPeriods, sellerCompetitions, sellers } from "@/services/drizzle/schema";
import { and, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import createHttpError from "http-errors";
import { formatPeriodLabel, intervalsOverlap } from "./periods";

type TExecutor = typeof db | DBTransaction;

/** O nome da restrição de exclusão da migração 0181. */
export const ONE_ACTIVE_COMPETITION_CONSTRAINT = "seller_competitions_uma_vigente";

/** Até quantos dias para trás uma competição pode começar (para cobrir a semana em curso, não reescrever o trimestre). */
export const MAX_RETROACTIVE_START_DAYS = 31;

/**
 * Recusa um início mais antigo que `MAX_RETROACTIVE_START_DAYS`. Cada período passado de uma
 * competição publicada é apurado pela rotina na hora seguinte, sem mensagem a ninguém — e, com ERP,
 * vira uma conta a pagar por prêmio. Recuar o início um ano geraria ~52 rodadas e seus prêmios.
 *
 * Vale em toda escrita que pode levar um início antigo ao ar: criação, edição e publicação. Na
 * edição, manter (ou adiantar) o início já gravado passa: uma competição no ar há meses continua
 * editável; só não pode ser recuada para além do limite.
 */
export function assertRetroactiveStartAllowed({ dataInicio, now, currentStart = null }: { dataInicio: Date; now: Date; currentStart?: Date | null }) {
	if (dataInicio.getTime() >= now.getTime() - MAX_RETROACTIVE_START_DAYS * 86_400_000) return;
	if (currentStart && dataInicio.getTime() >= currentStart.getTime()) return;
	throw new createHttpError.BadRequest(`A competição pode começar no máximo ${MAX_RETROACTIVE_START_DAYS} dias atrás.`);
}

/**
 * A competição publicada que colidiria com o intervalo. A restrição do banco é quem garante; esta
 * checagem só existe para responder com uma mensagem que diga qual competição está no caminho.
 */
export async function findOverlappingPublishedCompetition({
	executor = db,
	organizacaoId,
	interval,
	excludeId,
}: {
	executor?: TExecutor;
	organizacaoId: string;
	interval: { dataInicio: Date; dataFim: Date | null };
	excludeId?: string | null;
}) {
	const published = await executor
		.select({ id: sellerCompetitions.id, titulo: sellerCompetitions.titulo, dataInicio: sellerCompetitions.dataInicio, dataFim: sellerCompetitions.dataFim })
		.from(sellerCompetitions)
		.where(
			and(
				eq(sellerCompetitions.organizacaoId, organizacaoId),
				isNotNull(sellerCompetitions.dataPublicacao),
				isNull(sellerCompetitions.dataCancelamento),
				excludeId ? ne(sellerCompetitions.id, excludeId) : undefined,
			),
		);
	return published.find((competition) => intervalsOverlap(competition, interval)) ?? null;
}

export function buildOverlapConflictMessage(competition: { titulo: string; dataInicio: Date; dataFim: Date | null }) {
	const until = competition.dataFim ? `até ${formatPeriodLabel({ inicio: competition.dataInicio, fim: competition.dataFim }).split(" a ").at(-1)}` : "sem data de fim";
	return `Já existe uma competição vigente nesse período: "${competition.titulo}" (${until}). Encerre-a antes do início desta ou escolha outras datas.`;
}

/** A violação da restrição de exclusão (23P01). O drizzle embrulha o erro do driver em `cause`. */
export function isOneActiveCompetitionViolation(error: unknown): boolean {
	let current: unknown = error;
	for (let depth = 0; current && depth < 4; depth++) {
		const candidate = current as { code?: unknown; constraint_name?: unknown; constraint?: unknown; cause?: unknown };
		if (candidate.code === "23P01") {
			return candidate.constraint_name === ONE_ACTIVE_COMPETITION_CONSTRAINT || candidate.constraint === ONE_ACTIVE_COMPETITION_CONSTRAINT;
		}
		current = candidate.cause;
	}
	return false;
}

/** Os vendedores escolhidos existem, são da organização e estão ativos. */
export async function assertParticipantsBelongToOrganization({
	executor = db,
	organizacaoId,
	participantIds,
}: {
	executor?: TExecutor;
	organizacaoId: string;
	participantIds: string[];
}) {
	const uniqueIds = [...new Set(participantIds)];
	if (uniqueIds.length === 0) throw new createHttpError.BadRequest("Escolha ao menos um vendedor para a competição.");
	const found = await executor
		.select({ id: sellers.id })
		.from(sellers)
		.where(and(eq(sellers.organizacaoId, organizacaoId), eq(sellers.ativo, true), inArray(sellers.id, uniqueIds)));
	if (found.length !== uniqueIds.length) throw new createHttpError.BadRequest("Há vendedores inativos ou de outra organização na seleção.");
	return uniqueIds;
}

/**
 * Edição depois de algum período apurado: o passado não muda. Início e recorrência ficam travados
 * (mudariam os períodos já apurados) e o fim não pode cair antes do último período apurado.
 */
export async function assertEditKeepsSettledPeriods({
	executor = db,
	competition,
	next,
}: {
	executor?: TExecutor;
	competition: { id: string; dataInicio: Date; recorrencia: string };
	next: { dataInicio: Date; dataFim: Date | null; recorrencia: string };
}) {
	const settled = await executor
		.select({ fim: sellerCompetitionPeriods.fim })
		.from(sellerCompetitionPeriods)
		.where(and(eq(sellerCompetitionPeriods.competicaoId, competition.id), isNotNull(sellerCompetitionPeriods.dataApuracao)));
	if (settled.length === 0) return;
	if (next.recorrencia !== competition.recorrencia || next.dataInicio.getTime() !== competition.dataInicio.getTime()) {
		throw new createHttpError.BadRequest("A competição já tem período apurado: o início e a recorrência não podem mais mudar.");
	}
	const lastSettledEnd = Math.max(...settled.map((period) => period.fim.getTime()));
	if (next.dataFim && next.dataFim.getTime() < lastSettledEnd) {
		throw new createHttpError.BadRequest("A data de fim não pode ser anterior ao último período já apurado.");
	}
}
