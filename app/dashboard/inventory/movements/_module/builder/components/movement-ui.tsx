"use client";

import { cn } from "@/lib/utils";
import { STOCK_MOVEMENT_NATURES } from "@/lib/stock/movement-natures";
import type { TStockMovementNatureEnum } from "@/schemas/enums";
import {
	Factory,
	Gift,
	HandHeart,
	Package,
	PackagePlus,
	RotateCcw,
	ShoppingBag,
	ShoppingCart,
	Trash2,
	Truck,
	Utensils,
	type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";

export const NATURE_ICONS: Record<TStockMovementNatureEnum, LucideIcon> = {
	COMPRA: ShoppingCart,
	BONIFICACAO: Gift,
	PRODUCAO: PackagePlus,
	DEVOLUCAO_CLIENTE: RotateCcw,
	VENDA: ShoppingBag,
	USO_CONSUMO: Utensils,
	CORTESIA: HandHeart,
	INSUMO_PRODUCAO: Factory,
	PERDA: Trash2,
	DEVOLUCAO_FORNECEDOR: Truck,
};

/**
 * Tom semântico de cada motivo, pela consequência: entrada soma (sucesso); venda e insumo são o
 * fluxo normal da saída (informação); uso, cortesia e devolução saem sem receita (aviso); perda é
 * prejuízo (destrutivo). Os tons são os de DESIGN.md, nenhuma matiz nova.
 */
export type TMovementTone = "success" | "info" | "warning" | "destructive";
export const NATURE_TONES: Record<TStockMovementNatureEnum, TMovementTone> = {
	COMPRA: "success",
	BONIFICACAO: "success",
	PRODUCAO: "success",
	DEVOLUCAO_CLIENTE: "success",
	VENDA: "info",
	INSUMO_PRODUCAO: "info",
	USO_CONSUMO: "warning",
	CORTESIA: "warning",
	DEVOLUCAO_FORNECEDOR: "warning",
	PERDA: "destructive",
};

/** Classes por tom: ícone na pílula solta, superfície suave na escolhida, e a marca do tom (ícone em bloco). */
export const TONE_CLASSES: Record<TMovementTone | "primary", { icon: string; selected: string; tile: string }> = {
	primary: {
		icon: "text-primary",
		selected: "border-primary bg-primary text-primary-foreground",
		tile: "bg-primary/10 text-primary",
	},
	success: {
		icon: "text-success",
		selected: "border-success bg-success-surface text-success-surface-foreground ring-2 ring-success/25",
		tile: "bg-success-surface text-success-surface-foreground",
	},
	info: {
		icon: "text-info",
		selected: "border-info bg-info-surface text-info-surface-foreground ring-2 ring-info/25",
		tile: "bg-info-surface text-info-surface-foreground",
	},
	warning: {
		icon: "text-warning-surface-foreground",
		selected: "border-warning bg-warning-surface text-warning-surface-foreground ring-2 ring-warning/30",
		tile: "bg-warning-surface text-warning-surface-foreground",
	},
	destructive: {
		icon: "text-destructive",
		selected: "border-destructive bg-destructive-surface text-destructive-surface-foreground ring-2 ring-destructive/25",
		tile: "bg-destructive-surface text-destructive-surface-foreground",
	},
};

/** Cartão das etapas: mesma moldura em todos os blocos do fluxo. */
export function MovementCard({ children, className }: { children: ReactNode; className?: string }) {
	return <section className={cn("flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm", className)}>{children}</section>;
}

/** Botão de escolha em pílula (motivo, data, modo). Alvo de 44px: o dedo no tablet do balcão. */
export function ChoicePill({
	selected,
	onClick,
	children,
	tone = "primary",
	size = "md",
	className,
}: {
	selected: boolean;
	onClick: () => void;
	children: ReactNode;
	tone?: TMovementTone | "primary";
	size?: "md" | "sm";
	className?: string;
}) {
	return (
		<button
			type="button"
			aria-pressed={selected}
			onClick={onClick}
			className={cn(
				"inline-flex shrink-0 items-center gap-1.5 rounded-full border font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
				size === "md" ? "min-h-11 px-4 text-sm" : "min-h-9 px-3 text-[0.8rem]",
				selected ? TONE_CLASSES[tone].selected : "border-border bg-background text-foreground hover:bg-muted/60",
				className,
			)}
		>
			{children}
		</button>
	);
}

/** Pílula de motivo: ícone no tom do motivo; escolhida, ganha a superfície do tom. */
export function NaturePill({
	natureza,
	selected,
	onClick,
	size = "md",
	suffix,
}: {
	natureza: TStockMovementNatureEnum;
	selected: boolean;
	onClick: () => void;
	size?: "md" | "sm";
	suffix?: ReactNode;
}) {
	const Icon = NATURE_ICONS[natureza];
	const tone = NATURE_TONES[natureza];
	return (
		<ChoicePill selected={selected} onClick={onClick} size={size} tone={tone}>
			<Icon className={cn(size === "md" ? "h-4 w-4" : "h-3.5 w-3.5", !selected && TONE_CLASSES[tone].icon)} />
			{STOCK_MOVEMENT_NATURES[natureza].label}
			{suffix}
		</ChoicePill>
	);
}

/** Segmentado de duas ou três opções, largura cheia no celular. */
export function Segmented<T extends string>({
	value,
	options,
	onChange,
	ariaLabel,
	size = "md",
}: {
	value: T;
	options: { value: T; label: string; icon?: LucideIcon; tone?: TMovementTone }[];
	onChange: (value: T) => void;
	ariaLabel: string;
	size?: "lg" | "md";
}) {
	return (
		<div
			role="radiogroup"
			aria-label={ariaLabel}
			className="grid w-full gap-1 rounded-2xl bg-muted p-1 sm:w-auto"
			style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
		>
			{options.map((option) => {
				const selected = option.value === value;
				const Icon = option.icon;
				return (
					<button
						key={option.value}
						type="button"
						role="radio"
						aria-checked={selected}
						onClick={() => onChange(option.value)}
						className={cn(
							"flex items-center justify-center gap-2 rounded-xl px-4 font-bold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
							size === "lg" ? "min-h-12 text-[0.95rem]" : "min-h-10 text-sm",
							selected ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
						)}
					>
						{Icon ? <Icon className={cn("h-4 w-4 shrink-0", option.tone && selected && TONE_CLASSES[option.tone].icon)} /> : null}
						<span className="truncate">{option.label}</span>
					</button>
				);
			})}
		</div>
	);
}

function getInitials(name: string) {
	const words = name.split(" ").filter((word) => word.length > 2);
	const initials = (words.length ? words : [name])
		.slice(0, 2)
		.map((word) => word[0])
		.join("");
	return initials.toUpperCase();
}

/** Miniatura do item: a foto quando existe, senão as iniciais (insumos raramente têm foto). */
export function ItemThumb({ name, imageUrl, size = "md" }: { name: string; imageUrl: string | null; size?: "md" | "lg" }) {
	const dimension = size === "lg" ? "h-14 w-14 rounded-2xl text-base" : "h-11 w-11 rounded-xl text-[0.8rem]";
	if (imageUrl) {
		return (
			<span className={cn("relative block shrink-0 overflow-hidden bg-muted", dimension)}>
				<Image src={imageUrl} alt="" fill sizes="56px" className="object-cover" />
			</span>
		);
	}
	return (
		<span className={cn("flex shrink-0 items-center justify-center bg-muted font-bold text-muted-foreground", dimension)} aria-hidden>
			{name.trim() ? getInitials(name) : <Package className="h-4 w-4" />}
		</span>
	);
}

export function formatDateTimeShort(date: Date) {
	return date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às");
}
