import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { resolveGoalPermissions } from "@/lib/permissions/goals";
import {
	assertEditKeepsSettledPeriods,
	assertParticipantsBelongToOrganization,
	buildOverlapConflictMessage,
	findOverlappingPublishedCompetition,
	isOneActiveCompetitionViolation,
	MAX_RETROACTIVE_START_DAYS,
} from "@/lib/seller-competitions/management";
import { reconcileCompetitionPeriods } from "@/lib/seller-competitions/period-sync";
import { describeCompetitionBoundsAsDays, resolveCompetitionBounds, resolveCompetitionLifecycle } from "@/lib/seller-competitions/periods";
import { SellerCompetitionPeriodInputSchema, SellerCompetitionSchema } from "@/schemas/seller-competitions";
import { db } from "@/services/drizzle";
import { sellerCompetitionParticipants, sellerCompetitionPeriods, sellerCompetitions } from "@/services/drizzle/schema";
import { and, count, desc, eq, isNotNull } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const PAGE_SIZE = 20;

function requireOrganizationId(session: TAuthUserSession) {
	const organizacaoId = session.membership?.organizacao.id;
	if (!organizacaoId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	return organizacaoId;
}

/**
 *
 * GET
 *
 */

const GetSellerCompetitionsInputSchema = z.object({
	id: z.string({ invalid_type_error: "Tipo inválido para ID da competição." }).optional().nullable(),
	page: z
		.string({ invalid_type_error: "Tipo inválido para página." })
		.optional()
		.nullable()
		.transform((value) => (value ? Math.max(1, Number(value)) : 1)),
});
export type TGetSellerCompetitionsInput = z.infer<typeof GetSellerCompetitionsInputSchema>;

async function getSellerCompetitions({ input, session }: { input: TGetSellerCompetitionsInput; session: TAuthUserSession }) {
	const organizacaoId = requireOrganizationId(session);
	const now = new Date();

	if (input.id) {
		const competition = await db.query.sellerCompetitions.findFirst({
			where: (fields, { and: andFilter, eq: eqFilter }) => andFilter(eqFilter(fields.id, input.id as string), eqFilter(fields.organizacaoId, organizacaoId)),
			with: { participantes: { columns: { vendedorId: true } } },
		});
		if (!competition) throw new createHttpError.NotFound("Competição não encontrada.");
		const [settled] = await db
			.select({ total: count() })
			.from(sellerCompetitionPeriods)
			.where(and(eq(sellerCompetitionPeriods.competicaoId, competition.id), isNotNull(sellerCompetitionPeriods.dataApuracao)));
		const { participantes, ...rest } = competition;
		return {
			data: {
				byId: {
					...rest,
					periodo: describeCompetitionBoundsAsDays(competition),
					participantesIds: participantes.map((participant) => participant.vendedorId),
					situacao: resolveCompetitionLifecycle(competition, now),
					periodosApurados: Number(settled?.total ?? 0),
				},
				default: null,
			},
			message: "Competição encontrada.",
		};
	}

	const [rows, [total]] = await Promise.all([
		db.query.sellerCompetitions.findMany({
			where: (fields, { eq: eqFilter }) => eqFilter(fields.organizacaoId, organizacaoId),
			orderBy: (fields) => [desc(fields.dataInicio), desc(fields.dataInsercao)],
			limit: PAGE_SIZE,
			offset: (input.page - 1) * PAGE_SIZE,
		}),
		db.select({ total: count() }).from(sellerCompetitions).where(eq(sellerCompetitions.organizacaoId, organizacaoId)),
	]);
	const competitionsMatched = Number(total?.total ?? 0);
	return {
		data: {
			byId: null,
			default: {
				competitions: rows.map((competition) => ({
					...competition,
					periodo: describeCompetitionBoundsAsDays(competition),
					situacao: resolveCompetitionLifecycle(competition, now),
				})),
				competitionsMatched,
				totalPages: Math.max(1, Math.ceil(competitionsMatched / PAGE_SIZE)),
			},
		},
		message: "Competições encontradas.",
	};
}
export type TGetSellerCompetitionsOutput = Awaited<ReturnType<typeof getSellerCompetitions>>;
export type TGetSellerCompetitionsOutputById = NonNullable<TGetSellerCompetitionsOutput["data"]["byId"]>;
export type TGetSellerCompetitionsOutputDefault = NonNullable<TGetSellerCompetitionsOutput["data"]["default"]>;
export type TGetSellerCompetitionsOutputDefaultCompetition = TGetSellerCompetitionsOutputDefault["competitions"][number];

async function getSellerCompetitionsRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!resolveGoalPermissions(session.membership?.permissoes).visualizar)
		throw new createHttpError.Forbidden("Você não possui permissão para visualizar competições.");
	const searchParams = request.nextUrl.searchParams;
	const input = GetSellerCompetitionsInputSchema.parse({ id: searchParams.get("id"), page: searchParams.get("page") });
	return NextResponse.json(await getSellerCompetitions({ input, session }));
}

/**
 *
 * CREATE / UPDATE
 *
 */

const SellerCompetitionInputSchema = SellerCompetitionSchema.pick({
	titulo: true,
	descricao: true,
	recorrencia: true,
	criterios: true,
	premiacoes: true,
	escopoParticipantes: true,
	exibicaoIdentidade: true,
	exibicaoValores: true,
	envioRanking: true,
});

const CreateSellerCompetitionInputSchema = z.object({
	competition: SellerCompetitionInputSchema,
	period: SellerCompetitionPeriodInputSchema,
	participantIds: z.array(z.string({ invalid_type_error: "Tipo inválido para ID do vendedor." }), {
		required_error: "Participantes não informados.",
		invalid_type_error: "Tipo inválido para os participantes.",
	}),
	publish: z.boolean({ required_error: "Publicação não informada.", invalid_type_error: "Tipo inválido para a publicação." }),
});
export type TCreateSellerCompetitionInput = z.infer<typeof CreateSellerCompetitionInputSchema>;

function resolveBoundsOrThrow(input: { competition: { recorrencia: TCreateSellerCompetitionInput["competition"]["recorrencia"] }; period: TCreateSellerCompetitionInput["period"] }) {
	const bounds = resolveCompetitionBounds({ recorrencia: input.competition.recorrencia, startDay: input.period.startDay, lastDay: input.period.lastDay });
	if (!bounds.ok) throw new createHttpError.BadRequest(bounds.erro);
	return bounds;
}

async function createSellerCompetition({ input, session }: { input: TCreateSellerCompetitionInput; session: TAuthUserSession }) {
	const organizacaoId = requireOrganizationId(session);
	const now = new Date();
	const bounds = resolveBoundsOrThrow(input);
	if (bounds.dataInicio.getTime() < now.getTime() - MAX_RETROACTIVE_START_DAYS * 86_400_000) {
		throw new createHttpError.BadRequest(`A competição pode começar no máximo ${MAX_RETROACTIVE_START_DAYS} dias atrás.`);
	}
	if (bounds.dataFim && bounds.dataFim <= now && input.publish) throw new createHttpError.BadRequest("Esse período já terminou.");

	try {
		return await db.transaction(async (tx) => {
			const participantIds =
				input.competition.escopoParticipantes === "SELECIONADOS"
					? await assertParticipantsBelongToOrganization({ executor: tx, organizacaoId, participantIds: input.participantIds })
					: [];
			if (input.publish) {
				const overlapping = await findOverlappingPublishedCompetition({ executor: tx, organizacaoId, interval: bounds });
				if (overlapping) throw new createHttpError.Conflict(buildOverlapConflictMessage(overlapping));
			}

			const [inserted] = await tx
				.insert(sellerCompetitions)
				.values({
					...input.competition,
					organizacaoId,
					dataInicio: bounds.dataInicio,
					dataFim: bounds.dataFim,
					dataPublicacao: input.publish ? now : null,
					autorId: session.user.id,
				})
				.returning();
			if (!inserted) throw new createHttpError.InternalServerError("Erro ao criar a competição.");

			if (participantIds.length > 0) {
				await tx
					.insert(sellerCompetitionParticipants)
					.values(participantIds.map((vendedorId) => ({ organizacaoId, competicaoId: inserted.id, vendedorId })));
			}
			await reconcileCompetitionPeriods({ executor: tx, competition: inserted, now });

			return {
				data: { insertedId: inserted.id },
				message: input.publish ? "Competição criada e publicada." : "Rascunho da competição salvo.",
			};
		});
	} catch (error) {
		if (isOneActiveCompetitionViolation(error)) throw new createHttpError.Conflict("Já existe uma competição vigente nesse período.");
		throw error;
	}
}
export type TCreateSellerCompetitionOutput = Awaited<ReturnType<typeof createSellerCompetition>>;

async function createSellerCompetitionRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!resolveGoalPermissions(session.membership?.permissoes).criar) throw new createHttpError.Forbidden("Você não possui permissão para criar competições.");
	const input = CreateSellerCompetitionInputSchema.parse(await request.json());
	return NextResponse.json(await createSellerCompetition({ input, session }));
}

const UpdateSellerCompetitionInputSchema = CreateSellerCompetitionInputSchema.omit({ publish: true }).extend({
	competitionId: z.string({ required_error: "Competição não informada.", invalid_type_error: "Tipo inválido para a competição." }),
});
export type TUpdateSellerCompetitionInput = z.infer<typeof UpdateSellerCompetitionInputSchema>;

async function updateSellerCompetition({ input, session }: { input: TUpdateSellerCompetitionInput; session: TAuthUserSession }) {
	const organizacaoId = requireOrganizationId(session);
	const now = new Date();
	const bounds = resolveBoundsOrThrow(input);

	try {
		return await db.transaction(async (tx) => {
			const [current] = await tx
				.select()
				.from(sellerCompetitions)
				.where(and(eq(sellerCompetitions.id, input.competitionId), eq(sellerCompetitions.organizacaoId, organizacaoId)))
				.for("update");
			if (!current) throw new createHttpError.NotFound("Competição não encontrada.");
			if (current.dataCancelamento) throw new createHttpError.BadRequest("Uma competição cancelada não pode ser editada.");

			await assertEditKeepsSettledPeriods({
				executor: tx,
				competition: current,
				next: { dataInicio: bounds.dataInicio, dataFim: bounds.dataFim, recorrencia: input.competition.recorrencia },
			});
			if (current.dataPublicacao) {
				const overlapping = await findOverlappingPublishedCompetition({ executor: tx, organizacaoId, interval: bounds, excludeId: current.id });
				if (overlapping) throw new createHttpError.Conflict(buildOverlapConflictMessage(overlapping));
			}
			const participantIds =
				input.competition.escopoParticipantes === "SELECIONADOS"
					? await assertParticipantsBelongToOrganization({ executor: tx, organizacaoId, participantIds: input.participantIds })
					: [];

			const [updated] = await tx
				.update(sellerCompetitions)
				.set({ ...input.competition, dataInicio: bounds.dataInicio, dataFim: bounds.dataFim })
				.where(eq(sellerCompetitions.id, current.id))
				.returning();
			if (!updated) throw new createHttpError.InternalServerError("Erro ao atualizar a competição.");

			await tx.delete(sellerCompetitionParticipants).where(eq(sellerCompetitionParticipants.competicaoId, current.id));
			if (participantIds.length > 0) {
				await tx
					.insert(sellerCompetitionParticipants)
					.values(participantIds.map((vendedorId) => ({ organizacaoId, competicaoId: current.id, vendedorId })));
			}
			await reconcileCompetitionPeriods({ executor: tx, competition: updated, now });

			return { data: { updatedId: updated.id }, message: "Competição atualizada." };
		});
	} catch (error) {
		if (isOneActiveCompetitionViolation(error)) throw new createHttpError.Conflict("Já existe uma competição vigente nesse período.");
		throw error;
	}
}
export type TUpdateSellerCompetitionOutput = Awaited<ReturnType<typeof updateSellerCompetition>>;

async function updateSellerCompetitionRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!resolveGoalPermissions(session.membership?.permissoes).editar) throw new createHttpError.Forbidden("Você não possui permissão para editar competições.");
	const input = UpdateSellerCompetitionInputSchema.parse(await request.json());
	return NextResponse.json(await updateSellerCompetition({ input, session }));
}

/**
 *
 * DELETE — só rascunho. Publicada se cancela: o histórico e os prêmios ficam.
 *
 */

const DeleteSellerCompetitionInputSchema = z.object({
	id: z.string({ required_error: "Competição não informada.", invalid_type_error: "Tipo inválido para a competição." }),
});
export type TDeleteSellerCompetitionInput = z.infer<typeof DeleteSellerCompetitionInputSchema>;

async function deleteSellerCompetition({ input, session }: { input: TDeleteSellerCompetitionInput; session: TAuthUserSession }) {
	const organizacaoId = requireOrganizationId(session);
	const competition = await db.query.sellerCompetitions.findFirst({
		where: (fields, { and: andFilter, eq: eqFilter }) => andFilter(eqFilter(fields.id, input.id), eqFilter(fields.organizacaoId, organizacaoId)),
		columns: { id: true, dataPublicacao: true },
	});
	if (!competition) throw new createHttpError.NotFound("Competição não encontrada.");
	if (competition.dataPublicacao) throw new createHttpError.BadRequest("Competição publicada não é excluída: cancele-a para manter o histórico.");
	await db.delete(sellerCompetitions).where(eq(sellerCompetitions.id, competition.id));
	return { data: { deletedId: competition.id }, message: "Rascunho excluído." };
}
export type TDeleteSellerCompetitionOutput = Awaited<ReturnType<typeof deleteSellerCompetition>>;

async function deleteSellerCompetitionRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!resolveGoalPermissions(session.membership?.permissoes).excluir) throw new createHttpError.Forbidden("Você não possui permissão para excluir competições.");
	const input = DeleteSellerCompetitionInputSchema.parse({ id: request.nextUrl.searchParams.get("id") });
	return NextResponse.json(await deleteSellerCompetition({ input, session }));
}

export const GET = appApiHandler({ GET: getSellerCompetitionsRoute });
export const POST = appApiHandler({ POST: createSellerCompetitionRoute });
export const PUT = appApiHandler({ PUT: updateSellerCompetitionRoute });
export const DELETE = appApiHandler({ DELETE: deleteSellerCompetitionRoute });
