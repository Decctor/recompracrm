import type { TCouponTargetEntity } from "@/services/drizzle/schema";
import type { TDeliveryModeEnum } from "@/schemas/enums";
import { itemMatchesTarget } from "./engine";

type TShopReachTarget = Pick<TCouponTargetEntity, "papel" | "produtoId" | "produtoVarianteId" | "grupo">;

export type TShopReachCoupon = {
	validacaoModo: "AUTOMATICA" | "MANUAL";
	beneficioTipo: string;
	beneficioAplicacao: string;
	beneficioCompreQuantidade?: number | null;
	beneficioLeveQuantidade?: number | null;
	condicaoModalidadesEntrega?: TDeliveryModeEnum[] | null;
	condicaoAlvosOperador: "TODOS" | "QUALQUER";
	alvos: TShopReachTarget[];
};

export type TShopReachCatalogProduct = { id: string; grupo?: string | null; variantes: Array<{ id: string }> };

export type TShopReachContext = {
	/** Modalidades que a loja atende hoje (retirada e/ou entrega ligadas nas configurações). */
	modalidadesOferecidas: TDeliveryModeEnum[];
	/** Taxa que este pedido pagaria se fosse entrega, sem cupom. */
	taxaEntregaSeEntrega: number;
	/** O cardápio da loja: só o que o cliente consegue pôr no carrinho, já sem itens sem preço. */
	produtos: TShopReachCatalogProduct[];
};

function catalogHasTarget(products: TShopReachCatalogProduct[], target: TShopReachTarget) {
	return products.some(
		(product) =>
			itemMatchesTarget({ produtoId: product.id, grupo: product.grupo }, target) ||
			product.variantes.some((variant) => itemMatchesTarget({ produtoId: product.id, produtoVarianteId: variant.id, grupo: product.grupo }, target)),
	);
}

/**
 * Cupom que nenhum ajuste no pedido da loja digital torna aplicável. A listagem da loja esconde
 * esses cupons em vez de mostrá-los no grupo "ainda não valem", que é só para o que o cliente
 * consegue resolver (valor mínimo, quantidade, adicionar um produto, trocar a modalidade).
 *
 * Complementa `isCouponOutOfReachForClient` (primeira compra), que depende do cliente e vale em
 * todas as superfícies; este depende da loja: modalidades, taxa de entrega e cardápio.
 */
export function isCouponOutOfReachInShop(coupon: TShopReachCoupon, context: TShopReachContext) {
	// O envio do pedido recusa cupom manual na loja digital.
	if (coupon.validacaoModo !== "AUTOMATICA") return true;

	// Cadastro incompleto: o motor recusaria qualquer carrinho.
	const giftTargets = coupon.alvos.filter((target) => target.papel === "BENEFICIADO");
	const eligibilityTargets = coupon.alvos.filter((target) => target.papel === "ELEGIVEL");
	if (coupon.beneficioTipo === "BRINDE" && (coupon.beneficioAplicacao !== "ITENS_ELEGIVEIS" || giftTargets.length === 0)) return true;
	if (coupon.beneficioTipo === "COMPRE_X_LEVE_Y") {
		const buy = coupon.beneficioCompreQuantidade ?? 0;
		const take = coupon.beneficioLeveQuantidade ?? 0;
		if (buy <= 0 || take - buy <= 0) return true;
	}

	// Modalidade que a loja não atende.
	const requiredModes = coupon.condicaoModalidadesEntrega ?? [];
	if (requiredModes.length > 0 && !requiredModes.some((mode) => context.modalidadesOferecidas.includes(mode))) return true;
	if (coupon.beneficioTipo === "FRETE_GRATIS") {
		if (!context.modalidadesOferecidas.includes("ENTREGA")) return true;
		// Nada a isentar: a loja não cobra taxa, ou o pedido já passou do "grátis acima de".
		if (!(context.taxaEntregaSeEntrega > 0)) return true;
	}

	// Produtos exigidos que não estão no cardápio.
	if (eligibilityTargets.length > 0) {
		const reachable = eligibilityTargets.filter((target) => catalogHasTarget(context.produtos, target));
		const satisfiable = coupon.condicaoAlvosOperador === "TODOS" ? reachable.length === eligibilityTargets.length : reachable.length > 0;
		if (!satisfiable) return true;
	}

	// Produtos beneficiados (ou de brinde) que não estão no cardápio.
	if (coupon.beneficioAplicacao === "ITENS_ELEGIVEIS") {
		const benefitScope = giftTargets.length > 0 ? giftTargets : eligibilityTargets;
		if (benefitScope.length > 0 && !benefitScope.some((target) => catalogHasTarget(context.produtos, target))) return true;
	}

	return false;
}
