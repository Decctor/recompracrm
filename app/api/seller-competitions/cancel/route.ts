import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { resolveGoalPermissions } from "@/lib/permissions/goals";
import { reconcileCompetitionPeriods } from "@/lib/seller-competitions/period-sync";
import { db } from "@/services/drizzle";
import { sellerCompetitions } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const CancelSellerCompetitionInputSchema = z.object({
	competitionId: z.string({ required_error: "Competição não informada.", invalid_type_error: "Tipo inválido para a competição." }),
});
export type TCancelSellerCompetitionInput = z.infer<typeof CancelSellerCompetitionInputSchema>;

/**
 * Cancelar encerra a competição sem apagar o passado: períodos apurados, resultados e prêmios ficam;
 * os períodos em aberto somem (não há o que apurar) e ela sai do "uma vigente por vez".
 */
async function cancelSellerCompetition({ input, session }: { input: TCancelSellerCompetitionInput; session: TAuthUserSession }) {
	const organizacaoId = session.membership?.organizacao.id;
	if (!organizacaoId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const now = new Date();

	return db.transaction(async (tx) => {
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
		return { data: { cancelledId: cancelled.id }, message: "Competição cancelada. O que já foi apurado continua no histórico." };
	});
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
