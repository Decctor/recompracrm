import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { canAdjustInventory } from "@/lib/permissions/inventory";
import { canEditProducts } from "@/lib/permissions/products";
import { withProductUpdateStamp } from "@/lib/products/update-stamp";
import { applyStockMovement } from "@/lib/stock/apply-stock-movement";
import { db } from "@/services/drizzle";
import { productVariants, products } from "@/services/drizzle/schema";
import { and, count, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

// ============================================================================
// Ativação do rastreamento de estoque de um produto, direto da listagem de estoque.
// Rota focada (como `stock-deduction`): o PUT de /api/products substitui o cadastro inteiro e
// não serve para ligar um flag.
//
// O saldo de um produto sem rastreamento é um número sem livro-razão — pode estar desatualizado.
// Por isso a ativação pede a contagem atual: a diferença para o saldo gravado vira um AJUSTE, e o
// histórico do produto começa num ponto conhecido.
//
// Produto com variantes ativas fica de fora: o saldo vive em cada variante, e o rastreamento é
// decidido variante por variante no cadastro.
// ============================================================================

const EnableProductStockTrackingInputSchema = z.object({
	productId: z.string({
		required_error: "ID do produto não informado.",
		invalid_type_error: "Tipo inválido para ID do produto.",
	}),
	quantidadeInicial: z
		.number({
			required_error: "Saldo inicial não informado.",
			invalid_type_error: "Tipo inválido para saldo inicial.",
		})
		.min(0, "O saldo inicial não pode ser negativo."),
});
export type TEnableProductStockTrackingInput = z.infer<typeof EnableProductStockTrackingInputSchema>;

async function enableProductStockTracking({ input, session }: { input: TEnableProductStockTrackingInput; session: TAuthUserSession }) {
	const membership = session.membership;
	if (!membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const orgId = membership.organizacao.id;

	return db.transaction(async (tx) => {
		// Saldo lido com trava: o AJUSTE é calculado por delta sobre ele.
		const [product] = await tx
			.select({ id: products.id, quantidade: products.quantidade, rastreamentoEstoqueAtivo: products.rastreamentoEstoqueAtivo })
			.from(products)
			.where(and(eq(products.id, input.productId), eq(products.organizacaoId, orgId)))
			.for("update");
		if (!product) throw new createHttpError.NotFound("Produto não encontrado.");
		if (product.rastreamentoEstoqueAtivo) throw new createHttpError.Conflict("O rastreamento de estoque deste produto já está ativo.");

		const [activeVariants] = await tx
			.select({ count: count() })
			.from(productVariants)
			.where(and(eq(productVariants.produtoId, product.id), eq(productVariants.organizacaoId, orgId), eq(productVariants.ativo, true)));
		if ((activeVariants?.count ?? 0) > 0) {
			throw new createHttpError.BadRequest("Este produto tem variantes: ative o rastreamento de cada variante no cadastro do produto.");
		}

		const delta = input.quantidadeInicial - (product.quantidade ?? 0);
		// Informar um saldo diferente do gravado é um ajuste de estoque: mesma autoridade da recontagem.
		if (delta !== 0 && !canAdjustInventory(membership.permissoes)) {
			throw new createHttpError.Forbidden("Você não possui permissão para ajustar o estoque. Ative mantendo o saldo atual.");
		}

		// Flag antes do movimento: `applyStockMovement` ignora produto sem rastreamento.
		await tx
			.update(products)
			.set(withProductUpdateStamp({ rastreamentoEstoqueAtivo: true }))
			.where(and(eq(products.id, product.id), eq(products.organizacaoId, orgId)));

		if (delta !== 0) {
			await applyStockMovement({
				trx: tx,
				organizationId: orgId,
				userId: session.user.id,
				produtoId: product.id,
				produtoVarianteId: null,
				signedQuantity: delta,
				movementType: "AJUSTE",
				reason: "Início do rastreamento de estoque",
				unitCost: null,
				validateSufficientStock: false,
				origin: "MANUAL",
			});
		}

		return {
			data: { productId: product.id, saldoAnterior: product.quantidade ?? 0, saldoAtual: input.quantidadeInicial },
			message: "Rastreamento de estoque ativado com sucesso.",
		};
	});
}
export type TEnableProductStockTrackingOutput = Awaited<ReturnType<typeof enableProductStockTracking>>;

async function enableProductStockTrackingRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	if (!canEditProducts(session.membership.permissoes)) throw new createHttpError.Forbidden("Você não possui permissão para editar produtos.");

	const input = EnableProductStockTrackingInputSchema.parse(await request.json());
	const result = await enableProductStockTracking({ input, session });
	return NextResponse.json(result);
}

export const PUT = appApiHandler({ PUT: enableProductStockTrackingRoute });
