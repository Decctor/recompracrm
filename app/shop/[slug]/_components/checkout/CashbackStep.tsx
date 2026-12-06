"use client";

import { getCashbackRedemptionMinimumBlockReason } from "@/lib/cashback/client-position";
import { getShopCashbackCapabilities } from "@/lib/shop/checkout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { MAX_REWARD_REDEMPTION_QUANTITY_PER_LINE } from "@/lib/sales/sale-reward-snapshot";
import { formatCashbackValue, formatToMoney } from "@/lib/formatting";
import { type TShopAvailableCoupon, useShopAvailableCoupons, useShopAvailableRewards, useShopClientLookup } from "@/lib/queries/shop";
import CouponRemovalAction from "@/components/Coupons/CouponRemovalAction";
import CouponGiftChoices from "@/components/Coupons/CouponGiftChoices";
import { filterCouponGiftProducts, type TCouponGiftOption } from "@/lib/coupons/gifts";
import { resolveAppliedCouponEvaluation } from "@/lib/coupons/gifts";
import { readAppliedCouponWaivedDeliveryFee, reconcileAppliedCouponValues, resolveAppliedCouponValues } from "@/lib/coupons/free-shipping";
import { buildShopCartLines } from "@/lib/shop/cart";
import { resolveShopDeliveryFee } from "@/lib/shop/config";
import { isCouponOutOfReachInShop } from "@/lib/coupons/shop-reach";
import { HAPTICS, triggerHaptic } from "@/lib/shop/haptics";
import { ArrowRight, BadgePercent, Gift, Info, Loader2, Minus, Plus, Ticket } from "lucide-react";
import Image from "next/image";
import { useEffect, useMemo } from "react";
import { toast } from "sonner";
import { useShop } from "../ShopProvider";

type CashbackStepProps = {
	onNext: () => void;
};

/** Aplica com um toque agora: AUTOMATICA e elegível, ou brinde com algum item do carrinho elegível. */
function isCouponApplicableNow(coupon: TShopAvailableCoupon) {
	if (coupon.validacaoModo !== "AUTOMATICA") return false;
	return !!coupon.avaliacao?.elegivel || coupon.brindes.some((option) => option.avaliacao.elegivel);
}

function formatCouponBenefit(coupon: TShopAvailableCoupon) {
	if (coupon.beneficioTipo === "DESCONTO_FIXO") return `${formatToMoney(coupon.beneficioValor ?? 0)} de desconto`;
	if (coupon.beneficioTipo === "DESCONTO_PERCENTUAL")
		return `${coupon.beneficioValor ?? 0}% de desconto${coupon.beneficioDescontoMaximo ? `, máximo ${formatToMoney(coupon.beneficioDescontoMaximo)}` : ""}`;
	if (coupon.beneficioTipo === "PRECO_FIXO") return `Preço fixo de ${formatToMoney(coupon.beneficioValor ?? 0)}`;
	if (coupon.beneficioTipo === "COMPRE_X_LEVE_Y") return `Leve ${coupon.beneficioLeveQuantidade ?? 0}, pague ${coupon.beneficioCompreQuantidade ?? 0}`;
	if (coupon.beneficioTipo === "FRETE_GRATIS") return "Entrega grátis";
	return "Brinde";
}

export default function CashbackStep({ onNext }: CashbackStepProps) {
	const { orgId, catalog, orderState } = useShop();
	const { customer, cashback, cart, coupon, reward, delivery } = orderState.state;

	const { data: lookupData } = useShopClientLookup({
		orgId,
		telefone: customer.telefone,
	});

	const cartLines = useMemo(
		() => buildShopCartLines(cart.items, catalog.products, orderState.state.coupon.resgate?.brinde),
		[cart.items, catalog.products, orderState.state.coupon.resgate?.brinde],
	);

	const subtotal = useMemo(() => cartLines.reduce((sum, line) => sum + line.lineTotal, 0), [cartLines]);
	const cartItemsForCoupon = useMemo(
		() =>
			cartLines.map((line) => ({
				chave: line.tempId,
				valorUnitarioBase: line.unitPrice,
				produtoId: line.produtoId,
				produtoVarianteId: line.produtoVarianteId,
				quantidade: line.quantidade,
				valorVendaUnitario: line.unitFinal,
			})),
		[cartLines],
	);

	const { data: availableCoupons, isLoading: isLoadingCoupons } = useShopAvailableCoupons({
		orgId,
		clienteId: customer.id ?? null,
		itens: cartItemsForCoupon,
		entregaModalidade: delivery.modalidade,
	});
	const program = catalog.cashbackProgram;
	const programCapabilities = getShopCashbackCapabilities(program);
	// Cliente novo chega aqui só pelos cupons: sem cadastro não há saldo a usar nem a mostrar.
	const supportsCashbackDiscount = !!customer.id && programCapabilities.descontoCashback;
	const supportsRewards = !!customer.id && programCapabilities.recompensas;
	// Sem a modalidade não há o que listar — a rota faria 4 queries para devolver lista vazia.
	const { data: rewardsData, isLoading: isLoadingRewards } = useShopAvailableRewards({
		orgId,
		clienteId: customer.id ?? null,
		enabled: supportsRewards,
	});
	const balance = lookupData?.client?.saldos?.[0]?.saldoValorDisponivel ?? 0;
	const appliedCoupon = coupon.resgate;
	const couponDiscount = appliedCoupon?.valorDesconto ?? 0;
	// Frete grátis não abate dos itens: isenta a taxa de entrega, somada só na revisão do pedido.
	const waivedDeliveryFee = readAppliedCouponWaivedDeliveryFee(appliedCoupon);
	const valueBeforeCashback = Math.max(0, subtotal - couponDiscount);

	// "A partir de": abaixo do mínimo da compra o cashback não vira desconto. O servidor confere o mesmo.
	const minimumReason = program && supportsCashbackDiscount ? getCashbackRedemptionMinimumBlockReason({ program, valueBeforeCashback }) : null;
	const maxRedemption = useMemo(() => {
		if (!program || !supportsCashbackDiscount || minimumReason) return 0;

		let limit = balance;

		if (program.resgateLimiteTipo === "FIXO" && program.resgateLimiteValor) {
			limit = Math.min(limit, program.resgateLimiteValor);
		} else if (program.resgateLimiteTipo === "PERCENTUAL" && program.resgateLimiteValor) {
			limit = Math.min(limit, (valueBeforeCashback * program.resgateLimiteValor) / 100);
		}

		return Math.min(limit, valueBeforeCashback);
	}, [program, supportsCashbackDiscount, minimumReason, balance, valueBeforeCashback]);

	// Débito total das recompensas selecionadas e saldo restante: "cabe mais uma?" é sempre
	// contra o restante — o `elegivel` do servidor só sabe do saldo cheio.
	const rewardsTotal = useMemo(() => reward.resgates.reduce((sum, line) => sum + line.valor * line.quantidade, 0), [reward.resgates]);
	const rewardsBalance = rewardsData?.saldoValorDisponivel ?? 0;
	const rewardsRemaining = rewardsBalance - rewardsTotal;

	const { updateRewardValues, removeReward, clearRewards } = orderState;
	useEffect(() => {
		if (reward.resgates.length === 0 || !rewardsData) return;
		let removed = false;
		for (const applied of reward.resgates) {
			const freshReward = rewardsData.rewards.find((item) => item.id === applied.recompensaId);
			if (!freshReward) {
				removeReward(applied.recompensaId);
				removed = true;
				continue;
			}
			// Tolerância de centavo (mesma régua do PDV): !== estrito em float re-dispararia a
			// atualização a cada refetch.
			if (Math.abs(freshReward.valor - applied.valor) > 0.01 || Math.abs(freshReward.valorVenda - applied.valorVenda) > 0.01) {
				updateRewardValues(applied.recompensaId, { valor: freshReward.valor, valorVenda: freshReward.valorVenda });
			}
		}
		if (removed) {
			toast.warning("Uma recompensa selecionada deixou de estar disponível e foi removida.");
			return;
		}
		const total = reward.resgates.reduce((sum, line) => sum + line.valor * line.quantidade, 0);
		if (total > rewardsData.saldoValorDisponivel + 0.01) {
			clearRewards();
			toast.warning("Seu saldo não cobre mais as recompensas selecionadas; a seleção foi removida.");
		}
	}, [reward.resgates, rewardsData, updateRewardValues, removeReward, clearRewards]);

	useEffect(() => {
		if (cashback.resgateSolicitado > maxRedemption) {
			orderState.updateCashback({ resgateSolicitado: maxRedemption });
		}
	}, [cashback.resgateSolicitado, maxRedemption, orderState.updateCashback]);

	useEffect(() => {
		if (!appliedCoupon || !availableCoupons) return;
		const freshCoupon = availableCoupons.find((item) => item.id === appliedCoupon.cupomId);
		const evaluation = resolveAppliedCouponEvaluation(freshCoupon, appliedCoupon);
		if (!freshCoupon || freshCoupon.validacaoModo !== "AUTOMATICA" || !evaluation?.elegivel) {
			orderState.updateCoupon(null);
			toast.warning("O cupom aplicado deixou de valer para o carrinho atual e foi removido.");
			return;
		}
		const reconciledCoupon = reconcileAppliedCouponValues(appliedCoupon, evaluation);
		if (reconciledCoupon !== appliedCoupon) orderState.updateCoupon(reconciledCoupon);
	}, [appliedCoupon, availableCoupons, orderState.updateCoupon]);

	// Benefícios são mutuamente exclusivos (o estado limpa os irmãos ao aplicar um) — sem o aviso,
	// o cliente perderia uma recompensa de R$ 60 ao tocar num cupom de R$ 5 sem entender por quê.
	const notifyRewardReplaced = () => {
		if (reward.resgates.length > 0) toast.info("O resgate de recompensas foi removido: ele não pode ser combinado com outros benefícios.");
	};

	const handleSliderChange = (value: number[]) => {
		const resgateSolicitado = Math.min(value[0], maxRedemption);
		if (resgateSolicitado > 0) notifyRewardReplaced();
		orderState.updateCashback({ resgateSolicitado });
	};

	const handleInputChange = (value: string) => {
		const numValue = Number.parseFloat(value.replace(/[^\d.,]/g, "").replace(",", ".")) || 0;
		const resgateSolicitado = Math.min(Math.max(0, numValue), maxRedemption);
		if (resgateSolicitado > 0) notifyRewardReplaced();
		orderState.updateCashback({ resgateSolicitado });
	};

	// O selo "N disponíveis" conta só o que aplica agora; o resto vai para um grupo à parte, com o
	// motivo de cada um. Um "1 disponível" ao lado de um botão desativado contradiz a si mesmo.
	// Cupom que nenhum ajuste no pedido resolve (manual, modalidade que a loja não atende, frete
	// grátis sem taxa a isentar, produto fora do cardápio, cadastro incompleto) não aparece.
	const serviceSettings = catalog.shopSettings.configuracoes.atendimento;
	const deliveryFeeIfDelivery = resolveShopDeliveryFee({
		configuracoes: catalog.shopSettings.configuracoes,
		modalidade: "ENTREGA",
		subtotalItens: subtotal,
	});
	const { applicableCoupons, pendingCoupons } = useMemo(() => {
		const reachContext = {
			modalidadesOferecidas: [
				...(serviceSettings.retirada.ativo ? (["RETIRADA"] as const) : []),
				...(serviceSettings.entrega.ativo ? (["ENTREGA"] as const) : []),
			],
			taxaEntregaSeEntrega: deliveryFeeIfDelivery,
			produtos: catalog.products,
		};
		const applicable: TShopAvailableCoupon[] = [];
		const pending: TShopAvailableCoupon[] = [];
		for (const item of availableCoupons ?? []) {
			if (isCouponApplicableNow(item)) applicable.push(item);
			else if (!isCouponOutOfReachInShop(item, reachContext)) pending.push(item);
		}
		return { applicableCoupons: applicable, pendingCoupons: pending };
	}, [availableCoupons, serviceSettings, deliveryFeeIfDelivery, catalog.products]);
	const listedCouponsCount = applicableCoupons.length + pendingCoupons.length;
	const hasCashback = supportsCashbackDiscount && balance > 0 && maxRedemption > 0;
	const hasAnyBenefit = listedCouponsCount > 0 || hasCashback || !!appliedCoupon || reward.resgates.length > 0;

	return (
		<div className="flex flex-col gap-5">
			<div className="rounded-2xl border border-brand/25 bg-brand/5 p-4">
				<div className="flex items-start gap-3">
					<span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-foreground">
						<BadgePercent className="size-5" />
					</span>
					<div className="min-w-0 flex-1">
						<p className="text-sm font-black uppercase tracking-wide text-brand">
							{supportsRewards ? "Recompensas do clube" : supportsCashbackDiscount ? "Cashback do pedido" : "Cupons do pedido"}
						</p>
						<p className="mt-1 text-sm leading-relaxed text-muted-foreground">
							{supportsRewards
								? "Escolha uma recompensa e troque seus pontos por um produto grátis antes do pagamento."
								: supportsCashbackDiscount
									? "Use seu saldo disponível antes de escolher o pagamento."
									: "Aplique um cupom disponível antes de escolher o pagamento."}
						</p>
					</div>
				</div>
			</div>

			{supportsRewards ? (
				<section className="flex flex-col gap-3">
					<div className="flex items-center justify-between gap-3">
						<Label className="text-sm font-black uppercase tracking-wide">Recompensas</Label>
						<span className="text-xs font-bold text-brand">
							{reward.resgates.length > 0 ? "Saldo restante" : "Saldo"}:{" "}
							{formatCashbackValue(Math.max(0, rewardsRemaining), rewardsData?.program?.terminologia ?? "DINHEIRO")}
						</span>
					</div>
					{isLoadingRewards ? (
						<div className="flex items-center gap-2 rounded-2xl border bg-card p-4 text-sm text-muted-foreground">
							<Loader2 className="size-4 animate-spin" /> Buscando recompensas...
						</div>
					) : rewardsData?.rewards.length ? (
						<div className="grid gap-2 sm:grid-cols-2">
							{rewardsData.rewards.map((item) => {
								const appliedLine = reward.resgates.find((line) => line.recompensaId === item.id) ?? null;
								const selected = !!appliedLine;
								const fitsRemaining = item.valor <= rewardsRemaining + 0.0001;
								const canAdd = fitsRemaining && (appliedLine?.quantidade ?? 0) < MAX_REWARD_REDEMPTION_QUANTITY_PER_LINE;
								const reason = !item.elegivel && item.motivo ? item.motivo : !fitsRemaining && !selected ? "Saldo restante insuficiente." : null;
								const addReward = () => {
									if (!canAdd) return;
									if (!selected && (coupon.resgate || cashback.resgateSolicitado > 0)) {
										toast.info("Cupom e cashback foram removidos: a recompensa não pode ser combinada com outros benefícios.");
									}
									orderState.addReward({
										recompensaId: item.id,
										programaId: rewardsData.program!.id,
										titulo: item.titulo,
										valor: item.valor,
										valorVenda: item.valorVenda,
										imagemCapaUrl: item.imagemCapaUrl,
									});
								};
								return (
									<div key={item.id} className={`flex flex-col gap-3 rounded-2xl border bg-card p-3 ${selected ? "border-brand ring-1 ring-brand" : ""}`}>
										<div className="flex gap-3">
											{item.imagemCapaUrl ? (
												<div className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-muted">
													<Image src={item.imagemCapaUrl} alt={item.titulo} fill className="object-cover" sizes="56px" />
												</div>
											) : (
												<div className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-brand/10">
													<Gift className="size-5 text-brand" />
												</div>
											)}
											<div className="min-w-0">
												<p className="text-sm font-bold leading-snug">{item.titulo}</p>
												<p className="mt-1 text-xs font-bold text-brand">{formatCashbackValue(item.valor, rewardsData.program?.terminologia ?? "DINHEIRO")}</p>
												<p className="text-xs text-muted-foreground">Valor: {formatToMoney(item.valorVenda)}</p>
											</div>
										</div>
										{reason ? <p className="text-xs text-muted-foreground">{reason}</p> : null}
										{appliedLine ? (
											<div className="flex items-center justify-between gap-2">
												<div className="flex items-center gap-1">
													<Button
														type="button"
														size="icon"
														variant="outline"
														className="size-8"
														aria-label="Diminuir quantidade"
														onClick={() => orderState.setRewardQuantity(item.id, appliedLine.quantidade - 1)}
													>
														<Minus className="size-3.5" />
													</Button>
													<span className="w-6 text-center text-sm font-bold tabular-nums">{appliedLine.quantidade}</span>
													<Button
														type="button"
														size="icon"
														variant="outline"
														className="size-8"
														aria-label="Aumentar quantidade"
														disabled={!canAdd}
														onClick={addReward}
													>
														<Plus className="size-3.5" />
													</Button>
												</div>
												<Button type="button" size="sm" variant="outline" onClick={() => orderState.removeReward(item.id)}>
													REMOVER
												</Button>
											</div>
										) : (
											<Button type="button" size="sm" variant="brand" disabled={!canAdd} onClick={addReward}>
												RESGATAR
											</Button>
										)}
									</div>
								);
							})}
						</div>
					) : (
						<div className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">Nenhuma recompensa disponível.</div>
					)}
				</section>
			) : null}

			{listedCouponsCount > 0 || !!appliedCoupon || isLoadingCoupons ? (
				<section className="flex flex-col gap-3">
					<div className="flex items-center justify-between gap-3">
						<Label className="text-sm font-black uppercase tracking-wide">Cupons</Label>
						{isLoadingCoupons ? (
							<span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
								<Loader2 className="size-3 animate-spin" />
								Buscando
							</span>
						) : !appliedCoupon && applicableCoupons.length > 0 ? (
							<span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary">
								{applicableCoupons.length} {applicableCoupons.length === 1 ? "disponível" : "disponíveis"}
							</span>
						) : null}
					</div>

					{appliedCoupon ? (
						<div className="rounded-2xl border border-primary/25 bg-primary/5 p-3.5">
							<div className="flex items-start justify-between gap-3">
								<div className="flex min-w-0 items-start gap-3">
									<span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
										<Ticket className="size-4" />
									</span>
									<div className="min-w-0">
										<p className="text-sm font-black uppercase text-primary">{appliedCoupon.codigo ?? "Cupom aplicado"}</p>
										<p className="mt-0.5 text-sm font-semibold">{appliedCoupon.titulo ?? "Desconto aplicado"}</p>
									</div>
								</div>
								<p className="shrink-0 text-sm font-black tabular-nums text-primary">
									{waivedDeliveryFee > 0 ? "Entrega grátis" : `-${formatToMoney(appliedCoupon.valorDesconto)}`}
								</p>
							</div>
							{waivedDeliveryFee > 0 ? (
								<p className="mt-2 text-xs text-muted-foreground">A taxa de entrega de {formatToMoney(waivedDeliveryFee)} não será cobrada.</p>
							) : null}
							{appliedCoupon.brinde ? (
								<p className="mt-2 text-xs text-muted-foreground">
									Brinde: {cartLines.find((line) => line.tempId === appliedCoupon.brinde?.itemChave)?.displayName ?? "Produto selecionado"}. Uma unidade
									grátis; adicionais à parte.
								</p>
							) : null}
							<CouponRemovalAction
								hasGift={!!appliedCoupon.brinde}
								onRemove={() => orderState.updateCoupon(null)}
								onRemoveGift={() => {
									const item = cart.items.find((item) => item.tempId === appliedCoupon.brinde?.itemChave);
									if (!item?.tempId) return;
									if (item.quantidade <= 1) orderState.removeItem(item.tempId);
									else orderState.updateItemQuantity(item.tempId, item.quantidade - 1);
								}}
							/>
						</div>
					) : listedCouponsCount > 0 ? (
						<div className="flex flex-col gap-4">
							{[applicableCoupons, pendingCoupons].map((group, groupIndex) =>
								group.length > 0 ? (
									<div key={groupIndex} className="flex flex-col gap-2">
										{groupIndex === 1 ? (
											<p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Ainda não valem para este pedido</p>
										) : null}
										{group.map((availableCoupon) => (
											<AvailableCouponCard
												key={availableCoupon.id}
												coupon={availableCoupon}
												onApply={(giftOption) => {
													triggerHaptic(HAPTICS.tap);
													notifyRewardReplaced();
													const evaluation = giftOption?.avaliacao.elegivel
														? giftOption.avaliacao
														: availableCoupon.avaliacao?.elegivel
															? availableCoupon.avaliacao
															: null;
													orderState.updateCoupon({
														brinde: giftOption ? { itemChave: giftOption.itemChave, quantidade: 1 } : null,
														cupomId: availableCoupon.id,
														...(evaluation ? resolveAppliedCouponValues(evaluation) : { valorDesconto: 0 }),
														codigo: availableCoupon.codigo,
														titulo: availableCoupon.titulo,
													});
												}}
											/>
										))}
									</div>
								) : null,
							)}
						</div>
					) : isLoadingCoupons ? (
						<div className="flex items-center gap-2 rounded-2xl border bg-card p-4 text-sm text-muted-foreground">
							<Loader2 className="size-4 animate-spin" /> Buscando cupons...
						</div>
					) : (
						<div className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">Nenhum cupom disponível para este carrinho.</div>
					)}
				</section>
			) : null}

			{supportsCashbackDiscount ? (
				<section className="flex flex-col gap-3">
					<Label className="text-sm font-black uppercase tracking-wide">Cashback</Label>

					{hasCashback ? (
						<div className="flex flex-col gap-4 rounded-2xl border bg-card p-4">
							<div className="flex items-center justify-between gap-3">
								<div>
									<p className="text-sm text-muted-foreground">Saldo disponível</p>
									<p className="text-lg font-black text-primary">{formatToMoney(balance)}</p>
								</div>
								<span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary">até {formatToMoney(maxRedemption)}</span>
							</div>

							<Slider value={[cashback.resgateSolicitado]} min={0} max={maxRedemption} step={0.01} onValueChange={handleSliderChange} className="w-full" />

							<div className="flex items-center justify-between gap-4">
								<span className="text-sm text-muted-foreground">R$ 0,00</span>
								<div className="max-w-[150px] flex-1">
									<Input
										type="text"
										inputMode="decimal"
										value={formatToMoney(cashback.resgateSolicitado).replace("R$", "").trim()}
										onChange={(event) => handleInputChange(event.target.value)}
										className="h-10 text-center font-bold"
									/>
								</div>
								<span className="text-sm text-muted-foreground">{formatToMoney(maxRedemption)}</span>
							</div>
						</div>
					) : (
						<div className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">
							{balance > 0 && minimumReason ? minimumReason : "Você não possui cashback disponível para este pedido."}
						</div>
					)}
				</section>
			) : null}

			{hasAnyBenefit ? (
				<div className="rounded-2xl border border-primary/15 bg-primary/5 p-4">
					<div className="flex flex-col gap-2">
						<div className="flex items-center justify-between gap-3">
							<span className="text-sm text-muted-foreground">Subtotal</span>
							<span className="text-sm font-semibold tabular-nums">{formatToMoney(subtotal)}</span>
						</div>
						{couponDiscount > 0 ? (
							<div className="flex items-center justify-between gap-3 text-primary">
								<span className="text-sm">Cupom</span>
								<span className="text-sm font-semibold tabular-nums">-{formatToMoney(couponDiscount)}</span>
							</div>
						) : null}
						{waivedDeliveryFee > 0 ? (
							<div className="flex items-center justify-between gap-3 text-primary">
								<span className="text-sm">Cupom: taxa de entrega</span>
								<span className="text-sm font-semibold">Grátis</span>
							</div>
						) : null}
						{cashback.resgateSolicitado > 0 ? (
							<div className="flex items-center justify-between gap-3 text-primary">
								<span className="text-sm">Cashback</span>
								<span className="text-sm font-semibold tabular-nums">-{formatToMoney(cashback.resgateSolicitado)}</span>
							</div>
						) : null}
						{reward.resgates.map((line) => (
							// As recompensas não abatem o total a pagar: são itens grátis somados ao pedido.
							<div key={line.recompensaId} className="flex items-center justify-between gap-3 text-primary">
								<span className="min-w-0 truncate text-sm">
									Recompensa: {line.titulo}
									{line.quantidade > 1 ? ` ×${line.quantidade}` : ""}
								</span>
								<span className="shrink-0 text-sm font-semibold">Grátis</span>
							</div>
						))}
						<div className="flex items-end justify-between gap-3 border-t border-primary/15 pt-3">
							<span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Total após descontos</span>
							<span className="text-2xl font-black tabular-nums text-primary">
								{formatToMoney(Math.max(0, subtotal - couponDiscount - cashback.resgateSolicitado))}
							</span>
						</div>
					</div>
				</div>
			) : null}

			<div className="flex items-start gap-2 rounded-xl border border-primary/15 bg-primary/5 p-3">
				<Info className="mt-0.5 size-4 shrink-0 text-primary" />
				<p className="text-xs leading-relaxed text-muted-foreground">Os benefícios serão conferidos novamente antes do pedido ser confirmado.</p>
			</div>

			<div className="sticky bottom-0 z-10 -mx-4 mt-auto border-t bg-background px-4 py-3 lg:-mx-6 lg:px-6">
				<Button variant="brand" className="flex h-12 w-full items-center gap-1.5 rounded-2xl font-black" onClick={onNext}>
					CONTINUAR PARA PAGAMENTO
					<ArrowRight className="h-4 w-4" />
				</Button>
			</div>
		</div>
	);
}

function AvailableCouponCard({ coupon, onApply }: { coupon: TShopAvailableCoupon; onApply: (giftOption?: TCouponGiftOption) => void }) {
	const { catalog, orderState, setBuilderProduct } = useShop();
	const lines = buildShopCartLines(orderState.state.cart.items, catalog.products);
	const giftProducts = coupon.beneficioTipo === "BRINDE" ? filterCouponGiftProducts(catalog.products, coupon.alvos) : [];
	const isManual = coupon.validacaoModo === "MANUAL";
	const evaluation = coupon.avaliacao;
	const isEligible = !isManual && !!evaluation?.elegivel;

	return (
		<div className="flex flex-col gap-3 rounded-2xl border bg-card p-3.5">
			<div className="flex items-start justify-between gap-3">
				<div className="flex min-w-0 items-start gap-3">
					<span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
						<Ticket className="size-4" />
					</span>
					<div className="min-w-0">
						<p className="text-sm font-black uppercase">{coupon.codigo}</p>
						<p className="text-pretty mt-0.5 text-sm font-semibold">{coupon.titulo}</p>
						<p className="mt-1 text-xs font-medium text-muted-foreground">{formatCouponBenefit(coupon)}</p>
					</div>
				</div>
				{evaluation?.elegivel ? (
					<span className="shrink-0 text-sm font-black tabular-nums text-primary">
						{evaluation.aplicacao === "ENTREGA" ? "Grátis" : `-${formatToMoney(evaluation.valorDesconto)}`}
					</span>
				) : null}
			</div>

			{coupon.descricao ? <p className="text-pretty text-xs leading-relaxed text-muted-foreground">{coupon.descricao}</p> : null}
			{isManual ? <p className="text-xs leading-relaxed text-muted-foreground">Este cupom precisa de validação no atendimento da loja.</p> : null}
			{!isManual && evaluation && !evaluation.elegivel ? <p className="text-xs leading-relaxed text-muted-foreground">{evaluation.motivo}</p> : null}

			{coupon.beneficioTipo === "BRINDE" ? (
				<>
					<CouponGiftChoices
						options={coupon.brindes}
						itemLabel={(key) => {
							const line = lines.find((line) => line.tempId === key);
							return line
								? `${line.displayName}${line.modifiersDetails.length ? ` (${line.modifiersDetails.map((modifier) => modifier.nome).join(", ")})` : ""}`
								: "Produto";
						}}
						onChoose={onApply}
					/>
					<p className="text-xs font-semibold">Produtos permitidos</p>
					{giftProducts.map((product) => (
						<Button
							key={product.id}
							type="button"
							variant="outline"
							className="h-auto min-h-10 whitespace-normal"
							onClick={() => setBuilderProduct(product)}
						>
							Adicionar {product.nome} ao carrinho
						</Button>
					))}
					{giftProducts.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum produto disponível neste canal.</p> : null}
				</>
			) : isEligible ? (
				<Button type="button" size="sm" className="h-9 rounded-xl font-bold" onClick={() => onApply()}>
					Aplicar cupom
				</Button>
			) : null}
		</div>
	);
}
