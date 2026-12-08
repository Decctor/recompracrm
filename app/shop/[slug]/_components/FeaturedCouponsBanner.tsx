"use client";

import { COUPON_BENEFIT_TONES } from "@/components/Coupons/benefit-tones";
import FeaturedCouponCard, { FEATURED_COUPON_COVER_ASPECT } from "@/components/Coupons/FeaturedCouponCard";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { type TShopFeaturedCoupon, describeFeaturedCoupon, formatFeaturedMoney } from "@/lib/coupons/shop-featured";
import { buildShopCartLines } from "@/lib/shop/cart";
import { cn } from "@/lib/utils";
import { Check } from "lucide-react";
import Image from "next/image";
import { useMemo, useRef, useState } from "react";
import { useShop, useShopData } from "./ShopProvider";

/**
 * Faixa de cupons em destaque no topo da vitrine (`coupons.destaqueLojaDigital`). Cada tipo de
 * benefício tem ícone e tom próprios (`COUPON_BENEFIT_TONES`); o fundo suave convive com a cor
 * primária de qualquer loja. Com mais de um cupom, vira carrossel com o próximo aparecendo na borda.
 *
 * Basta um cupom com imagem de capa para todos virarem cards 3:1 (`FeaturedCouponCard` "cover"):
 * os que não têm capa usam o tom do benefício no mesmo tamanho, e o carrossel não muda de altura.
 * Sem nenhuma capa, fica a faixa baixa de sempre.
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
	const layout = coupons.some((coupon) => !!coupon.imagemCapaUrl) ? "cover" : "strip";
	// A capa é 3:1: na largura toda de um computador ela ocuparia meia tela.
	const cardWidth =
		layout === "cover"
			? hasMany
				? "w-[calc(100%-2rem)] snap-start sm:w-[30rem]"
				: "w-full sm:max-w-xl"
			: hasMany
				? "w-[calc(100%-2rem)] snap-start"
				: "w-full";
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
					<FeaturedCouponCard
						key={coupon.id}
						coupon={coupon}
						layout={layout}
						className={cardWidth}
						onClick={() => setOpenCouponId(coupon.id)}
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
				{coupon.imagemCapaUrl ? (
					<div className={cn("relative w-full overflow-hidden rounded-2xl bg-muted", FEATURED_COUPON_COVER_ASPECT)}>
						<Image src={coupon.imagemCapaUrl} alt="" fill sizes="(min-width: 640px) 36rem, 92vw" className="object-cover" />
					</div>
				) : null}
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
