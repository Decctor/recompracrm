import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { resolveGoalPermissions } from "@/lib/permissions/goals";
import {
	assertRetroactiveStartAllowed,
	buildOverlapConflictMessage,
	findOverlappingPublishedCompetition,
	isOneActiveCompetitionViolation,
} from "@/lib/seller-competitions/management";
import { reconcileCompetitionPeriods } from "@/lib/seller-competitions/period-sync";
import { db } from "@/services/drizzle";
import { sellerCompetitions } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const PublishSellerCompetitionInputSchema = z.object({
	competitionId: z.string({ required_error: "Competição não informada.", invalid_type_error: "Tipo inválido para a competição." }),
});
export type TPublishSellerCompetitionInput = z.infer<typeof PublishSellerCompetitionInputSchema>;

/** Publicar é o que torna a competição vigente: ela passa a contar no "uma por vez" e a gerar períodos. */
async function publishSellerCompetition({ input, session }: { input: TPublishSellerCompetitionInput; session: TAuthUserSession }) {
	const organizacaoId = session.membership?.organizacao.id;
	if (!organizacaoId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const now = new Date();

	try {
		return await db.transaction(async (tx) => {
			const [competition] = await tx
				.select()
				.from(sellerCompetitions)
				.where(and(eq(sellerCompetitions.id, input.competitionId), eq(sellerCompetitions.organizacaoId, organizacaoId)))
				.for("update");
			if (!competition) throw new createHttpError.NotFound("Competição não encontrada.");
			if (competition.dataCancelamento) throw new createHttpError.BadRequest("A competição foi cancelada.");
			if (competition.dataPublicacao) return { data: { publishedId: competition.id }, message: "A competição já estava publicada." };
			if (competition.dataFim && competition.dataFim <= now) throw new createHttpError.BadRequest("O período desta competição já terminou. Ajuste as datas antes de publicar.");
			// Um rascunho guardado por semanas não pode entrar no ar começando além do limite.
			assertRetroactiveStartAllowed({ dataInicio: competition.dataInicio, now });

			const overlapping = await findOverlappingPublishedCompetition({ executor: tx, organizacaoId, interval: competition, excludeId: competition.id });
			if (overlapping) throw new createHttpError.Conflict(buildOverlapConflictMessage(overlapping));

			const [published] = await tx.update(sellerCompetitions).set({ dataPublicacao: now }).where(eq(sellerCompetitions.id, competition.id)).returning();
			if (!published) throw new createHttpError.InternalServerError("Erro ao publicar a competição.");
			await reconcileCompetitionPeriods({ executor: tx, competition: published, now });
			return { data: { publishedId: published.id }, message: "Competição publicada." };
		});
	} catch (error) {
		if (isOneActiveCompetitionViolation(error)) throw new createHttpError.Conflict("Já existe uma competição vigente nesse período.");
		throw error;
	}
}
export type TPublishSellerCompetitionOutput = Awaited<ReturnType<typeof publishSellerCompetition>>;

async function publishSellerCompetitionRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!resolveGoalPermissions(session.membership?.permissoes).editar) throw new createHttpError.Forbidden("Você não possui permissão para publicar competições.");
	const input = PublishSellerCompetitionInputSchema.parse(await request.json());
	return NextResponse.json(await publishSellerCompetition({ input, session }));
}

export const POST = appApiHandler({ POST: publishSellerCompetitionRoute });
