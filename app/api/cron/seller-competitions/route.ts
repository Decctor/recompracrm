import { appApiHandler } from "@/lib/app-api";
import { assertCronAuthorized } from "@/lib/cron/assert-cron-authorized";
import { hasPartialBeenSent, sendCompetitionPartialMessages, sendCompetitionResultMessages } from "@/lib/seller-competitions/notifications";
import { reconcileCompetitionPeriods } from "@/lib/seller-competitions/period-sync";
import { isPeriodDueForSettlement, isResultMessageTimely, resolvePartialDispatchDay } from "@/lib/seller-competitions/schedule";
import { settleCompetitionPeriod } from "@/lib/seller-competitions/settlement";
import { db } from "@/services/drizzle";
import { sellerCompetitionPeriods, sellerCompetitions } from "@/services/drizzle/schema";
import { and, asc, eq, gt, isNotNull, isNull, or } from "drizzle-orm";
import { type NextRequest, NextResponse } from "next/server";

/**
 * Rotina horária das competições de vendedores:
 * 1. sincroniza os períodos de cada competição publicada;
 * 2. apura o período encerrado quando chega a hora (`envioRanking.hora` do dia em que ele termina)
 *    e manda o resultado aos vendedores;
 * 3. nas competições com período maior que uma semana, manda a parcial no dia e hora escolhidos.
 *
 * Tudo idempotente: a apuração trava o período e não se refaz; cada mensagem é reivindicada numa
 * linha única antes de sair. Rodar duas vezes na mesma hora não duplica nada.
 */

const TIME_BUDGET_MS = 240_000;
/** Competições encerradas há mais que isso já tiveram todas as chances de apurar. */
const ENDED_LOOKBACK_MS = 35 * 24 * 60 * 60 * 1000;

async function runSellerCompetitionsRoute(request: NextRequest) {
	assertCronAuthorized(request);
	const startedAt = Date.now();
	const now = new Date();

	const competitions = await db
		.select()
		.from(sellerCompetitions)
		.where(
			and(
				isNotNull(sellerCompetitions.dataPublicacao),
				isNull(sellerCompetitions.dataCancelamento),
				or(isNull(sellerCompetitions.dataFim), gt(sellerCompetitions.dataFim, new Date(now.getTime() - ENDED_LOOKBACK_MS))),
			),
		)
		.orderBy(asc(sellerCompetitions.dataInicio));

	const summary = { competicoes: 0, apurados: 0, resultadosEnviados: 0, parciaisEnviadas: 0, falhas: 0, pendentes: 0 };

	for (const competition of competitions) {
		if (Date.now() - startedAt > TIME_BUDGET_MS) {
			summary.pendentes = competitions.length - summary.competicoes;
			break;
		}
		summary.competicoes += 1;
		try {
			await reconcileCompetitionPeriods({ competition, now });
			const periods = await db
				.select()
				.from(sellerCompetitionPeriods)
				.where(and(eq(sellerCompetitionPeriods.competicaoId, competition.id), isNull(sellerCompetitionPeriods.dataApuracao)))
				.orderBy(asc(sellerCompetitionPeriods.inicio));

			for (const period of periods) {
				if (isPeriodDueForSettlement({ period, hora: competition.envioRanking.hora, now })) {
					const settled = await settleCompetitionPeriod({ organizacaoId: competition.organizacaoId, periodId: period.id, authorId: null, now });
					if (!settled.settled) continue;
					summary.apurados += 1;
					if (isResultMessageTimely({ period, hora: competition.envioRanking.hora, now })) {
						const sent = await sendCompetitionResultMessages({ organizacaoId: competition.organizacaoId, periodId: period.id });
						summary.resultadosEnviados += sent.enviadas;
						summary.falhas += sent.falharam;
					}
					continue;
				}

				const partialDay = resolvePartialDispatchDay({ period, envioRanking: competition.envioRanking, now });
				if (!partialDay || (await hasPartialBeenSent({ periodId: period.id, dayKey: partialDay }))) continue;
				const sent = await sendCompetitionPartialMessages({ organizacaoId: competition.organizacaoId, periodId: period.id, dayKey: partialDay });
				summary.parciaisEnviadas += sent.enviadas;
				summary.falhas += sent.falharam;
			}
		} catch (error) {
			// Uma competição com problema não segura as outras; a próxima hora tenta de novo.
			summary.falhas += 1;
			console.error("[ERROR] [CRON_SELLER_COMPETITIONS] Falha ao processar a competição.", { competitionId: competition.id, error });
		}
	}

	return NextResponse.json({ data: summary, message: "Competições de vendedores processadas." });
}

export const GET = appApiHandler({ GET: runSellerCompetitionsRoute });
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
