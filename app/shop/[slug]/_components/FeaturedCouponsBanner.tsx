"use client";

import { COUPON_BENEFIT_TONES } from "@/components/Coupons/benefit-tones";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { type TShopFeaturedCoupon, describeFeaturedCoupon, formatFeaturedMoney } from "@/lib/coupons/shop-featured";
import { buildShopCartLines } from "@/lib/shop/cart";
import { cn } from "@/lib/utils";
import { Check, ChevronRight } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useShop, useShopData } from "./ShopProvider";

/**
 * Faixa de cupons em destaque no topo da vitrine (`coupons.destaqueLojaDigital`). Cada tipo de
 * benefício tem ícone e tom próprios (`COUPON_BENEFIT_TONES`); o fundo suave convive com a cor
 * primária de qualquer loja. Com mais de um cupom, vira carrossel com o próximo aparecendo na borda.
 *
 * Só informa: o cupom é escolhido no fechamento do pedido, como qualquer outro.
 */
export default function FeaturedCouponsBanner() {
	const { catalog } = useShopData();
	const coupons = catalog.featuredCoupons;
	const [activeIndex, setActiveIndex] = useState(0);
	const [openCouponId, setOpenCouponId] = useState<string | null>(null);
	const scrollerRef = useRef<HTMLDivElement>(null);

	if (coupons.length === 0) return null;
	const hasMany = coupons.length > 1;
	const openCoupon = coupons.find((coupon) => coupon.id === openCouponId) ?? null;

	const handleScroll = () => {
		const scroller = scrollerRef.current;
		const first = scroller?.firstElementChild as HTMLElement | null;
		if (!scroller || !first) return;
		const step = first.offsetWidth + 8;
		setActiveIndex(Math.min(coupons.length - 1, Math.round(scroller.scrollLeft / step)));
	};

	return (
		<section aria-label="Promoções da loja" className="mt-3 flex flex-col gap-2">
			<div
				ref={scrollerRef}
				onScroll={hasMany ? handleScroll : undefined}
				className={cn("flex gap-2 px-3 sm:px-4", hasMany && "snap-x snap-mandatory overflow-x-auto scroll-px-3 [scrollbar-width:none] sm:scroll-px-4")}
			>
				{coupons.map((coupon) => (
					<FeaturedCouponStrip
						key={coupon.id}
						coupon={coupon}
						className={hasMany ? "w-[calc(100%-2rem)] snap-start" : "w-full"}
						onOpen={() => setOpenCouponId(coupon.id)}
					/>
				))}
			</div>
			{hasMany ? (
				<div className="flex justify-center gap-1.5" aria-hidden>
					{coupons.map((coupon, index) => (
						<span key={coupon.id} className={cn("h-1.5 rounded-full transition-all", index === activeIndex ? "w-4 bg-foreground" : "w-1.5 bg-border")} />
					))}
				</div>
			) : null}
			<Drawer open={!!openCoupon} onOpenChange={(open) => !open && setOpenCouponId(null)}>
				<DrawerContent className="flex max-h-[92dvh] flex-col">
					{openCoupon ? <FeaturedCouponDetails coupon={openCoupon} onClose={() => setOpenCouponId(null)} /> : null}
				</DrawerContent>
			</Drawer>
		</section>
	);
}

function FeaturedCouponStrip({ coupon, className, onOpen }: { coupon: TShopFeaturedCoupon; className?: string; onOpen: () => void }) {
	const tone = COUPON_BENEFIT_TONES[coupon.beneficioTipo];
	const Icon = tone.icon;
	const { resumo } = describeFeaturedCoupon(coupon);

	return (
		<button
			type="button"
			onClick={onOpen}
			className={cn(
				"flex min-h-16 shrink-0 items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-[filter] active:brightness-95",
				tone.surface,
				className,
			)}
		>
			<span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", tone.solid)}>
				<Icon className="size-5" aria-hidden />
			</span>
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="truncate text-[15px] font-black leading-tight">{coupon.titulo}</span>
				<span className="line-clamp-2 text-xs font-medium leading-snug">{resumo}</span>
			</span>
			<ChevronRight className="size-4 shrink-0" aria-hidden />
		</button>
	);
}

/** Corpo da gaveta: só ele lê o carrinho, para a faixa não re-renderizar a cada item adicionado. */
function FeaturedCouponDetails({ coupon, onClose }: { coupon: TShopFeaturedCoupon; onClose: () => void }) {
	const { catalog, orderState } = useShop();
	const tone = COUPON_BENEFIT_TONES[coupon.beneficioTipo];
	const Icon = tone.icon;
	const { resumo, regras } = describeFeaturedCoupon(coupon);

	const { items } = orderState.state.cart;
	const subtotal = useMemo(
		() => buildShopCartLines(items, catalog.products).reduce((sum, line) => sum + line.lineTotal, 0),
		[items, catalog.products],
	);
	const minValue = coupon.condicaoValorMinimoVenda ?? 0;
	const showProgress = minValue > 0 && subtotal > 0;
	const missing = Math.max(0, minValue - subtotal);

	return (
		<>
			<DrawerHeader className="gap-3 text-left">
				<div className="flex items-center gap-3">
					<span className={cn("flex size-12 shrink-0 items-center justify-center rounded-2xl", tone.solid)}>
						<Icon className="size-6" aria-hidden />
					</span>
					<span className={cn("rounded-full border px-2.5 py-1 text-xs font-black uppercase tracking-wider", tone.surface)}>{tone.customerLabel}</span>
				</div>
				<DrawerTitle className="text-2xl font-black leading-tight">{coupon.titulo}</DrawerTitle>
				<DrawerDescription className="text-sm font-semibold text-foreground">{resumo}</DrawerDescription>
				{coupon.descricao ? <p className="text-pretty text-sm leading-relaxed text-muted-foreground">{coupon.descricao}</p> : null}
			</DrawerHeader>

			<div className="flex flex-col gap-4 overflow-y-auto px-4">
				{showProgress ? (
					<div className={cn("flex flex-col gap-2 rounded-2xl border p-3.5", tone.surface)}>
						<p className="text-sm font-black">
							{missing > 0 ? `Faltam ${formatFeaturedMoney(missing)} para usar este cupom` : "Seu carrinho já atinge o valor mínimo"}
						</p>
						<div className="h-2 overflow-hidden rounded-full bg-background">
							<div className={cn("h-full rounded-full", tone.fill)} style={{ width: `${Math.min(100, (subtotal / minValue) * 100)}%` }} />
						</div>
						<p className="text-xs font-medium">Seu carrinho: {formatFeaturedMoney(subtotal)}</p>
					</div>
				) : null}

				{regras.length > 0 ? (
					<ul className="flex flex-col gap-2.5">
						{regras.map((regra) => (
							<li key={regra} className="flex items-start gap-2.5 text-sm">
								<Check className={cn("mt-0.5 size-4 shrink-0", tone.surfaceText)} strokeWidth={2.5} aria-hidden />
								<span>{regra}</span>
							</li>
						))}
					</ul>
				) : null}

				<p className="text-pretty text-xs leading-relaxed text-muted-foreground">Você escolhe este cupom ao fechar o pedido, na etapa de benefícios.</p>
			</div>

			<DrawerFooter>
				<Button variant="brand" className="h-12 rounded-2xl text-base font-black" onClick={onClose}>
					Continuar comprando
				</Button>
			</DrawerFooter>
		</>
	);
}
