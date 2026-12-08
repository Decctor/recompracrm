import DateInput from "@/components/Inputs/DateInput";
import SelectInput from "@/components/Inputs/SelectInput";
import TextareaInput from "@/components/Inputs/TextareaInput";
import TextInput from "@/components/Inputs/TextInput";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { daysBetweenKeys } from "@/lib/seller-competitions/calendar";
import { resolveCompetitionBounds } from "@/lib/seller-competitions/periods";
import type { TSellerCompetitionRecurrenceEnum } from "@/schemas/enums";
import type { TUseInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { LayoutGrid } from "lucide-react";

const RECURRENCE_OPTIONS: { id: TSellerCompetitionRecurrenceEnum; value: TSellerCompetitionRecurrenceEnum; label: string }[] = [
	{ id: "SEMANAL", value: "SEMANAL", label: "SEMANAL (um ranking por semana)" },
	{ id: "MENSAL", value: "MENSAL", label: "MENSAL (um ranking por mês)" },
	{ id: "NENHUMA", value: "NENHUMA", label: "PERÍODO ÚNICO (um ranking só)" },
];

const RECURRENCE_HINTS: Record<TSellerCompetitionRecurrenceEnum, string> = {
	SEMANAL: "Cada semana é uma rodada nova, com ranking e prêmios próprios, contada a partir do dia de início. Sem data de término, segue até ser cancelada.",
	MENSAL: "Cada mês é uma rodada nova, do dia de início até o mesmo dia do mês seguinte. Sem data de término, segue até ser cancelada.",
	NENHUMA: "Uma rodada só, do primeiro ao último dia. Em períodos maiores que uma semana, os vendedores recebem a parcial semanal.",
};

type SellerCompetitionGeneralBlockProps = {
	competition: TUseInternalSellerCompetitionState["state"]["competition"];
	period: TUseInternalSellerCompetitionState["state"]["period"];
	updateCompetition: TUseInternalSellerCompetitionState["updateCompetition"];
	updatePeriod: TUseInternalSellerCompetitionState["updatePeriod"];
	/** Com períodos apurados, a recorrência e o início não mudam: o passado já foi premiado. */
	lockedStart: boolean;
};

export default function SellerCompetitionGeneralBlock({ competition, period, updateCompetition, updatePeriod, lockedStart }: SellerCompetitionGeneralBlockProps) {
	const bounds = resolveCompetitionBounds({ recorrencia: competition.recorrencia, startDay: period.startDay, lastDay: period.lastDay });
	// A última semana fica mais curta quando o término não fecha uma semana inteira — avisa, não corrige.
	const shortLastWeek =
		bounds.ok && competition.recorrencia === "SEMANAL" && !!period.lastDay && (daysBetweenKeys(period.startDay, period.lastDay) + 1) % 7 !== 0;
	return (
		<ResponsiveMenuSection title="INFORMAÇÕES GERAIS" icon={<LayoutGrid className="h-4 min-h-4 w-4 min-w-4" />}>
			<TextInput
				label="TÍTULO"
				placeholder="Ex.: Desafio de Dezembro"
				value={competition.titulo}
				handleChange={(value) => updateCompetition({ titulo: value })}
				required
			/>
			<TextareaInput
				label="DESCRIÇÃO (OPCIONAL)"
				placeholder="O recado para a equipe: o objetivo da competição, combinados, como o prêmio é entregue..."
				value={competition.descricao ?? ""}
				handleChange={(value) => updateCompetition({ descricao: value || null })}
			/>
			<SelectInput
				label="RODADAS"
				value={competition.recorrencia}
				editable={!lockedStart}
				resetOptionLabel="SELECIONE A RECORRÊNCIA"
				options={RECURRENCE_OPTIONS}
				handleChange={(value) => updateCompetition({ recorrencia: value as TSellerCompetitionRecurrenceEnum })}
				onReset={() => updateCompetition({ recorrencia: "SEMANAL" })}
			/>
			<p className="text-xs text-muted-foreground">{RECURRENCE_HINTS[competition.recorrencia]}</p>
			<div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
				<DateInput
					label="PRIMEIRO DIA"
					value={period.startDay}
					editable={!lockedStart}
					handleChange={(value) => updatePeriod({ startDay: value ?? period.startDay })}
					required
				/>
				<DateInput
					label={competition.recorrencia === "NENHUMA" ? "ÚLTIMO DIA" : "ÚLTIMO DIA (OPCIONAL)"}
					value={period.lastDay ?? undefined}
					handleChange={(value) => updatePeriod({ lastDay: value ?? null })}
					required={competition.recorrencia === "NENHUMA"}
				/>
			</div>
			{!bounds.ok ? (
				<p className="text-xs font-medium text-destructive">{bounds.erro}</p>
			) : shortLastWeek ? (
				<p className="text-xs text-muted-foreground">A última rodada terá menos de 7 dias: o término não fecha uma semana inteira.</p>
			) : null}
		</ResponsiveMenuSection>
	);
}
