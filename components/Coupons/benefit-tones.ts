import type { TCouponBenefitTypeEnum } from "@/schemas/enums";
import { BadgePercent, Coins, Gift, Layers, type LucideIcon, Tag, Truck } from "lucide-react";

/**
 * Ícone e tom de cada tipo de benefício de cupom. O ícone é o mesmo do builder de cupons
 * (`BENEFIT_CARDS` lê daqui); o tom é um dos `--benefit-*` de `styles/globals.css` (DESIGN.md §2,
 * "Tons de benefício").
 *
 * As classes vêm escritas por inteiro porque o Tailwind só gera as utilidades que encontra no
 * código: montar `bg-benefit-${tom}` em tempo de execução não geraria nenhuma.
 */
export type TCouponBenefitTone = {
	icon: LucideIcon;
	/** Rótulo para o cliente final ("Frete grátis", "Brinde"), não o nome técnico do builder. */
	customerLabel: string;
	/** Preenchimento sólido com o texto/ícone sobre ele. */
	solid: string;
	/** Fundo suave, texto sobre ele e borda do mesmo tom. */
	surface: string;
	/** Só a cor do texto/ícone sobre o fundo suave. */
	surfaceText: string;
	/** Preenchimento de barra de progresso ou ponto, no tom sólido. */
	fill: string;
};

export const COUPON_BENEFIT_TONES: Record<TCouponBenefitTypeEnum, TCouponBenefitTone> = {
	FRETE_GRATIS: {
		icon: Truck,
		customerLabel: "Frete grátis",
		solid: "bg-benefit-frete text-benefit-frete-foreground",
		surface: "bg-benefit-frete-surface text-benefit-frete-surface-foreground border-benefit-frete-surface-foreground/20",
		surfaceText: "text-benefit-frete-surface-foreground",
		fill: "bg-benefit-frete",
	},
	DESCONTO_PERCENTUAL: {
		icon: BadgePercent,
		customerLabel: "Desconto",
		solid: "bg-benefit-percentual text-benefit-percentual-foreground",
		surface: "bg-benefit-percentual-surface text-benefit-percentual-surface-foreground border-benefit-percentual-surface-foreground/20",
		surfaceText: "text-benefit-percentual-surface-foreground",
		fill: "bg-benefit-percentual",
	},
	DESCONTO_FIXO: {
		icon: Coins,
		customerLabel: "Desconto",
		solid: "bg-benefit-desconto text-benefit-desconto-foreground",
		surface: "bg-benefit-desconto-surface text-benefit-desconto-surface-foreground border-benefit-desconto-surface-foreground/20",
		surfaceText: "text-benefit-desconto-surface-foreground",
		fill: "bg-benefit-desconto",
	},
	PRECO_FIXO: {
		icon: Tag,
		customerLabel: "Preço especial",
		solid: "bg-benefit-preco text-benefit-preco-foreground",
		surface: "bg-benefit-preco-surface text-benefit-preco-surface-foreground border-benefit-preco-surface-foreground/20",
		surfaceText: "text-benefit-preco-surface-foreground",
		fill: "bg-benefit-preco",
	},
	COMPRE_X_LEVE_Y: {
		icon: Layers,
		customerLabel: "Leve mais",
		solid: "bg-benefit-quantidade text-benefit-quantidade-foreground",
		surface: "bg-benefit-quantidade-surface text-benefit-quantidade-surface-foreground border-benefit-quantidade-surface-foreground/20",
		surfaceText: "text-benefit-quantidade-surface-foreground",
		fill: "bg-benefit-quantidade",
	},
	BRINDE: {
		icon: Gift,
		customerLabel: "Brinde",
		solid: "bg-benefit-brinde text-benefit-brinde-foreground",
		surface: "bg-benefit-brinde-surface text-benefit-brinde-surface-foreground border-benefit-brinde-surface-foreground/20",
		surfaceText: "text-benefit-brinde-surface-foreground",
		fill: "bg-benefit-brinde",
	},
};
