"use client";

import { cn } from "@/lib/utils";
import { Check, type LucideIcon } from "lucide-react";
import { COMPETITION_TONES, type TCompetitionToneName } from "../competition-visuals";

export type TOptionCard<T extends string> = {
	value: T;
	label: string;
	description?: string;
	icon: LucideIcon;
	tone?: TCompetitionToneName;
};

type OptionCardsProps<T extends string> = {
	label?: string;
	value: T;
	options: TOptionCard<T>[];
	onChange: (value: T) => void;
	disabled?: boolean;
	/** Colunas a partir de `sm`. No celular é sempre uma por linha. */
	columns?: 2 | 3;
	/** Cartões baixos, só ícone e rótulo. */
	compact?: boolean;
};

/**
 * Escolha exclusiva entre poucas opções, em cartões com ícone e uma frase — no lugar de um select
 * cujo rótulo em caixa alta precisava de um parágrafo embaixo para ser entendido.
 */
export function OptionCards<T extends string>({ label, value, options, onChange, disabled = false, columns = 2, compact = false }: OptionCardsProps<T>) {
	return (
		<div className="flex w-full flex-col gap-1.5">
			{label ? <span className="text-sm font-medium tracking-tight text-foreground/80">{label}</span> : null}
			<div role="radiogroup" aria-label={label} className={cn("grid w-full grid-cols-1 gap-2", columns === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
				{options.map((option) => {
					const Icon = option.icon;
					const tone = COMPETITION_TONES[option.tone ?? "primary"];
					const selected = option.value === value;
					return (
						<button
							key={option.value}
							type="button"
							role="radio"
							aria-checked={selected}
							disabled={disabled}
							onClick={() => onChange(option.value)}
							className={cn(
								"relative flex items-start gap-3 rounded-xl border text-left transition-[border-color,background-color,box-shadow] disabled:cursor-not-allowed disabled:opacity-60",
								compact ? "items-center px-3 py-2.5" : "p-3",
								selected ? cn(tone.selected, "shadow-xs") : "border-border bg-card hover:border-primary/30 hover:bg-primary/[0.02]",
							)}
						>
							<span className={cn("flex shrink-0 items-center justify-center rounded-lg", compact ? "size-7" : "size-9", tone.iconBox)}>
								<Icon className={compact ? "size-4" : "size-[18px]"} aria-hidden />
							</span>
							<span className="flex min-w-0 flex-1 flex-col gap-0.5 pr-5">
								<span className="text-sm font-semibold leading-tight tracking-tight">{option.label}</span>
								{option.description && !compact ? <span className="text-xs leading-snug text-muted-foreground">{option.description}</span> : null}
							</span>
							{selected ? (
								<span className="absolute top-2.5 right-2.5 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
									<Check className="size-3" aria-hidden />
								</span>
							) : null}
						</button>
					);
				})}
			</div>
		</div>
	);
}
