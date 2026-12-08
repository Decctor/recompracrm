"use client";

import { cn } from "@/lib/utils";
import { ptBR } from "date-fns/locale";
import { CalendarIcon, X } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "../ui/button";
import { Calendar } from "../ui/calendar";
import { Field, FieldLabel } from "../ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { RequiredIndicator } from "./RequiredIndicator";

type DatePickerInputProps = {
	label: string;
	/** Dia do calendário em `YYYY-MM-DD`, sem fuso: o dia que o usuário escolheu, não um instante. */
	value: string | null;
	handleChange: (value: string | null) => void;
	placeholder?: string;
	editable?: boolean;
	required?: boolean;
	/** Mostra o "x" para limpar. Desligue em campo obrigatório. */
	clearable?: boolean;
	/** Dias anteriores a este (`YYYY-MM-DD`) ficam desabilitados no calendário. */
	minDay?: string | null;
	labelClassName?: string;
};

function dayKeyToLocalDate(key: string) {
	const [year, month, day] = key.split("-").map(Number);
	return new Date(year, month - 1, day);
}

function localDateToDayKey(date: Date) {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * Um dia do calendário, sempre em pt-BR ("14/12/2026"). O `<input type="date">` segue o idioma do
 * navegador e num Chrome em inglês mostrava `mm/dd/yyyy` — dia e mês trocados. Irmão do
 * `DateTimePickerInput`, para quando a hora não importa e o valor é um dia, não um instante.
 */
export default function DatePickerInput({
	label,
	value,
	handleChange,
	placeholder = "Sem data",
	editable = true,
	required = false,
	clearable = true,
	minDay,
	labelClassName,
}: DatePickerInputProps) {
	const generatedId = useId();
	const inputIdentifier = `${label.toLowerCase().replaceAll(" ", "_")}_${generatedId}`;
	const [open, setOpen] = useState(false);
	const selected = value ? dayKeyToLocalDate(value) : undefined;
	const minDate = minDay ? dayKeyToLocalDate(minDay) : null;

	return (
		<Field className="gap-1">
			<FieldLabel htmlFor={inputIdentifier} className={cn("text-sm font-medium tracking-tight text-foreground/80", labelClassName)}>
				{label}
				{required ? <RequiredIndicator /> : null}
			</FieldLabel>
			<div className="flex w-full items-center gap-1">
				<Popover open={open} onOpenChange={(next) => setOpen(editable ? next : false)}>
					<PopoverTrigger
						render={
							<Button
								id={inputIdentifier}
								type="button"
								variant="outline"
								disabled={!editable}
								className={cn(
									"min-w-0 flex-1 justify-start rounded-md border border-border bg-[#fff] text-left text-sm font-normal shadow-xs dark:bg-[#121212]",
									selected ? "tabular-nums" : "text-muted-foreground",
								)}
							>
								<CalendarIcon className="h-4 w-4" />
								<span className="truncate">{value ? value.split("-").reverse().join("/") : placeholder}</span>
							</Button>
						}
					/>
					<PopoverContent className="w-auto p-0" align="start">
						<Calendar
							mode="single"
							locale={ptBR}
							defaultMonth={selected ?? minDate ?? undefined}
							selected={selected}
							disabled={minDate ? { before: minDate } : undefined}
							onSelect={(day) => {
								if (!day) return;
								handleChange(localDateToDayKey(day));
								setOpen(false);
							}}
						/>
					</PopoverContent>
				</Popover>
				{clearable && value && editable ? (
					<Button type="button" variant="ghost" size="icon-sm" aria-label={`Limpar ${label.toLowerCase()}`} onClick={() => handleChange(null)}>
						<X />
					</Button>
				) : null}
			</div>
		</Field>
	);
}
