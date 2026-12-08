import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { resolveGoalPermissions } from "@/lib/permissions/goals";
import { formatPeriodLabel } from "@/lib/seller-competitions/periods";
import { resolvePrizeDeliveryStatus } from "@/lib/seller-competitions/prize-delivery";
import { db } from "@/services/drizzle";
import { financialTransactions, sellerCompetitionPeriods, sellerCompetitionResults, sellers } from "@/services/drizzle/schema";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const GetSellerCompetitionHistoryInputSchema = z.object({
	competitionId: z.string({ required_error: "Competição não informada.", invalid_type_error: "Tipo inválido para a competição." }),
});
export type TGetSellerCompetitionHistoryInput = z.infer<typeof GetSellerCompetitionHistoryInputSchema>;

/**
 * Períodos apurados de uma competição, com os premiados e o estado da entrega de cada prêmio.
 * É a tela de acerto do gestor: quem ganhou o quê e se já recebeu.
 */
async function getSellerCompetitionHistory({ input, session }: { input: TGetSellerCompetitionHistoryInput; session: TAuthUserSession }) {
	const organizacaoId = session.membership?.organizacao.id;
	if (!organizacaoId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const periods = await db
		.select()
		.from(sellerCompetitionPeriods)
		.where(
			and(
				eq(sellerCompetitionPeriods.competicaoId, input.competitionId),
				eq(sellerCompetitionPeriods.organizacaoId, organizacaoId),
				isNotNull(sellerCompetitionPeriods.dataApuracao),
			),
		)
		.orderBy(desc(sellerCompetitionPeriods.inicio));
	if (periods.length === 0) return { data: { periodos: [] }, message: "Nenhum período apurado." };

	const results = await db
		.select({
			id: sellerCompetitionResults.id,
			periodoId: sellerCompetitionResults.periodoId,
			vendedorId: sellerCompetitionResults.vendedorId,
			vendedorNome: sellers.nome,
			vendedorAvatarUrl: sellers.avatarUrl,
			posicao: sellerCompetitionResults.posicao,
			pontuacao: sellerCompetitionResults.pontuacao,
			premiacaoDescricao: sellerCompetitionResults.premiacaoDescricao,
			premiacaoValor: sellerCompetitionResults.premiacaoValor,
			lancamentoContabilId: sellerCompetitionResults.lancamentoContabilId,
			dataEntregaPremio: sellerCompetitionResults.dataEntregaPremio,
		})
		.from(sellerCompetitionResults)
		.innerJoin(sellers, eq(sellers.id, sellerCompetitionResults.vendedorId))
		.where(
			inArray(
				sellerCompetitionResults.periodoId,
				periods.map((period) => period.id),
			),
		)
		.orderBy(asc(sellerCompetitionResults.posicao), asc(sellers.nome));

	const entryIds = results.flatMap((result) => (result.lancamentoContabilId ? [result.lancamentoContabilId] : []));
	const transactions =
		entryIds.length > 0
			? await db
					.select({
						id: financialTransactions.id,
						lancamentoContabilId: financialTransactions.lancamentoContabilId,
						dataEfetivacao: financialTransactions.dataEfetivacao,
						dataCancelamento: financialTransactions.dataCancelamento,
						dataPrevisao: financialTransactions.dataPrevisao,
					})
					.from(financialTransactions)
					.where(and(eq(financialTransactions.organizacaoId, organizacaoId), inArray(financialTransactions.lancamentoContabilId, entryIds)))
			: [];
	const transactionByEntry = new Map(transactions.map((transaction) => [transaction.lancamentoContabilId, transaction]));

	return {
		data: {
			periodos: periods.map((period) => {
				const periodResults = results.filter((result) => result.periodoId === period.id);
				return {
					id: period.id,
					rotulo: formatPeriodLabel(period),
					dataApuracao: period.dataApuracao,
					apuracaoAutomatica: !period.apuracaoAutorId,
					participantes: periodResults.length,
					// O histórico lista quem pontuou ou foi premiado; o ranking completo está na aba do período.
					resultados: periodResults
						.filter((result) => result.premiacaoDescricao || result.posicao <= 3)
						.map((result) => {
							const transaction = result.lancamentoContabilId ? (transactionByEntry.get(result.lancamentoContabilId) ?? null) : null;
							return {
								...result,
								entrega: resolvePrizeDeliveryStatus({ ...result, transacao: transaction }),
								transacaoFinanceiraId: transaction?.id ?? null,
								dataPrevisaoPagamento: transaction?.dataPrevisao ?? null,
							};
						}),
				};
			}),
		},
		message: "Histórico carregado.",
	};
}
export type TGetSellerCompetitionHistoryOutput = Awaited<ReturnType<typeof getSellerCompetitionHistory>>;

async function getSellerCompetitionHistoryRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!resolveGoalPermissions(session.membership?.permissoes).visualizar)
		throw new createHttpError.Forbidden("Você não possui permissão para visualizar competições.");
	const input = GetSellerCompetitionHistoryInputSchema.parse({ competitionId: request.nextUrl.searchParams.get("competitionId") });
	return NextResponse.json(await getSellerCompetitionHistory({ input, session }));
}

export const GET = appApiHandler({ GET: getSellerCompetitionHistoryRoute });
