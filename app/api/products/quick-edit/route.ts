import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { schedulePushForProduct } from "@/lib/integrations/ifood/sync/queue";
import { canEditProducts } from "@/lib/permissions/products";
import { describeCatalogOrigin, resolveProductCatalogOrigin } from "@/lib/products/catalog-sync-owner";
import { loadOrganizationCatalogOrigin } from "@/lib/products/load-catalog-origin";
import { withProductUpdateStamp } from "@/lib/products/update-stamp";
import { db } from "@/services/drizzle";
import { products } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

// ============================================================================
// Edição rápida, direto do card da listagem de produtos: situação (`ativo`) e grupo. Rota focada
// (como `stock-tracking`): o PUT de /api/products substitui o cadastro inteiro e não serve para
// trocar um campo.
//
// - `ativo` é o interruptor que todo catálogo de venda checa primeiro (`isProductVisibleInChannel`):
//   inativo, o produto sai do PDV, das comandas, da loja e do iFood.
// - `grupo` é texto livre (não há entidade de grupo); vazio = sem grupo, como no cadastro.
//
// Produto que uma sincronização de catálogo regrava é recusado: a mudança voltaria na sincronização
// seguinte (ver `lib/products/catalog-sync-owner.ts`). A troca agenda o mesmo push do iFood que o
// cadastro completo.
// ============================================================================

const QuickEditProductInputSchema = z.object({
	productId: z.string({
		required_error: "ID do produto não informado.",
		invalid_type_error: "Tipo inválido para ID do produto.",
	}),
	changes: z
		.object({
			ativo: z.boolean({ invalid_type_error: "Tipo inválido para situação do produto." }).optional(),
			grupo: z
				.string({ invalid_type_error: "Tipo inválido para grupo do produto." })
				.trim()
				.max(255, { message: "O nome do grupo pode ter no máximo 255 caracteres." })
				.optional(),
		})
		.refine((changes) => changes.ativo !== undefined || changes.grupo !== undefined, { message: "Nenhuma alteração informada." }),
});
export type TQuickEditProductInput = z.infer<typeof QuickEditProductInputSchema>;

async function quickEditProduct({ input, session }: { input: TQuickEditProductInput; session: TAuthUserSession }) {
	const membership = session.membership;
	if (!membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const orgId = membership.organizacao.id;

	const product = await db.query.products.findFirst({
		where: (fields, { and, eq }) => and(eq(fields.id, input.productId), eq(fields.organizacaoId, orgId)),
		columns: { id: true, dataUltimaSincronizacao: true },
	});
	if (!product) throw new createHttpError.NotFound("Produto não encontrado.");

	const origin = resolveProductCatalogOrigin({
		dataUltimaSincronizacao: product.dataUltimaSincronizacao,
		organizationOrigin: await loadOrganizationCatalogOrigin({ executor: db, organizationId: orgId }),
	});
	if (origin) {
		throw new createHttpError.Conflict(`Produto gerenciado ${describeCatalogOrigin(origin)}. Altere por lá; a próxima sincronização traz a mudança.`);
	}

	const [updated] = await db
		.update(products)
		.set(withProductUpdateStamp({ ativo: input.changes.ativo, grupo: input.changes.grupo }))
		.where(and(eq(products.id, product.id), eq(products.organizacaoId, orgId)))
		.returning({ id: products.id, ativo: products.ativo, grupo: products.grupo });
	if (!updated) throw new createHttpError.NotFound("Produto não encontrado.");

	// Assíncrono de propósito (fila): a troca não pode falhar por indisponibilidade do iFood.
	await schedulePushForProduct({ orgId, produtoId: updated.id });

	return {
		data: { productId: updated.id, ativo: updated.ativo !== false, grupo: updated.grupo },
		message: "Produto atualizado.",
	};
}
export type TQuickEditProductOutput = Awaited<ReturnType<typeof quickEditProduct>>;

async function quickEditProductRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	if (!canEditProducts(session.membership.permissoes)) throw new createHttpError.Forbidden("Você não possui permissão para editar produtos.");

	const input = QuickEditProductInputSchema.parse(await request.json());
	const result = await quickEditProduct({ input, session });
	return NextResponse.json(result);
}

export const PATCH = appApiHandler({ PATCH: quickEditProductRoute });
