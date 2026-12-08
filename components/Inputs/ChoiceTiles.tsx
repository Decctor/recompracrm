"use client";

import { cn } from "@/lib/utils";
import { Check, type LucideIcon } from "lucide-react";
import { type KeyboardEvent, useRef } from "react";

export type TChoiceTileOption<T extends string> = {
	value: T;
	label: string;
	description?: string;
	icon: LucideIcon;
};

type ChoiceTilesProps<T extends string> = {
	value: T;
	options: TChoiceTileOption<T>[];
	onChange: (value: T) => void;
	disabled?: boolean;
	className?: string;
	"aria-label": string;
};

/**
 * Escolha exclusiva entre poucas opções que mudam o comportamento de algo, cada uma com ícone e uma
 * linha dizendo o que acontece. Para uma configuração, isto vence o interruptor: o lojista lê as duas
 * consequências lado a lado, em vez de adivinhar o que "desligado" quer dizer.
 *
 * Grupo de rádio de verdade: as setas trocam a opção e só a escolhida entra no Tab.
 */
export function ChoiceTiles<T extends string>({ value, options, onChange, disabled = false, className, ...props }: ChoiceTilesProps<T>) {
	const buttonsRef = useRef<(HTMLButtonElement | null)[]>([]);

	function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
		const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
		if (step === 0) return;
		event.preventDefault();
		const nextIndex = (index + step + options.length) % options.length;
		const next = options[nextIndex];
		if (!next) return;
		onChange(next.value);
		buttonsRef.current[nextIndex]?.focus();
	}

	return (
		<div role="radiogroup" aria-label={props["aria-label"]} className={cn("grid w-full grid-cols-1 gap-2 sm:grid-cols-2", className)}>
			{options.map((option, index) => {
				const selected = option.value === value;
				const Icon = option.icon;
				return (
					<button
						key={option.value}
						ref={(element) => {
							buttonsRef.current[index] = element;
						}}
						type="button"
						role="radio"
						aria-checked={selected}
						tabIndex={selected ? 0 : -1}
						disabled={disabled}
						onClick={() => onChange(option.value)}
						onKeyDown={(event) => handleKeyDown(event, index)}
						className={cn(
							"relative flex min-w-0 items-start gap-3 rounded-2xl border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60",
							selected ? "border-primary bg-primary/5 dark:bg-primary/10" : "cursor-pointer border-border bg-card hover:bg-muted/60",
						)}
					>
						<span
							aria-hidden="true"
							className={cn(
								"flex h-9 w-9 min-w-9 items-center justify-center rounded-xl transition-colors",
								selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
							)}
						>
							<Icon className="h-4.5 w-4.5" />
						</span>
						<span className="flex min-w-0 grow flex-col gap-0.5 pr-5">
							<span className="text-sm leading-tight font-bold">{option.label}</span>
							{option.description ? <span className="text-xs leading-snug text-muted-foreground">{option.description}</span> : null}
						</span>
						{selected ? (
							<span
								aria-hidden="true"
								className="absolute top-3 right-3 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground"
							>
								<Check className="h-3 w-3" strokeWidth={3} />
							</span>
						) : null}
					</button>
				);
			})}
		</div>
	);
}
