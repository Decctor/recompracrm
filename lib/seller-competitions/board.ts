import { db } from "@/services/drizzle";
import { sellerCompetitionPeriods, type TSellerCompetitionEntity } from "@/services/drizzle/schema";
import { asc, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { describeCriterionRule, SELLER_COMPETITION_METRICS } from "./metrics";
import { countUnattributedSales } from "./metrics-query";
import { reconcileCompetitionPeriods } from "./period-sync";
import { describeCompetitionBoundsAsDays, formatPeriodLabel, resolveCompetitionLifecycle, resolveSettlementDueAt } from "./periods";
import { describePrizeCondition } from "./scoring";
import { computeLiveStandings, loadSettledStandings } from "./standings";
import { buildStandingsView, type TStandingsViewer } from "./visibility";

/**
 * O "placar" de uma competição: o ranking de um período, já filtrado para quem está vendo. É o
 * mesmo dado na tela do gestor, na visão do vendedor no app e na página aberta pelo link do
 * WhatsApp — só o `viewer` muda.
 */
export async function loadCompetitionBoard({
	competition,
	periodId,
	viewer,
	now = new Date(),
}: {
	competition: TSellerCompetitionEntity;
	periodId?: string | null;
	viewer: TStandingsViewer;
	now?: Date;
}) {
	// Sincroniza os períodos na leitura: a rotina é horária, e o período que começou há dez minutos
	// já tem que aparecer. É idempotente e só toca períodos não apurados.
	if (competition.dataPublicacao && !competition.dataCancelamento) await reconcileCompetitionPeriods({ competition, now });

	const periods = await db
		.select()
		.from(sellerCompetitionPeriods)
		.where(eq(sellerCompetitionPeriods.competicaoId, competition.id))
		.orderBy(asc(sellerCompetitionPeriods.inicio));

	const selected = periodId
		? periods.find((period) => period.id === periodId)
		: (periods.find((period) => period.inicio <= now && now < period.fim) ?? periods.at(-1));
	if (periodId && !selected) throw new createHttpError.NotFound("Período não encontrado.");

	const rows = selected
		? selected.dataApuracao
			? await loadSettledStandings({ periodId: selected.id })
			: await computeLiveStandings({ competition, period: selected })
		: [];

	const ranking = buildStandingsView({
		rows,
		viewer,
		exibicaoIdentidade: competition.exibicaoIdentidade,
		exibicaoValores: competition.exibicaoValores,
	});
	const rules = selected?.regras ?? { criterios: competition.criterios, premiacoes: competition.premiacoes };

	return {
		competicao: {
			id: competition.id,
			titulo: competition.titulo,
			descricao: competition.descricao,
			recorrencia: competition.recorrencia,
			periodo: describeCompetitionBoundsAsDays(competition),
			situacao: resolveCompetitionLifecycle(competition, now),
			exibicaoIdentidade: competition.exibicaoIdentidade,
			exibicaoValores: competition.exibicaoValores,
			criterios: rules.criterios.map((criterion) => ({
				...criterion,
				label: SELLER_COMPETITION_METRICS[criterion.metrica].label,
				regra: describeCriterionRule(criterion),
			})),
			premiacoes: rules.premiacoes.map((prize) => ({ ...prize, condicao: describePrizeCondition(prize) })),
		},
		periodos: periods.map((period) => ({
			id: period.id,
			inicio: period.inicio,
			fim: period.fim,
			rotulo: formatPeriodLabel(period),
			apurado: !!period.dataApuracao,
			emAndamento: period.inicio <= now && now < period.fim,
		})),
		periodo: selected
			? {
					id: selected.id,
					inicio: selected.inicio,
					fim: selected.fim,
					rotulo: formatPeriodLabel(selected),
					dataApuracao: selected.dataApuracao,
					emAndamento: selected.inicio <= now && now < selected.fim,
					apuracaoPrevista: selected.dataApuracao ? null : resolveSettlementDueAt({ fim: selected.fim, hora: competition.envioRanking.hora }),
				}
			: null,
		ranking,
		// Só o gestor corrige atribuição; o vendedor não precisa do número.
		vendasSemVendedor: viewer.tipo === "GESTOR" && selected ? await countUnattributedSales({ organizacaoId: competition.organizacaoId, period: selected }) : null,
	};
}
export type TCompetitionBoard = Awaited<ReturnType<typeof loadCompetitionBoard>>;

/** A competição a mostrar quando nenhuma foi escolhida: a vigente; senão a publicada mais recente; senão a mais recente. */
export async function resolveDefaultCompetition({ organizacaoId, now = new Date() }: { organizacaoId: string; now?: Date }) {
	const competitions = await db.query.sellerCompetitions.findMany({
		where: (fields, { eq: eqFilter }) => eqFilter(fields.organizacaoId, organizacaoId),
		orderBy: (fields, { desc }) => [desc(fields.dataInicio)],
		limit: 30,
	});
	return (
		competitions.find((competition) => resolveCompetitionLifecycle(competition, now) === "EM_ANDAMENTO") ??
		competitions.find((competition) => !!competition.dataPublicacao && !competition.dataCancelamento) ??
		competitions[0] ??
		null
	);
}
