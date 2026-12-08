import { db, type DBTransaction } from "@/services/drizzle";
import { sellerCompetitionResults, sellers, type TSellerCompetitionEntity } from "@/services/drizzle/schema";
import type { TSellerCompetitionRulesSnapshot } from "@/schemas/seller-competitions";
import { asc, eq } from "drizzle-orm";
import { computeSellerMetricValues, loadCompetitionParticipants } from "./metrics-query";
import { computeScore, rankSellers, resolvePrizeAward } from "./scoring";
import type { TStandingRow } from "./visibility";

type TExecutor = typeof db | DBTransaction;

export type TCompetitionForStandings = Pick<TSellerCompetitionEntity, "id" | "organizacaoId" | "criterios" | "premiacoes" | "escopoParticipantes">;

/**
 * Ranking ao vivo de um período: recalculado das vendas a cada leitura, nunca guardado. O prêmio de
 * cada linha é o que ela levaria se o período terminasse agora.
 */
export async function computeLiveStandings({
	executor = db,
	competition,
	period,
	rules,
}: {
	executor?: TExecutor;
	competition: TCompetitionForStandings;
	period: { inicio: Date; fim: Date };
	/** Regras a aplicar; padrão: as atuais da competição. */
	rules?: TSellerCompetitionRulesSnapshot;
}): Promise<TStandingRow[]> {
	const criteria = rules?.criterios ?? competition.criterios;
	const prizes = rules?.premiacoes ?? competition.premiacoes;
	const participants = await loadCompetitionParticipants({
		executor,
		organizacaoId: competition.organizacaoId,
		competicaoId: competition.id,
		escopoParticipantes: competition.escopoParticipantes,
	});
	const valuesBySeller = await computeSellerMetricValues({
		executor,
		organizacaoId: competition.organizacaoId,
		criteria,
		period,
		sellerIds: participants.map((participant) => participant.vendedorId),
	});
	const ranked = rankSellers(
		participants.map((participant) => {
			const metricas = valuesBySeller.get(participant.vendedorId) ?? {};
			return {
				vendedorId: participant.vendedorId,
				nome: participant.nome,
				avatarUrl: participant.avatarUrl,
				pontuacao: computeScore({ criteria, values: metricas }),
				metricas,
			};
		}),
	);
	return ranked.map((row) => {
		const award = resolvePrizeAward({ posicao: row.posicao, pontuacao: row.pontuacao, prizes });
		return { ...row, premiacaoDescricao: award?.descricao ?? null, premiacaoValor: award?.valor ?? null };
	});
}

/** Ranking congelado de um período apurado, na ordem e com as posições gravadas. */
export async function loadSettledStandings({ executor = db, periodId }: { executor?: TExecutor; periodId: string }): Promise<TStandingRow[]> {
	const rows = await executor
		.select({
			vendedorId: sellerCompetitionResults.vendedorId,
			nome: sellers.nome,
			avatarUrl: sellers.avatarUrl,
			posicao: sellerCompetitionResults.posicao,
			pontuacao: sellerCompetitionResults.pontuacao,
			metricas: sellerCompetitionResults.metricas,
			premiacaoDescricao: sellerCompetitionResults.premiacaoDescricao,
			premiacaoValor: sellerCompetitionResults.premiacaoValor,
		})
		.from(sellerCompetitionResults)
		.innerJoin(sellers, eq(sellers.id, sellerCompetitionResults.vendedorId))
		.where(eq(sellerCompetitionResults.periodoId, periodId))
		.orderBy(asc(sellerCompetitionResults.posicao), asc(sellers.nome));

	return rows.map((row, index) => {
		const nextHigher = rows.slice(0, index).findLast((candidate) => candidate.pontuacao > row.pontuacao);
		return {
			...row,
			pontosParaProxima: nextHigher ? Math.round((nextHigher.pontuacao - row.pontuacao) * 100) / 100 : null,
		};
	});
}
