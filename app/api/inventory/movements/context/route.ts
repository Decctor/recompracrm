import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { canMoveInventory } from "@/lib/permissions/inventory";
import { canViewCosts } from "@/lib/permissions/sensitive-data";
import { getStockMovementItemsContext } from "@/lib/stock/movement-items";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const MAX_CONTEXT_ITEMS = 200;

const GetStockMovementContextInputSchema = z.object({
	// `produtoId:varianteId` separados por vírgula; variante vazia = saldo do próprio produto.
	items: z
		.string({ required_error: "Itens não informados.", invalid_type_error: "Tipo inválido para itens." })
		.transform((value) =>
			value
				.split(",")
				.filter(Boolean)
				.map((entry) => {
					const [productId, productVariantId] = entry.split(":");
					return { productId: productId ?? "", productVariantId: productVariantId ? productVariantId : null };
				})
				.filter((entity) => !!entity.productId),
		)
		.pipe(z.array(z.object({ productId: z.string(), productVariantId: z.string().nullable() })).max(MAX_CONTEXT_ITEMS, "Itens demais de uma vez.")),
	movementDate: z
		.string({ invalid_type_error: "Tipo inválido para data da movimentação." })
		.optional()
		.nullable()
		.transform((value) => (value ? new Date(value) : null))
		.refine((value) => value == null || !Number.isNaN(value.getTime()), { message: "Data da movimentação inválida." }),
});
export type TGetStockMovementContextInput = z.infer<typeof GetStockMovementContextInputSchema>;

async function getStockMovementContext({ input, session }: { input: TGetStockMovementContextInput; session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	const itens = await getStockMovementItemsContext({
		organizationId,
		entities: input.items,
		movementDate: input.movementDate,
		canViewCost: canViewCosts(session.membership?.permissoes),
	});
	return { data: { itens }, message: "Contexto dos itens encontrado com sucesso." };
}
export type TGetStockMovementContextOutput = Awaited<ReturnType<typeof getStockMovementContext>>;

async function getStockMovementContextRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	if (!canMoveInventory(session.membership.permissoes))
		throw new createHttpError.Forbidden("Você não possui permissão para lançar movimentações de estoque.");

	const searchParams = request.nextUrl.searchParams;
	const input = GetStockMovementContextInputSchema.parse({
		items: searchParams.get("items"),
		movementDate: searchParams.get("movementDate"),
	});
	const result = await getStockMovementContext({ input, session });
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getStockMovementContextRoute });
