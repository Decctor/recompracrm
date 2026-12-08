import type { TCouponBenefitTypeEnum } from "@/schemas/enums";
import { COUPON_BENEFIT_TONES } from "@/components/Coupons/benefit-tones";
import type { ComponentType } from "react";

/**
 * Benefit-first entry: the builder opens by asking "o que você quer oferecer?".
 * Each card maps directly to a `beneficioTipo`, in plain lojista language.
 * Includes a single selected free product per redemption.
 */
export type TBenefitCard = {
	id: TCouponBenefitTypeEnum;
	label: string;
	tagline: string;
	description: string;
	example: string;
	icon: ComponentType<{ className?: string }>;
};

export const BENEFIT_CARDS: TBenefitCard[] = [
	{
		id: "BRINDE",
		label: "Produto grátis",
		tagline: "Uma unidade de brinde",
		description: "O cliente escolhe um produto entre os brindes permitidos. Adicionais são cobrados à parte.",
		example: "Ex: escolha uma bebida grátis",
		icon: COUPON_BENEFIT_TONES.BRINDE.icon,
	},
	{
		id: "DESCONTO_PERCENTUAL",
		label: "Desconto percentual",
		tagline: "Uma % de desconto",
		description: "Tira uma porcentagem do valor. Você pode limitar o teto em reais.",
		example: "Ex: 10% de desconto, até R$ 50",
		icon: COUPON_BENEFIT_TONES.DESCONTO_PERCENTUAL.icon,
	},
	{
		id: "DESCONTO_FIXO",
		label: "Desconto em reais",
		tagline: "Um valor fixo de desconto",
		description: "Abate um valor fixo em reais da compra.",
		example: "Ex: R$ 25 de desconto",
		icon: COUPON_BENEFIT_TONES.DESCONTO_FIXO.icon,
	},
	{
		id: "FRETE_GRATIS",
		label: "Frete grátis",
		tagline: "A entrega sai de graça",
		description: "A taxa de entrega do pedido não é cobrada. Vale no PDV e na loja digital, em pedidos com entrega.",
		example: "Ex: frete grátis em compras acima de R$ 80",
		icon: COUPON_BENEFIT_TONES.FRETE_GRATIS.icon,
	},
	{
		id: "PRECO_FIXO",
		label: "Preço fixo",
		tagline: "Um preço promocional por unidade",
		description: "Define um preço único por unidade dos produtos escolhidos.",
		example: "Ex: qualquer camiseta por R$ 39,90",
		icon: COUPON_BENEFIT_TONES.PRECO_FIXO.icon,
	},
	{
		id: "COMPRE_X_LEVE_Y",
		label: "Leve mais, pague menos",
		tagline: "Leve X e pague Y",
		description: "O cliente leva uma quantidade e paga por outra menor.",
		example: "Ex: leve 3, pague 2",
		icon: COUPON_BENEFIT_TONES.COMPRE_X_LEVE_Y.icon,
	},
];

export function getBenefitCard(type: TCouponBenefitTypeEnum | null | undefined): TBenefitCard | null {
	if (!type) return null;
	return BENEFIT_CARDS.find((card) => card.id === type) ?? null;
}

// Benefit types whose discount necessarily applies to specific eligible items.
// For these we force `beneficioAplicacao = ITENS_ELEGIVEIS` and hide the choice.
export const ITEM_SCOPED_BENEFITS: TCouponBenefitTypeEnum[] = ["PRECO_FIXO", "COMPRE_X_LEVE_Y", "BRINDE"];

export function benefitIsItemScoped(type: TCouponBenefitTypeEnum): boolean {
	return ITEM_SCOPED_BENEFITS.includes(type);
}
