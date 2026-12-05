import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { canMoveInventory } from "@/lib/permissions/inventory";
import { canViewCosts } from "@/lib/permissions/sensitive-data";
import { getStockMovementItemsByIds, listStockMovementItems } from "@/lib/stock/movement-items";
import { ProductSearchQuerySchema } from "@/schemas/product-search";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const ITEMS_PAGE_SIZE = 48;

const GetStockMovementItemsInputSchema = z.object({
	search: ProductSearchQuerySchema,
	group: z
		.string({ invalid_type_error: "Tipo inválido para grupo." })
		.optional()
		.nullable()
		.transform((value) => (value ? value : null)),
	page: z
		.string({ invalid_type_error: "Tipo inválido para página." })
		.optional()
		.nullable()
		.transform((value) => (value ? Math.max(1, Number(value) || 1) : 1)),
	// Hidratação: só os produtos pedidos, sem busca nem página (produto vindo da página do produto).
	ids: z
		.string({ invalid_type_error: "Tipo inválido para IDs." })
		.optional()
		.nullable()
		.transform((value) => (value ? value.split(",").filter(Boolean) : [])),
});
export type TGetStockMovementItemsInput = z.input<typeof GetStockMovementItemsInputSchema>;
type TGetStockMovementItemsParsedInput = z.infer<typeof GetStockMovementItemsInputSchema>;

async function getStockMovementItems({ input, session }: { input: TGetStockMovementItemsParsedInput; session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	const canViewCost = canViewCosts(session.membership?.permissoes);

	if (input.ids.length > 0) {
		const items = await getStockMovementItemsByIds({ organizationId, ids: input.ids, canViewCost });
		return { data: { byIds: items, default: null }, message: "Itens encontrados com sucesso." };
	}

	const result = await listStockMovementItems({
		organizationId,
		search: input.search,
		group: input.group,
		page: input.page,
		pageSize: ITEMS_PAGE_SIZE,
		canViewCost,
	});
	return { data: { byIds: null, default: result }, message: "Itens encontrados com sucesso." };
}
export type TGetStockMovementItemsOutput = Awaited<ReturnType<typeof getStockMovementItems>>;

async function getStockMovementItemsRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	if (!canMoveInventory(session.membership.permissoes))
		throw new createHttpError.Forbidden("Você não possui permissão para lançar movimentações de estoque.");

	const searchParams = request.nextUrl.searchParams;
	const input = GetStockMovementItemsInputSchema.parse({
		search: searchParams.get("search"),
		group: searchParams.get("group"),
		page: searchParams.get("page"),
		ids: searchParams.get("ids"),
	});
	const result = await getStockMovementItems({ input, session });
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getStockMovementItemsRoute });
