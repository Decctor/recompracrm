import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { resolveGoalPermissions } from "@/lib/permissions/goals";
import { loadCompetitionBoard, resolveDefaultCompetition } from "@/lib/seller-competitions/board";
import type { TStandingsViewer } from "@/lib/seller-competitions/visibility";
import { db } from "@/services/drizzle";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const GetSellerCompetitionStandingsInputSchema = z.object({
	competitionId: z.string({ invalid_type_error: "Tipo inválido para a competição." }).optional().nullable(),
	periodId: z.string({ invalid_type_error: "Tipo inválido para o período." }).optional().nullable(),
});
export type TGetSellerCompetitionStandingsInput = z.infer<typeof GetSellerCompetitionStandingsInputSchema>;

/**
 * Ranking de um período. Quem tem permissão de metas vê como gestor (tudo); um membro vinculado a um
 * vendedor, sem essa permissão, vê como vendedor — com o anonimato da competição aplicado aqui, no
 * servidor.
 */
async function getSellerCompetitionStandings({
	input,
	session,
	viewer,
}: {
	input: TGetSellerCompetitionStandingsInput;
	session: TAuthUserSession;
	viewer: TStandingsViewer;
}) {
	const organizacaoId = session.membership?.organizacao.id;
	if (!organizacaoId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const competition = input.competitionId
		? await db.query.sellerCompetitions.findFirst({
				where: (fields, { and, eq }) => and(eq(fields.id, input.competitionId as string), eq(fields.organizacaoId, organizacaoId)),
			})
		: await resolveDefaultCompetition({ organizacaoId });
	if (input.competitionId && !competition) throw new createHttpError.NotFound("Competição não encontrada.");
	// O vendedor só vê competições publicadas.
	if (!competition || (viewer.tipo === "VENDEDOR" && (!competition.dataPublicacao || competition.dataCancelamento))) {
		return { data: null, message: "Nenhuma competição." };
	}

	const board = await loadCompetitionBoard({ competition, periodId: input.periodId, viewer });
	return { data: { ...board, visao: viewer.tipo }, message: "Ranking carregado." };
}
export type TGetSellerCompetitionStandingsOutput = Awaited<ReturnType<typeof getSellerCompetitionStandings>>;
export type TGetSellerCompetitionStandingsOutputData = NonNullable<TGetSellerCompetitionStandingsOutput["data"]>;

async function getSellerCompetitionStandingsRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	const isManager = resolveGoalPermissions(session.membership?.permissoes).visualizar;
	const sellerId = session.membership?.usuarioVendedorId ?? null;
	if (!isManager && !sellerId) throw new createHttpError.Forbidden("Você não possui permissão para visualizar competições.");
	const viewer: TStandingsViewer = isManager ? { tipo: "GESTOR" } : { tipo: "VENDEDOR", vendedorId: sellerId as string };

	const searchParams = request.nextUrl.searchParams;
	const input = GetSellerCompetitionStandingsInputSchema.parse({
		competitionId: searchParams.get("competitionId"),
		periodId: searchParams.get("periodId"),
	});
	return NextResponse.json(await getSellerCompetitionStandings({ input, session, viewer }));
}

export const GET = appApiHandler({ GET: getSellerCompetitionStandingsRoute });
