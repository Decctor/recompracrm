import { resolveShopDeliveryFee } from "@/lib/shop/config";
import type { TShopSettingsConfiguration } from "@/schemas/shop";
import { db } from "@/services/drizzle";
import { couponRedemptions } from "@/services/drizzle/schema";
import { and, count, eq, inArray } from "drizzle-orm";
import { type TShopFeaturedCatalogProduct, type TShopFeaturedCoupon, resolveFeaturedTargetLabel, selectShopFeaturedCoupons } from "./shop-featured";

/**
 * Cupons em destaque para a vitrine da loja digital. Lê só os cupons marcados (o caso comum é
 * nenhum, e então não há contagem de resgates), e decide com as mesmas regras do checkout: a
 * disponibilidade do motor e o alcance na loja (`isCouponOutOfReachInShop`), avaliado com o
 * carrinho vazio — a taxa de entrega que o frete grátis isenta é a cobrada de quem ainda não
 * passou do "grátis acima de" da loja.
 */
export async function getShopFeaturedCoupons({
	orgId,
	configuracoes,
	products,
	now = new Date(),
}: {
	orgId: string;
	configuracoes: TShopSettingsConfiguration;
	products: Array<TShopFeaturedCatalogProduct & { grupo?: string | null }>;
	now?: Date;
}): Promise<TShopFeaturedCoupon[]> {
	const candidates = await db.query.coupons.findMany({
		where: (fields, { and, eq }) => and(eq(fields.organizacaoId, orgId), eq(fields.ativo, true), eq(fields.destaqueLojaDigital, true)),
		with: {
			alvos: { columns: { papel: true, produtoId: true, produtoVarianteId: true, grupo: true } },
			audiencias: { columns: { id: true } },
		},
	});
	if (candidates.length === 0) return [];

	const totals = await db
		.select({ cupomId: couponRedemptions.cupomId, total: count() })
		.from(couponRedemptions)
		.where(
			and(
				inArray(
					couponRedemptions.cupomId,
					candidates.map((coupon) => coupon.id),
				),
				eq(couponRedemptions.status, "UTILIZADO"),
			),
		)
		.groupBy(couponRedemptions.cupomId);

	const service = configuracoes.atendimento;
	const selected = selectShopFeaturedCoupons({
		coupons: candidates.map((coupon) => ({ ...coupon, quantidadeAudiencias: coupon.audiencias.length })),
		totalRedemptionsByCouponId: new Map(totals.map((row) => [row.cupomId, row.total])),
		reachContext: {
			modalidadesOferecidas: [...(service.retirada.ativo ? (["RETIRADA"] as const) : []), ...(service.entrega.ativo ? (["ENTREGA"] as const) : [])],
			taxaEntregaSeEntrega: resolveShopDeliveryFee({ configuracoes, modalidade: "ENTREGA", subtotalItens: 0 }),
			produtos: products,
		},
		now,
	});

	return selected.map((coupon) => ({
		id: coupon.id,
		titulo: coupon.titulo,
		descricao: coupon.descricao,
		imagemCapaUrl: coupon.imagemCapaUrl,
		beneficioTipo: coupon.beneficioTipo,
		beneficioAplicacao: coupon.beneficioAplicacao,
		beneficioValor: coupon.beneficioValor,
		beneficioDescontoMaximo: coupon.beneficioDescontoMaximo,
		beneficioCompreQuantidade: coupon.beneficioCompreQuantidade,
		beneficioLeveQuantidade: coupon.beneficioLeveQuantidade,
		condicaoValorMinimoVenda: coupon.condicaoValorMinimoVenda,
		condicaoQuantidadeMinimaItens: coupon.condicaoQuantidadeMinimaItens,
		condicaoModalidadesEntrega: coupon.condicaoModalidadesEntrega ?? [],
		condicaoPrimeiraCompra: coupon.condicaoPrimeiraCompra,
		condicaoAlvosOperador: coupon.condicaoAlvosOperador,
		condicaoCalendario: coupon.condicaoCalendario,
		limiteResgatesPorCliente: coupon.limiteResgatesPorCliente,
		vigenciaFim: coupon.vigenciaFim?.toISOString() ?? null,
		// Alvo fora do cardápio não vira rótulo: o alcance já garantiu que algum alvo está nele.
		alvos: coupon.alvos.flatMap((target) => {
			const rotulo = resolveFeaturedTargetLabel(target, products);
			return rotulo ? [{ papel: target.papel, rotulo }] : [];
		}),
	}));
}
