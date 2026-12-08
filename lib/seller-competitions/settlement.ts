import { db } from "@/services/drizzle";
import { sellerCompetitionPeriods, sellerCompetitionResults } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { formatPeriodLabel } from "./periods";
import { registerPrizeAccountingEntry } from "./prize-accounting";
import { computeLiveStandings } from "./standings";

export type TSettlePeriodResult =
	| { settled: true; periodId: string; competitionId: string; resultsCount: number; prizesRegisteredInFinance: number }
	| { settled: false; periodId: string; competitionId: string; reason: "JA_APURADO" };

/**
 * Apura um período encerrado: congela pontuação, posição, métricas e prêmio de cada vendedor e as
 * regras que valeram. É uma vez só — não existe apuração refeita. Um prêmio errado se corrige
 * cancelando a transação no financeiro.
 *
 * Prêmio em dinheiro numa organização com ERP vira conta a pagar na mesma transação
 * (`registerPrizeAccountingEntry`); sem ERP, ou prêmio sem valor, fica descritivo e o gestor marca
 * a entrega.
 *
 * Empate em posição premiada: os empatados recebem o prêmio da posição cada um. A regra é
 * automática de propósito — a apuração roda sozinha — e o gestor pode cancelar a transação de um
 * prêmio que não pretende pagar.
 */
export async function settleCompetitionPeriod({
	organizacaoId,
	periodId,
	authorId,
	now = new Date(),
}: {
	organizacaoId: string;
	periodId: string;
	/** null = rotina automática. */
	authorId: string | null;
	now?: Date;
}): Promise<TSettlePeriodResult> {
	return db.transaction(async (tx) => {
		// Serializa apurações concorrentes (cron e botão "apurar agora") do mesmo período.
		const [period] = await tx
			.select()
			.from(sellerCompetitionPeriods)
			.where(and(eq(sellerCompetitionPeriods.id, periodId), eq(sellerCompetitionPeriods.organizacaoId, organizacaoId)))
			.for("update");
		if (!period) throw new createHttpError.NotFound("Período da competição não encontrado.");
		if (period.dataApuracao) return { settled: false, periodId, competitionId: period.competicaoId, reason: "JA_APURADO" };
		if (period.fim > now) throw new createHttpError.BadRequest("O período ainda não terminou.");

		const competition = await tx.query.sellerCompetitions.findFirst({
			where: (fields, { and: andFilter, eq: eqFilter }) => andFilter(eqFilter(fields.id, period.competicaoId), eqFilter(fields.organizacaoId, organizacaoId)),
		});
		if (!competition) throw new createHttpError.NotFound("Competição não encontrada.");
		if (competition.dataCancelamento) throw new createHttpError.BadRequest("A competição foi cancelada.");

		const organization = await tx.query.organizations.findFirst({
			where: (fields, { eq: eqFilter }) => eqFilter(fields.id, organizacaoId),
			columns: { configuracao: true },
		});
		if (!organization) throw new createHttpError.NotFound("Organização não encontrada.");
		const hasErp = organization.configuracao.recursos.erp.acesso;
		// Configs antigas podem não trazer o bloco de pagamentos inteiro.
		const defaultFinancialAccountId = organization.configuracao.defaults?.pagamentos?.metodos?.PIX?.contaFinanceiraPadraoId ?? null;

		const rules = { criterios: competition.criterios, premiacoes: competition.premiacoes };
		const standings = await computeLiveStandings({ executor: tx, competition, period, rules });
		const periodLabel = formatPeriodLabel(period);

		let prizesRegisteredInFinance = 0;
		for (const row of standings) {
			const [result] = await tx
				.insert(sellerCompetitionResults)
				.values({
					organizacaoId,
					periodoId: period.id,
					vendedorId: row.vendedorId,
					pontuacao: row.pontuacao,
					posicao: row.posicao,
					metricas: row.metricas,
					premiacaoDescricao: row.premiacaoDescricao ?? null,
					premiacaoValor: row.premiacaoValor ?? null,
				})
				.returning({ id: sellerCompetitionResults.id });
			if (!result) throw new createHttpError.InternalServerError("Erro ao gravar o resultado da competição.");

			if (hasErp && row.premiacaoValor && row.premiacaoValor > 0) {
				const { lancamentoContabilId } = await registerPrizeAccountingEntry({
					trx: tx,
					organizationId: organizacaoId,
					authorId,
					resultId: result.id,
					competitionTitle: competition.titulo,
					sellerName: row.nome,
					periodLabel,
					value: row.premiacaoValor,
					// Competência = último instante do período: a despesa pertence a ele, não ao dia da apuração.
					competenceDate: new Date(period.fim.getTime() - 1),
					settledAt: now,
					defaultFinancialAccountId,
				});
				await tx.update(sellerCompetitionResults).set({ lancamentoContabilId }).where(eq(sellerCompetitionResults.id, result.id));
				prizesRegisteredInFinance++;
			}
		}

		await tx
			.update(sellerCompetitionPeriods)
			.set({ dataApuracao: now, apuracaoAutorId: authorId, regras: rules })
			.where(eq(sellerCompetitionPeriods.id, period.id));

		return { settled: true, periodId: period.id, competitionId: competition.id, resultsCount: standings.length, prizesRegisteredInFinance };
	});
}
