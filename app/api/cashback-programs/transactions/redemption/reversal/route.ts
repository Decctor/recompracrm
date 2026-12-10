import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { reverseStandaloneRedemption } from "@/lib/cashback/reverse-redemption";
import { canConfigureCashback } from "@/lib/permissions/cashback";
import { db } from "@/services/drizzle";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const CreateCashbackRedemptionReversalInputSchema = z.object({
	transactionId: z
		.string({ required_error: "Transação não informada.", invalid_type_error: "Tipo não válido para a transação." })
		.min(1, "Transação não informada."),
	reason: z
		.string({ required_error: "Informe o motivo do estorno.", invalid_type_error: "Tipo não válido para o motivo do estorno." })
		.trim()
		.min(3, "Informe o motivo do estorno.")
		.max(500, "O motivo do estorno pode ter no máximo 500 caracteres."),
});
export type TCreateCashbackRedemptionReversalInput = z.infer<typeof CreateCashbackRedemptionReversalInputSchema>;

async function createCashbackRedemptionReversal({ input, session }: { input: TCreateCashbackRedemptionReversalInput; session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const result = await db.transaction((tx) =>
		reverseStandaloneRedemption({
			tx,
			organizationId,
			transactionId: input.transactionId,
			reason: input.reason,
			author: { id: session.user.id, nome: session.user.nome },
		}),
	);

	return {
		data: result,
		message:
			result.notRestoredValue > 0
				? result.restoredValue > 0
					? "Resgate estornado. Parte do valor não voltou ao saldo porque já tinha vencido ou vinha de uma venda cancelada."
					: "Resgate estornado. Nada voltou ao saldo: o valor já tinha vencido ou vinha de uma venda cancelada."
				: "Resgate estornado. O valor voltou ao saldo do cliente.",
	};
}
export type TCreateCashbackRedemptionReversalOutput = Awaited<ReturnType<typeof createCashbackRedemptionReversal>>;

async function createCashbackRedemptionReversalRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	// Estornar devolve saldo ao cliente: é decisão de quem administra o programa, não do balcão.
	if (!canConfigureCashback(session.membership?.permissoes))
		throw new createHttpError.Forbidden("Você não possui permissão para estornar resgates do programa de cashback.");

	const input = CreateCashbackRedemptionReversalInputSchema.parse(await request.json());
	const result = await createCashbackRedemptionReversal({ input, session });
	return NextResponse.json(result, { status: 200 });
}

export const POST = appApiHandler({ POST: createCashbackRedemptionReversalRoute });
