import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { schedulePushForProduct } from "@/lib/integrations/ifood/sync/queue";
import { canEditProducts } from "@/lib/permissions/products";
import { withProductUpdateStamp } from "@/lib/products/update-stamp";
import { db } from "@/services/drizzle";
import { products } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

// ============================================================================
// Ativar ou inativar um produto direto da listagem. Rota focada (como `stock-tracking`): o PUT de
// /api/products substitui o cadastro inteiro e não serve para ligar um flag.
//
// `ativo` é o interruptor que todo catálogo de venda checa primeiro (`isProductVisibleInChannel`):
// inativo, o produto sai do PDV, das comandas, da loja e do iFood. Por isso a troca dispara o mesmo
// push do iFood que o cadastro completo.
// ============================================================================

const UpdateProductActivationInputSchema = z.object({
	productId: z.string({
		required_error: "ID do produto não informado.",
		invalid_type_error: "Tipo inválido para ID do produto.",
	}),
	ativo: z.boolean({
		required_error: "Situação do produto não informada.",
		invalid_type_error: "Tipo inválido para situação do produto.",
	}),
});
export type TUpdateProductActivationInput = z.infer<typeof UpdateProductActivationInputSchema>;

async function updateProductActivation({ input, session }: { input: TUpdateProductActivationInput; session: TAuthUserSession }) {
	const membership = session.membership;
	if (!membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const orgId = membership.organizacao.id;

	const [updated] = await db
		.update(products)
		.set(withProductUpdateStamp({ ativo: input.ativo }))
		.where(and(eq(products.id, input.productId), eq(products.organizacaoId, orgId)))
		.returning({ id: products.id, ativo: products.ativo });
	if (!updated) throw new createHttpError.NotFound("Produto não encontrado.");

	// Assíncrono de propósito (fila): a troca não pode falhar por indisponibilidade do iFood.
	await schedulePushForProduct({ orgId, produtoId: updated.id });

	return {
		data: { productId: updated.id, ativo: updated.ativo !== false },
		message: updated.ativo === false ? "Produto inativado." : "Produto ativado.",
	};
}
export type TUpdateProductActivationOutput = Awaited<ReturnType<typeof updateProductActivation>>;

async function updateProductActivationRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	if (!canEditProducts(session.membership.permissoes)) throw new createHttpError.Forbidden("Você não possui permissão para editar produtos.");

	const input = UpdateProductActivationInputSchema.parse(await request.json());
	const result = await updateProductActivation({ input, session });
	return NextResponse.json(result);
}

export const PUT = appApiHandler({ PUT: updateProductActivationRoute });
