"use client";

import DatePickerInput from "@/components/Inputs/DatePickerInput";
import TextareaInput from "@/components/Inputs/TextareaInput";
import TextInput from "@/components/Inputs/TextInput";
import { Callout } from "@/components/ui/callout";
import { daysBetweenKeys } from "@/lib/seller-competitions/calendar";
import { buildCompetitionPeriods, formatPeriodLabel, resolveCompetitionBounds } from "@/lib/seller-competitions/periods";
import type { TSellerCompetitionRecurrenceEnum } from "@/schemas/enums";
import type { TUseInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { CalendarCheck2, Lock } from "lucide-react";
import { RECURRENCE_VISUALS } from "../competition-visuals";
import { OptionCards } from "./OptionCards";

type FormatFieldsProps = {
	competition: TUseInternalSellerCompetitionState["state"]["competition"];
	period: TUseInternalSellerCompetitionState["state"]["period"];
	updateCompetition: TUseInternalSellerCompetitionState["updateCompetition"];
	updatePeriod: TUseInternalSellerCompetitionState["updatePeriod"];
	/** Com rodadas apuradas, a recorrência e o início não mudam: o passado já foi premiado. */
	lockedStart: boolean;
	/** O construtor pede o título no cabeçalho; a página da competição, aqui. */
	showTitle?: boolean;
};

const RECURRENCE_ORDER: TSellerCompetitionRecurrenceEnum[] = ["SEMANAL", "MENSAL", "NENHUMA"];

/** "1ª rodada: 14/12 a 20/12 · 4 rodadas, até 10/01" — o efeito das datas escolhidas, antes de salvar. */
export function describeRounds({ recorrencia, startDay, lastDay }: { recorrencia: TSellerCompetitionRecurrenceEnum; startDay: string; lastDay: string | null }) {
	const bounds = resolveCompetitionBounds({ recorrencia, startDay, lastDay });
	if (!bounds.ok) return null;
	const first = buildCompetitionPeriods({ recorrencia, dataInicio: bounds.dataInicio, dataFim: bounds.dataFim, until: bounds.dataInicio })[0];
	if (!first) return null;
	if (recorrencia === "NENHUMA") return `Uma rodada: ${formatPeriodLabel(first)}.`;
	if (!bounds.dataFim) return `1ª rodada: ${formatPeriodLabel(first)}. Segue ${recorrencia === "SEMANAL" ? "toda semana" : "todo mês"} até ser cancelada.`;
	const rounds = buildCompetitionPeriods({ recorrencia, dataInicio: bounds.dataInicio, dataFim: bounds.dataFim, until: new Date(bounds.dataFim.getTime() - 1) });
	return `1ª rodada: ${formatPeriodLabel(first)}. ${rounds.length} ${rounds.length === 1 ? "rodada" : "rodadas"} no total.`;
}

export function FormatFields({ competition, period, updateCompetition, updatePeriod, lockedStart, showTitle = true }: FormatFieldsProps) {
	const bounds = resolveCompetitionBounds({ recorrencia: competition.recorrencia, startDay: period.startDay, lastDay: period.lastDay });
	// A última semana fica mais curta quando o término não fecha uma semana inteira — avisa, não corrige.
	const shortLastWeek =
		bounds.ok && competition.recorrencia === "SEMANAL" && !!period.lastDay && (daysBetweenKeys(period.startDay, period.lastDay) + 1) % 7 !== 0;
	const roundsSummary = describeRounds({ recorrencia: competition.recorrencia, startDay: period.startDay, lastDay: period.lastDay ?? null });

	return (
		<div className="flex w-full flex-col gap-4">
			{showTitle ? (
				<TextInput
					label="Nome da competição"
					placeholder="Ex.: Desafio de Dezembro"
					value={competition.titulo}
					handleChange={(value) => updateCompetition({ titulo: value })}
					required
				/>
			) : null}
			<TextareaInput
				label="Recado para a equipe (opcional)"
				placeholder="O objetivo da competição, os combinados, como o prêmio é entregue..."
				value={competition.descricao ?? ""}
				handleChange={(value) => updateCompetition({ descricao: value || null })}
			/>
			<OptionCards
				label="Rodadas"
				value={competition.recorrencia}
				columns={3}
				disabled={lockedStart}
				options={RECURRENCE_ORDER.map((recurrence) => ({
					value: recurrence,
					label: RECURRENCE_VISUALS[recurrence].label,
					description: RECURRENCE_VISUALS[recurrence].description,
					icon: RECURRENCE_VISUALS[recurrence].icon,
				}))}
				onChange={(value) => updateCompetition({ recorrencia: value })}
			/>
			<div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
				<DatePickerInput
					label="Primeiro dia"
					value={period.startDay}
					editable={!lockedStart}
					clearable={false}
					handleChange={(value) => updatePeriod({ startDay: value ?? period.startDay })}
					required
				/>
				<DatePickerInput
					label={competition.recorrencia === "NENHUMA" ? "Último dia" : "Último dia (opcional)"}
					value={period.lastDay ?? null}
					placeholder={competition.recorrencia === "NENHUMA" ? "Escolha o último dia" : "Sem término"}
					minDay={period.startDay}
					handleChange={(value) => updatePeriod({ lastDay: value ?? null })}
					required={competition.recorrencia === "NENHUMA"}
				/>
			</div>
			{lockedStart ? (
				<p className="flex items-center gap-1.5 text-xs text-muted-foreground">
					<Lock className="size-3.5 shrink-0" aria-hidden />
					Já há rodadas apuradas: as rodadas e o primeiro dia não mudam mais. O último dia ainda pode mudar.
				</p>
			) : null}
			{!bounds.ok ? (
				<Callout.Root tone="danger">
					<Callout.Description>{bounds.erro}</Callout.Description>
				</Callout.Root>
			) : roundsSummary ? (
				<div className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
					<CalendarCheck2 className="mt-px size-4 shrink-0 text-primary" aria-hidden />
					<span>
						{roundsSummary}
						{shortLastWeek ? " A última terá menos de 7 dias: o término não fecha uma semana inteira." : ""}
					</span>
				</div>
			) : null}
		</div>
	);
}
