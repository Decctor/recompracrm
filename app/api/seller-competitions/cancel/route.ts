import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { resolveGoalPermissions } from "@/lib/permissions/goals";
import { sendCompetitionResultMessages } from "@/lib/seller-competitions/notifications";
import { reconcileCompetitionPeriods } from "@/lib/seller-competitions/period-sync";
import { isResultMessageTimely } from "@/lib/seller-competitions/schedule";
import { settleCompetitionPeriod } from "@/lib/seller-competitions/settlement";
import { db } from "@/services/drizzle";
import { sellerCompetitionPeriods, sellerCompetitions } from "@/services/drizzle/schema";
import { waitUntil } from "@vercel/functions";
import { and, asc, eq, isNull, lte } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const CancelSellerCompetitionInputSchema = z.object({
	competitionId: z.string({ required_error: "Competição não informada.", invalid_type_error: "Tipo inválido para a competição." }),
});
export type TCancelSellerCompetitionInput = z.infer<typeof CancelSellerCompetitionInputSchema>;

/**
 * Rodadas que já terminaram mas ainda esperam a hora da apuração (a folga para as integrações) são
 * rodadas completas: apuradas agora, como no "apurar agora", em vez de sumirem com os períodos em
 * aberto. Sem isso, cancelar na segunda de manhã apagava a semana encerrada no domingo — resultado,
 * prêmios e mensagem.
 *
 * Fora da transação do cancelamento: a apuração tem a sua (trava o período) e é idempotente, então
 * cruzar com a rotina horária não apura duas vezes.
 */
async function settleEndedPeriodsBeforeCancel({ organizacaoId, competitionId, authorId, now }: { organizacaoId: string; competitionId: string; authorId: string; now: Date }) {
	const competition = await db.query.sellerCompetitions.findFirst({
		where: (fields, { and: andFilter, eq: eqFilter }) => andFilter(eqFilter(fields.id, competitionId), eqFilter(fields.organizacaoId, organizacaoId)),
	});
	if (!competition?.dataPublicacao || competition.dataCancelamento) return { competition: null, settledPeriods: [] };

	// Garante a linha de um período que terminou sem a rotina ter passado por ele.
	await reconcileCompetitionPeriods({ competition, now });
	const endedPeriods = await db
		.select({ id: sellerCompetitionPeriods.id })
		.from(sellerCompetitionPeriods)
		.where(
			and(
				eq(sellerCompetitionPeriods.competicaoId, competition.id),
				eq(sellerCompetitionPeriods.organizacaoId, organizacaoId),
				isNull(sellerCompetitionPeriods.dataApuracao),
				lte(sellerCompetitionPeriods.fim, now),
			),
		)
		.orderBy(asc(sellerCompetitionPeriods.inicio));

	const settledPeriods = [];
	for (const period of endedPeriods) {
		const settled = await settleCompetitionPeriod({ organizacaoId, periodId: period.id, authorId, now });
		if (settled.settled) settledPeriods.push(settled);
	}
	return { competition, settledPeriods };
}

/**
 * Cancelar encerra a competição sem apagar o passado: rodadas encerradas são apuradas antes,
 * períodos apurados, resultados e prêmios ficam; o período em andamento some (não terminou, não há
 * o que apurar) e ela sai do "uma vigente por vez".
 */
async function cancelSellerCompetition({ input, session }: { input: TCancelSellerCompetitionInput; session: TAuthUserSession }) {
	const organizacaoId = session.membership?.organizacao.id;
	if (!organizacaoId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const now = new Date();

	const { competition: settledCompetition, settledPeriods } = await settleEndedPeriodsBeforeCancel({
		organizacaoId,
		competitionId: input.competitionId,
		authorId: session.user.id,
		now,
	});

	const result = await db.transaction(async (tx) => {
		const [competition] = await tx
			.select()
			.from(sellerCompetitions)
			.where(and(eq(sellerCompetitions.id, input.competitionId), eq(sellerCompetitions.organizacaoId, organizacaoId)))
			.for("update");
		if (!competition) throw new createHttpError.NotFound("Competição não encontrada.");
		if (competition.dataCancelamento) return { data: { cancelledId: competition.id }, message: "A competição já estava cancelada." };
		if (!competition.dataPublicacao) throw new createHttpError.BadRequest("Rascunho não é cancelado: exclua-o.");

		const [cancelled] = await tx.update(sellerCompetitions).set({ dataCancelamento: now }).where(eq(sellerCompetitions.id, competition.id)).returning();
		if (!cancelled) throw new createHttpError.InternalServerError("Erro ao cancelar a competição.");
		await reconcileCompetitionPeriods({ executor: tx, competition: cancelled, now });
		return {
			data: { cancelledId: cancelled.id, settledPeriodsIds: settledPeriods.map((period) => period.periodId) },
			message:
				settledPeriods.length > 0
					? "Competição cancelada. A rodada já encerrada foi apurada antes, e o que já foi apurado continua no histórico."
					: "Competição cancelada. O que já foi apurado continua no histórico.",
		};
	});

	// O resultado da rodada encerrada sai como sairia pela rotina (a competição estava no ar quando ela terminou).
	const hora = settledCompetition?.envioRanking.hora;
	if (hora !== undefined) {
		const periods = await db
			.select({ id: sellerCompetitionPeriods.id, inicio: sellerCompetitionPeriods.inicio, fim: sellerCompetitionPeriods.fim })
			.from(sellerCompetitionPeriods)
			.where(and(eq(sellerCompetitionPeriods.organizacaoId, organizacaoId), eq(sellerCompetitionPeriods.competicaoId, input.competitionId)));
		for (const settled of settledPeriods) {
			const period = periods.find((candidate) => candidate.id === settled.periodId);
			if (!period || !isResultMessageTimely({ period, hora, now })) continue;
			waitUntil(
				sendCompetitionResultMessages({ organizacaoId, periodId: period.id }).catch((error) =>
					console.error("[ERROR] [SELLER_COMPETITIONS] Falha ao enviar o resultado apurado no cancelamento.", error),
				),
			);
		}
	}
	return result;
}
export type TCancelSellerCompetitionOutput = Awaited<ReturnType<typeof cancelSellerCompetition>>;

async function cancelSellerCompetitionRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!resolveGoalPermissions(session.membership?.permissoes).editar) throw new createHttpError.Forbidden("Você não possui permissão para cancelar competições.");
	const input = CancelSellerCompetitionInputSchema.parse(await request.json());
	return NextResponse.json(await cancelSellerCompetition({ input, session }));
}

export const POST = appApiHandler({ POST: cancelSellerCompetitionRoute });
