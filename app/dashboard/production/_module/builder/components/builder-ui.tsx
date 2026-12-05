"use client";

import { RequiredIndicator } from "@/components/Inputs/RequiredIndicator";
import { cn } from "@/lib/utils";
import { Sparkles } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { STAGED_FLOW_TONE_CLASSES, type TStagedFlowTone } from "@/components/StagedFlow/tones";

/** Cartão das etapas: mesma moldura em todos os blocos do construtor. */
export function BuilderCard({ children, className }: { children: ReactNode; className?: string }) {
	return <section className={cn("flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm", className)}>{children}</section>;
}

/** Rótulo pequeno em caixa-alta usado dentro dos cartões ("QUANTIDADE", "LOTE (OPCIONAL)"). */
export function OverlineLabel({ children }: { children: ReactNode }) {
	return <span className="text-[0.7rem] font-extrabold uppercase tracking-widest text-muted-foreground">{children}</span>;
}

/** Marca de valor preenchido pelo construtor, até o operador mudar ("Receita · data", "Agora", "+45 min"). */
export function AutoBadge({ show = true, label }: { show?: boolean; label: string }) {
	if (!show) return null;
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.65rem] font-semibold tracking-normal",
				STAGED_FLOW_TONE_CLASSES.info,
			)}
		>
			<Sparkles className="h-3 w-3" />
			{label}
		</span>
	);
}

export function FieldLabel({ children, required, badge }: { children: ReactNode; required?: boolean; badge?: ReactNode }) {
	return (
		<span className="flex items-center gap-2 text-sm font-medium tracking-tight text-foreground/80">
			<span>
				{children}
				{required ? <RequiredIndicator /> : null}
			</span>
			{badge}
		</span>
	);
}

/** Valor só de leitura com a moldura de um input. */
export function StaticField({ children, className }: { children: ReactNode; className?: string }) {
	return <div className={cn("flex min-h-11 items-center gap-2 rounded-md border border-border bg-muted/30 px-3 text-sm", className)}>{children}</div>;
}

/** Opção selecionável em formato de cartão compacto (lotes). */
export function OptionTile({
	selected,
	onClick,
	title,
	description,
}: {
	selected: boolean;
	onClick: () => void;
	title: string;
	description: string;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			aria-pressed={selected}
			className={cn(
				"flex min-h-14 flex-col items-start justify-center gap-0.5 rounded-xl border px-3.5 py-2 text-left transition-colors",
				selected ? "border-primary bg-primary/5" : "border-border bg-background hover:bg-muted/40",
			)}
		>
			<span className="text-sm font-semibold">{title}</span>
			<span className="text-xs text-muted-foreground">{description}</span>
		</button>
	);
}

export function RadioCard({ selected, onClick, title, description }: { selected: boolean; onClick: () => void; title: string; description: string }) {
	return (
		<button
			type="button"
			onClick={onClick}
			aria-pressed={selected}
			className={cn(
				"flex w-full items-start gap-3 rounded-2xl border p-4 text-left transition-colors",
				selected ? "border-primary bg-primary/5" : "border-border bg-background hover:bg-muted/40",
			)}
		>
			<span className={cn("mt-px h-5 w-5 shrink-0 rounded-full border", selected ? "border-[5px] border-primary" : "border-muted-foreground/40")} />
			<span className="flex flex-col gap-1">
				<span className="text-sm font-semibold">{title}</span>
				<span className="text-xs leading-relaxed text-muted-foreground">{description}</span>
			</span>
		</button>
	);
}

/** Miniatura da linha de item: iniciais, ou um ícone num tom. */
export function ItemThumb({
	initials,
	icon: Icon,
	tone,
}: {
	initials?: string;
	icon?: ComponentType<{ className?: string }>;
	tone?: TStagedFlowTone;
}) {
	return (
		<span
			className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[0.65rem] font-bold", STAGED_FLOW_TONE_CLASSES[tone ?? "mute"])}
		>
			{Icon ? <Icon className="h-3.5 w-3.5" /> : initials}
		</span>
	);
}
