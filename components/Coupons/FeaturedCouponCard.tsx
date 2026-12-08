"use client";

import { COUPON_BENEFIT_TONES } from "@/components/Coupons/benefit-tones";
import { type TShopFeaturedCoupon, describeFeaturedCoupon } from "@/lib/coupons/shop-featured";
import { cn } from "@/lib/utils";
import { ChevronRight } from "lucide-react";
import Image from "next/image";

/**
 * Proporção da capa do cupom na vitrine. O cadastro recomenda 1200×400 para a foto não ser cortada.
 */
export const FEATURED_COUPON_COVER_ASPECT = "aspect-[3/1]";

type FeaturedCouponCardProps = {
	coupon: TShopFeaturedCoupon;
	/**
	 * `strip`: a faixa baixa, sem imagem — o padrão quando nenhum cupom em destaque tem capa.
	 * `cover`: o card 3:1. Com `imagemCapaUrl`, a foto no fundo; sem ela, o tom do benefício, para o
	 * carrossel ter cards da mesma altura quando só alguns cupons têm capa.
	 */
	layout: "strip" | "cover";
	className?: string;
	/** Sem `onClick` o card é só uma prévia (cadastro do cupom) e não vira botão. */
	onClick?: () => void;
};

/**
 * Um cupom em destaque como a loja digital mostra. O texto sai sempre do próprio cupom
 * (`describeFeaturedCoupon`), mesmo sobre a foto: a capa ilustra, não promete.
 */
export default function FeaturedCouponCard({ coupon, layout, className, onClick }: FeaturedCouponCardProps) {
	const tone = COUPON_BENEFIT_TONES[coupon.beneficioTipo];
	const Icon = tone.icon;
	const { resumo } = describeFeaturedCoupon(coupon);
	const Comp = onClick ? "button" : "div";
	const interactive = onClick ? "text-left transition-[filter] active:brightness-95" : "";

	if (layout === "strip") {
		return (
			<Comp
				type={onClick ? "button" : undefined}
				onClick={onClick}
				className={cn("flex min-h-16 shrink-0 items-center gap-3 rounded-2xl border px-3.5 py-3", tone.surface, interactive, className)}
			>
				<span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", tone.solid)}>
					<Icon className="size-5" aria-hidden />
				</span>
				<span className="flex min-w-0 flex-1 flex-col gap-0.5">
					<span className="truncate text-[15px] font-black leading-tight">{coupon.titulo}</span>
					<span className="line-clamp-2 text-xs font-medium leading-snug">{resumo}</span>
				</span>
				<ChevronRight className="size-4 shrink-0" aria-hidden />
			</Comp>
		);
	}

	const hasImage = !!coupon.imagemCapaUrl;
	return (
		<Comp
			type={onClick ? "button" : undefined}
			onClick={onClick}
			className={cn(
				"relative flex shrink-0 flex-col overflow-hidden rounded-2xl border",
				FEATURED_COUPON_COVER_ASPECT,
				hasImage ? "border-transparent bg-muted text-white" : tone.surface,
				interactive,
				className,
			)}
		>
			{hasImage ? (
				<>
					<Image src={coupon.imagemCapaUrl ?? ""} alt="" fill sizes="(min-width: 640px) 36rem, 92vw" className="object-cover" />
					{/* Escurece de baixo para cima: o texto fica legível em qualquer foto e o topo segue visível. */}
					<span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/0" />
				</>
			) : (
				<Icon aria-hidden className="absolute -top-4 -right-4 size-28 opacity-15" />
			)}
			<span className="relative mt-auto flex w-full items-end gap-3 p-3.5">
				<span className="flex min-w-0 flex-1 flex-col gap-1">
					<span className={cn("inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wider", tone.solid)}>
						<Icon className="size-3" aria-hidden />
						{tone.customerLabel}
					</span>
					<span className={cn("truncate text-base font-black leading-tight", hasImage && "[text-shadow:0_1px_2px_rgb(0_0_0/0.4)]")}>
						{coupon.titulo}
					</span>
					<span className="line-clamp-2 text-xs font-medium leading-snug">{resumo}</span>
				</span>
				<ChevronRight className="size-4 shrink-0" aria-hidden />
			</span>
		</Comp>
	);
}
