import CheckboxInput from "@/components/Inputs/CheckboxInput";
import DateTimePickerInput from "@/components/Inputs/DateTimePickerInput";
import NumberInput from "@/components/Inputs/NumberInput";
import CouponBlockShell from "./BlockShell";
import CouponCalendarRulesBlock from "./CalendarRules";
import CouponShopCoverImage from "./ShopCoverImage";
import { getShopHighlightIssue } from "@/lib/coupons/shop-featured";
import { cn } from "@/lib/utils";
import type { TUseInternalCouponState } from "@/state-hooks/use-internal-coupon-state";
import { CalendarClock, Check, Gauge, type LucideIcon, ScanBarcode, ShoppingBag, Store, TabletSmartphone } from "lucide-react";
import type { ReactNode } from "react";

type CouponValidityAndLimitsBlockProps = {
	coupon: TUseInternalCouponState["state"]["coupon"];
	updateCoupon: TUseInternalCouponState["updateCoupon"];
	/** Alvos do cupom: dão os nomes de produto da prévia da faixa de destaque. */
	couponTargets?: TUseInternalCouponState["state"]["couponTargets"];
	/** Audiências ativas (tags/RFM): cupom com público restrito não vai para a vitrine. */
	audiencesCount?: number;
	embedded?: boolean;
};

/** Um dos três grupos da seção: quando vale, quanto pode ser usado, onde é resgatado. */
function BlockGroup({ icon: Icon, title, description, children }: { icon: LucideIcon; title: string; description?: string; children: ReactNode }) {
	return (
		<div className="flex w-full flex-col gap-2.5">
			<div className="flex flex-col gap-0.5">
				<h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-tight text-foreground">
					<Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
					{title}
				</h3>
				{description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
			</div>
			{children}
		</div>
	);
}

/** Canal de resgate como cartão: ícone e nome do lugar dizem mais que uma caixa de seleção solta. */
function ChannelCard({
	icon: Icon,
	title,
	description,
	checked,
	disabledReason,
	onToggle,
}: {
	icon: LucideIcon;
	title: string;
	description: string;
	checked: boolean;
	/** Quando o benefício não existe naquele canal: o cartão fica visível, desligado, com o motivo. */
	disabledReason?: string | null;
	onToggle: () => void;
}) {
	const disabled = !!disabledReason;
	const active = checked && !disabled;
	return (
		<button
			type="button"
			role="switch"
			aria-checked={active}
			disabled={disabled}
			onClick={onToggle}
			className={cn(
				"flex w-full items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
				active ? "border-primary/40 bg-primary/5" : "border-border bg-card hover:bg-muted/50",
				disabled && "cursor-not-allowed opacity-60 hover:bg-card",
			)}
		>
			<span
				className={cn(
					"flex h-8 w-8 shrink-0 items-center justify-center rounded-md",
					active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
				)}
			>
				<Icon className="h-4 w-4" />
			</span>
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="text-xs font-semibold uppercase tracking-tight">{title}</span>
				<span className="text-xs text-muted-foreground">{disabledReason ?? description}</span>
			</span>
			<span
				aria-hidden
				className={cn(
					"mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
					active ? "border-primary bg-primary text-primary-foreground" : "border-border",
				)}
			>
				{active ? <Check className="h-3 w-3" /> : null}
			</span>
		</button>
	);
}

export default function CouponValidityAndLimitsBlock({ coupon, updateCoupon, couponTargets = [], audiencesCount = 0, embedded }: CouponValidityAndLimitsBlockProps) {
	const shopHighlightIssue = getShopHighlightIssue(coupon, audiencesCount);
	const pointOfInteractionBlockedReason =
		coupon.beneficioTipo === "BRINDE"
			? "Brindes exigem carrinho: não dá para resgatar aqui."
			: coupon.beneficioTipo === "FRETE_GRATIS"
				? "Frete grátis exige um pedido com entrega: não dá para resgatar aqui."
				: null;
	const noChannel = !coupon.resgatePermitirViaPos && !coupon.resgatePermitirViaLojaDigital && (!coupon.resgatePermitirViaPontoInteracao || !!pointOfInteractionBlockedReason);

	return (
		<CouponBlockShell embedded={embedded} title="VIGÊNCIA, LIMITES E RESGATE" icon={<CalendarClock className="h-4 min-h-4 w-4 min-w-4" />}>
			<div className="flex w-full flex-col gap-5">
				<BlockGroup icon={CalendarClock} title="Quando vale" description="Sem datas, o cupom vale a partir de agora e não expira.">
					<div className="flex w-full flex-col gap-2 lg:flex-row">
						<div className="w-full lg:w-1/2">
							<DateTimePickerInput
								label="INÍCIO DA VIGÊNCIA"
								value={coupon.vigenciaInicio ?? null}
								placeholder="Desde já"
								defaultTime="00:00"
								handleChange={(value) => updateCoupon({ vigenciaInicio: value })}
							/>
						</div>
						<div className="w-full lg:w-1/2">
							<DateTimePickerInput
								label="FIM DA VIGÊNCIA"
								value={coupon.vigenciaFim ?? null}
								placeholder="Sem expiração"
								defaultTime="23:59"
								handleChange={(value) => updateCoupon({ vigenciaFim: value })}
							/>
						</div>
					</div>
					<CouponCalendarRulesBlock coupon={coupon} updateCoupon={updateCoupon} />
				</BlockGroup>

				<BlockGroup icon={Gauge} title="Limites">
					<div className="flex w-full flex-col gap-2 lg:flex-row">
						<div className="w-full lg:w-1/2">
							<NumberInput
								value={coupon.limiteResgatesTotal}
								label="LIMITE TOTAL DE RESGATES"
								placeholder="Vazio = ilimitado..."
								handleChange={(value) => updateCoupon({ limiteResgatesTotal: value })}
							/>
						</div>
						<div className="w-full lg:w-1/2">
							<NumberInput
								value={coupon.limiteResgatesPorCliente}
								label="LIMITE DE RESGATES POR CLIENTE"
								placeholder="Ex: 1"
								handleChange={(value) => updateCoupon({ limiteResgatesPorCliente: value })}
							/>
						</div>
					</div>
				</BlockGroup>

				<BlockGroup icon={Store} title="Onde resgatar">
					<div className="grid w-full grid-cols-1 gap-2 md:grid-cols-3">
						<ChannelCard
							icon={ScanBarcode}
							title="PDV"
							description="O operador aplica no caixa."
							checked={coupon.resgatePermitirViaPos}
							onToggle={() => updateCoupon({ resgatePermitirViaPos: !coupon.resgatePermitirViaPos })}
						/>
						<ChannelCard
							icon={TabletSmartphone}
							title="Ponto de interação"
							description="Resgate no tablet do balcão."
							checked={coupon.resgatePermitirViaPontoInteracao}
							disabledReason={pointOfInteractionBlockedReason}
							onToggle={() => updateCoupon({ resgatePermitirViaPontoInteracao: !coupon.resgatePermitirViaPontoInteracao })}
						/>
						<ChannelCard
							icon={ShoppingBag}
							title="Loja digital"
							description="O cliente escolhe ao fechar o pedido."
							checked={coupon.resgatePermitirViaLojaDigital}
							onToggle={() => updateCoupon({ resgatePermitirViaLojaDigital: !coupon.resgatePermitirViaLojaDigital })}
						/>
					</div>
					{noChannel ? <p className="text-xs font-medium text-warning-surface-foreground">Sem nenhum canal ligado, o cupom não pode ser resgatado.</p> : null}
					{coupon.validacaoModo === "MANUAL" && coupon.resgatePermitirViaLojaDigital ? (
						<p className="text-xs text-warning-surface-foreground">
							A loja digital é autoatendimento: cupons de validação manual aparecem nela apenas como aviso, com resgate no balcão.
						</p>
					) : null}
					{coupon.resgatePermitirViaLojaDigital ? (
						<div className="flex w-full flex-col gap-1 rounded-lg border border-dashed border-border p-2.5">
							<CheckboxInput
								checked={coupon.destaqueLojaDigital}
								labelTrue="DESTACAR NA PÁGINA INICIAL DA LOJA DIGITAL"
								labelFalse="DESTACAR NA PÁGINA INICIAL DA LOJA DIGITAL"
								handleChange={(value) => updateCoupon({ destaqueLojaDigital: value })}
							/>
							{coupon.destaqueLojaDigital && shopHighlightIssue ? (
								<p className="text-xs text-warning-surface-foreground">{shopHighlightIssue}</p>
							) : (
								<p className="text-xs text-muted-foreground">
									Aparece numa faixa acima do cardápio enquanto estiver vigente, nos dias de uso, e valer para o que a loja vende.
								</p>
							)}
							{coupon.destaqueLojaDigital ? <CouponShopCoverImage coupon={coupon} couponTargets={couponTargets} updateCoupon={updateCoupon} /> : null}
						</div>
					) : null}
				</BlockGroup>
			</div>
		</CouponBlockShell>
	);
}
