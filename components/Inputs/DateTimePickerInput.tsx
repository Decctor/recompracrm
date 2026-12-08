"use client";

import { cn } from "@/lib/utils";
import dayjs from "dayjs";
import { ptBR } from "date-fns/locale";
import { CalendarIcon, X } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "../ui/button";
import { Calendar } from "../ui/calendar";
import { Field, FieldLabel } from "../ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";

type DateTimePickerInputProps = {
	label: string;
	value: Date | null;
	handleChange: (value: Date | null) => void;
	/** Horário aplicado ao escolher o dia de uma data vazia: "00:00" para inícios, "23:59" para fins. */
	defaultTime?: `${number}:${number}`;
	placeholder?: string;
	labelClassName?: string;
};

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const MINUTES = [...Array.from({ length: 12 }, (_, index) => index * 5), 59];

function pad(value: number) {
	return value.toString().padStart(2, "0");
}

/**
 * Data e hora sempre em pt-BR ("10/12/2026 às 00:00"). O `datetime-local` nativo segue o idioma do
 * navegador, e num Chrome em inglês o lojista via `mm/dd/yyyy 12:00 AM` — dia e mês trocados e um
 * relógio de 12 horas que ninguém usa no balcão.
 */
export default function DateTimePickerInput({
	label,
	value,
	handleChange,
	defaultTime = "00:00",
	placeholder = "Sem data",
	labelClassName,
}: DateTimePickerInputProps) {
	const generatedId = useId();
	const inputIdentifier = `${label.toLowerCase().replaceAll(" ", "_")}_${generatedId}`;
	const [open, setOpen] = useState(false);
	const current = value ? dayjs(value) : null;
	const [defaultHour, defaultMinute] = defaultTime.split(":").map(Number);
	const hour = current ? current.hour() : defaultHour;
	const minute = current ? current.minute() : defaultMinute;
	const minuteOptions = MINUTES.includes(minute) ? MINUTES : [...MINUTES, minute].sort((a, b) => a - b);

	function commit(day: Date, nextHour: number, nextMinute: number) {
		handleChange(dayjs(day).hour(nextHour).minute(nextMinute).second(0).millisecond(0).toDate());
	}

	return (
		<Field className="gap-1">
			<FieldLabel htmlFor={inputIdentifier} className={cn("text-sm font-medium tracking-tight text-foreground/80", labelClassName)}>
				{label}
			</FieldLabel>
			<div className="flex w-full items-center gap-1">
				<Popover open={open} onOpenChange={setOpen}>
					<PopoverTrigger
						render={
							<Button
								id={inputIdentifier}
								type="button"
								variant="outline"
								className={cn(
									"min-w-0 flex-1 justify-start rounded-md border border-border bg-[#fff] text-left text-sm font-normal shadow-xs dark:bg-[#121212]",
									current ? "tabular-nums" : "text-muted-foreground",
								)}
							>
								<CalendarIcon className="h-4 w-4" />
								<span className="truncate">{current ? current.format("DD/MM/YYYY [às] HH:mm") : placeholder}</span>
							</Button>
						}
					/>
					<PopoverContent className="w-auto p-0" align="start">
						<Calendar
							mode="single"
							locale={ptBR}
							defaultMonth={value ?? undefined}
							selected={value ?? undefined}
							onSelect={(day) => {
								if (day) commit(day, hour, minute);
							}}
						/>
						<div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2.5">
							<span className="text-xs font-medium text-muted-foreground">Horário</span>
							<div className="flex items-center gap-1 tabular-nums">
								<select
									aria-label="Hora"
									className="h-8 rounded-md border border-border bg-card px-1.5 text-sm"
									value={hour}
									disabled={!value}
									onChange={(event) => value && commit(value, Number(event.target.value), minute)}
								>
									{HOURS.map((option) => (
										<option key={option} value={option}>
											{pad(option)}
										</option>
									))}
								</select>
								<span className="text-sm text-muted-foreground">:</span>
								<select
									aria-label="Minuto"
									className="h-8 rounded-md border border-border bg-card px-1.5 text-sm"
									value={minute}
									disabled={!value}
									onChange={(event) => value && commit(value, hour, Number(event.target.value))}
								>
									{minuteOptions.map((option) => (
										<option key={option} value={option}>
											{pad(option)}
										</option>
									))}
								</select>
							</div>
						</div>
					</PopoverContent>
				</Popover>
				{value ? (
					<Button type="button" variant="ghost" size="icon-sm" aria-label={`Limpar ${label.toLowerCase()}`} onClick={() => handleChange(null)}>
						<X />
					</Button>
				) : null}
			</div>
		</Field>
	);
}
