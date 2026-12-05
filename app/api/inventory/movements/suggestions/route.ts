import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { canMoveInventory } from "@/lib/permissions/inventory";
import { canViewCosts } from "@/lib/permissions/sensitive-data";
import { getStockMovementSuggestions } from "@/lib/stock/movement-items";
import { StockMovementDirectionEnum } from "@/schemas/enums";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const GetStockMovementSuggestionsInputSchema = z.object({
	direction: StockMovementDirectionEnum,
});
export type TGetStockMovementSuggestionsInput = z.infer<typeof GetStockMovementSuggestionsInputSchema>;

async function getStockMovementSuggestionsForSession({ input, session }: { input: TGetStockMovementSuggestionsInput; session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	const suggestions = await getStockMovementSuggestions({
		organizationId,
		direction: input.direction,
		canViewCost: canViewCosts(session.membership?.permissoes),
	});
	return { data: suggestions, message: "Sugestões encontradas com sucesso." };
}
export type TGetStockMovementSuggestionsOutput = Awaited<ReturnType<typeof getStockMovementSuggestionsForSession>>;

async function getStockMovementSuggestionsRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	if (!canMoveInventory(session.membership.permissoes))
		throw new createHttpError.Forbidden("Você não possui permissão para lançar movimentações de estoque.");

	const input = GetStockMovementSuggestionsInputSchema.parse({ direction: request.nextUrl.searchParams.get("direction") });
	const result = await getStockMovementSuggestionsForSession({ input, session });
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getStockMovementSuggestionsRoute });
