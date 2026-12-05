"use client";

import { parseDecimalInput, useDecimalDraft } from "@/lib/hooks/use-decimal-draft";
import { cn } from "@/lib/utils";
import { Minus, Plus } from "lucide-react";

/** Texto editável do stepper: vírgula decimal, sem separador de milhar. */
function formatQuantityDraft(value: number) {
	return value.toLocaleString("pt-BR", { maximumFractionDigits: 3, useGrouping: false });
}

/** Interruptor grande — o `Switch` do kit é pequeno demais para um dedo no tablet. */
export function BigToggle({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			aria-label={label}
			onClick={() => onChange(!checked)}
			className={cn(
				"relative h-8 w-14 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
				checked ? "bg-primary" : "bg-border",
			)}
		>
			<span
				className={cn(
					"absolute top-0.5 left-0.5 h-7 w-7 rounded-full bg-background shadow-sm transition-transform",
					checked ? "translate-x-6" : "translate-x-0",
				)}
			/>
		</button>
	);
}

/**
 * Stepper de quantidade com botões grandes. O número no meio também aceita digitação, para valores que
 * não caem no passo (ex.: 12,3 KG).
 */
export function QuantityStepper({
	value,
	unit,
	step,
	min,
	max,
	onChange,
	size = "lg",
	decreaseLabel,
	increaseLabel,
	inputLabel,
	showZero = false,
	onClear,
}: {
	value: number;
	unit: string;
	step: number;
	min: number;
	max?: number;
	onChange: (value: number) => void;
	size?: "lg" | "md";
	decreaseLabel: string;
	increaseLabel: string;
	inputLabel: string;
	/** Mostra "0" em vez do campo vazio: quando zero é uma resposta (ex.: "não sobrou nada"), não a falta dela. */
	showZero?: boolean;
	/** Chamado quando o campo é apagado; sem ele, apagar vale zero. */
	onClear?: () => void;
}) {
	const draftState = useDecimalDraft(value, formatQuantityDraft);
	const { setDraft } = draftState;
	const display = showZero && value === 0 && draftState.display === "" ? "0" : draftState.display;
	const clamp = (next: number) => {
		const rounded = Math.round(next * 1000) / 1000;
		return Math.min(Math.max(rounded, min), max ?? Number.POSITIVE_INFINITY);
	};
	const large = size === "lg";
	const buttonClass = cn(
		"flex shrink-0 items-center justify-center bg-muted text-foreground transition-colors hover:bg-muted/70 active:translate-y-px disabled:pointer-events-none disabled:opacity-40",
		large ? "h-[60px] w-[60px] rounded-[14px]" : "h-12 w-12 rounded-xl",
	);

	return (
		<div className={cn("flex w-fit items-center border border-border", large ? "gap-1.5 rounded-[18px] p-1.5" : "gap-1 rounded-2xl p-1")}>
			<button type="button" aria-label={decreaseLabel} className={buttonClass} disabled={value <= min} onClick={() => onChange(clamp(value - step))}>
				<Minus className="h-5 w-5" />
			</button>
			<label className={cn("flex items-baseline justify-center gap-1.5 px-2", large ? "min-w-[96px] sm:min-w-[160px]" : "min-w-[92px]")}>
				<span className="sr-only">{inputLabel}</span>
				<input
					inputMode="decimal"
					value={display}
					placeholder="0"
					onChange={(event) => {
						const raw = event.target.value.replace(/[^\d,.]/g, "");
						setDraft(raw);
						if (!raw && onClear) {
							onClear();
							return;
						}
						// O mínimo só vale ao sair do campo: digitar "0,7" passa por "0".
						onChange(Math.min(Math.round(parseDecimalInput(raw) * 1000) / 1000, max ?? Number.POSITIVE_INFINITY));
					}}
					onBlur={() => {
						setDraft(null);
						if (value < min) onChange(min);
					}}
					onFocus={(event) => event.target.select()}
					style={{ width: `${Math.max(display.length, 1) + 0.5}ch` }}
					className={cn(
						"min-w-[1.5ch] bg-transparent text-center font-extrabold leading-none tracking-tight tabular-nums outline-none placeholder:text-muted-foreground/50",
						large ? "text-[40px]" : "text-2xl",
					)}
				/>
				<span className={cn("font-semibold text-muted-foreground", large ? "text-base" : "text-xs")}>{unit}</span>
			</label>
			<button
				type="button"
				aria-label={increaseLabel}
				className={buttonClass}
				disabled={max !== undefined && value >= max}
				onClick={() => onChange(clamp(value + step))}
			>
				<Plus className="h-5 w-5" />
			</button>
		</div>
	);
}
