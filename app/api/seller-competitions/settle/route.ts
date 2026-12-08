import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { resolveGoalPermissions } from "@/lib/permissions/goals";
import { sendCompetitionResultMessages } from "@/lib/seller-competitions/notifications";
import { settleCompetitionPeriod } from "@/lib/seller-competitions/settlement";
import { waitUntil } from "@vercel/functions";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const SettleSellerCompetitionPeriodInputSchema = z.object({
	periodId: z.string({ required_error: "Período não informado.", invalid_type_error: "Tipo inválido para o período." }),
});
export type TSettleSellerCompetitionPeriodInput = z.infer<typeof SettleSellerCompetitionPeriodInputSchema>;

/**
 * "Apurar agora": a mesma apuração da rotina horária, antecipada pelo gestor para um período já
 * encerrado. O resultado sai para os vendedores logo depois, se o envio estiver ligado.
 */
async function settleSellerCompetitionPeriod({ input, session }: { input: TSettleSellerCompetitionPeriodInput; session: TAuthUserSession }) {
	const organizacaoId = session.membership?.organizacao.id;
	if (!organizacaoId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const result = await settleCompetitionPeriod({ organizacaoId, periodId: input.periodId, authorId: session.user.id });
	if (!result.settled) return { data: result, message: "Este período já estava apurado." };

	waitUntil(
		sendCompetitionResultMessages({ organizacaoId, periodId: result.periodId }).catch((error) =>
			console.error("[ERROR] [SELLER_COMPETITIONS] Falha ao enviar o resultado apurado manualmente.", error),
		),
	);
	return {
		data: result,
		message:
			result.prizesRegisteredInFinance > 0
				? `Período apurado. ${result.prizesRegisteredInFinance === 1 ? "1 prêmio foi lançado" : `${result.prizesRegisteredInFinance} prêmios foram lançados`} em contas a pagar.`
				: "Período apurado.",
	};
}
export type TSettleSellerCompetitionPeriodOutput = Awaited<ReturnType<typeof settleSellerCompetitionPeriod>>;

async function settleSellerCompetitionPeriodRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!resolveGoalPermissions(session.membership?.permissoes).editar) throw new createHttpError.Forbidden("Você não possui permissão para apurar competições.");
	const input = SettleSellerCompetitionPeriodInputSchema.parse(await request.json());
	return NextResponse.json(await settleSellerCompetitionPeriod({ input, session }));
}

export const POST = appApiHandler({ POST: settleSellerCompetitionPeriodRoute });
