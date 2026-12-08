import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { effectFinancialTransactionCore } from "@/lib/finances/effect-financial-transaction";
import { canEditFinances } from "@/lib/permissions/finances";
import { resolveGoalPermissions } from "@/lib/permissions/goals";
import { db } from "@/services/drizzle";
import { sellerCompetitionResults } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const UpdatePrizeDeliveryInputSchema = z.object({
	resultId: z.string({ required_error: "Resultado não informado.", invalid_type_error: "Tipo inválido para o resultado." }),
	delivered: z.boolean({ required_error: "Entrega não informada.", invalid_type_error: "Tipo inválido para a entrega." }),
});
export type TUpdatePrizeDeliveryInput = z.infer<typeof UpdatePrizeDeliveryInputSchema>;

/**
 * Marca o prêmio como entregue. Uma fonte só por resultado: com lançamento no financeiro, entregar é
 * efetivar a transação (e quem faz precisa poder editar o financeiro); sem lançamento, é a data
 * marcada aqui.
 */
async function updatePrizeDelivery({ input, session }: { input: TUpdatePrizeDeliveryInput; session: TAuthUserSession }) {
	const organizacaoId = session.membership?.organizacao.id;
	if (!organizacaoId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const result = await db.query.sellerCompetitionResults.findFirst({
		where: (fields, { and: andFilter, eq: eqFilter }) => andFilter(eqFilter(fields.id, input.resultId), eqFilter(fields.organizacaoId, organizacaoId)),
		columns: { id: true, premiacaoDescricao: true, lancamentoContabilId: true },
	});
	if (!result) throw new createHttpError.NotFound("Resultado não encontrado.");
	if (!result.premiacaoDescricao) throw new createHttpError.BadRequest("Este vendedor não foi premiado neste período.");

	if (result.lancamentoContabilId) {
		if (!input.delivered) throw new createHttpError.BadRequest("Este prêmio foi pago pelo financeiro. Para desfazer, estorne a transação lá.");
		if (!canEditFinances(session.membership?.permissoes)) throw new createHttpError.Forbidden("Pagar o prêmio exige permissão de edição no financeiro.");
		const transaction = await db.query.financialTransactions.findFirst({
			where: (fields, { and: andFilter, eq: eqFilter }) =>
				andFilter(eqFilter(fields.lancamentoContabilId, result.lancamentoContabilId as string), eqFilter(fields.organizacaoId, organizacaoId)),
			columns: { id: true },
		});
		if (!transaction) throw new createHttpError.NotFound("A transação do prêmio não foi encontrada no financeiro.");
		await effectFinancialTransactionCore({ transactionId: transaction.id, orgId: organizacaoId, authorId: session.user.id });
		return { data: { resultId: result.id }, message: "Prêmio pago: a transação foi efetivada no financeiro." };
	}

	await db
		.update(sellerCompetitionResults)
		.set({ dataEntregaPremio: input.delivered ? new Date() : null, entregaAutorId: input.delivered ? session.user.id : null })
		.where(and(eq(sellerCompetitionResults.id, result.id), eq(sellerCompetitionResults.organizacaoId, organizacaoId)));
	return { data: { resultId: result.id }, message: input.delivered ? "Prêmio marcado como entregue." : "Entrega desfeita." };
}
export type TUpdatePrizeDeliveryOutput = Awaited<ReturnType<typeof updatePrizeDelivery>>;

async function updatePrizeDeliveryRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!resolveGoalPermissions(session.membership?.permissoes).editar) throw new createHttpError.Forbidden("Você não possui permissão para editar competições.");
	const input = UpdatePrizeDeliveryInputSchema.parse(await request.json());
	return NextResponse.json(await updatePrizeDelivery({ input, session }));
}

export const POST = appApiHandler({ POST: updatePrizeDeliveryRoute });
