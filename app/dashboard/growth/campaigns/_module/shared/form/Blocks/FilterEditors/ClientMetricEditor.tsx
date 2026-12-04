"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { formatNumberInputValue, parseNumberInputText, sanitizeNumberInputText } from "@/lib/number-input";
import { cn } from "@/lib/utils";
import { CampaignClientMetricFilterConfigSchema, type TCampaignClientMetricFilterConfig } from "@/schemas/campaigns";
import type { TCampaignClientMetricEnum } from "@/schemas/enums";
import { Gauge, SlidersHorizontal, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import { CLIENT_METRIC_LABELS, CLIENT_METRIC_ORDER, describeClientMetricFilter } from "./client-metric-labels";
import { CONDITION_TONE_CLASSES } from "./ConditionDetails";

type ClientMetricEditorProps = {
	initialValue?: TCampaignClientMetricFilterConfig;
	/** Métrica já escolhida no menu de adicionar filtro. */
	initialMetric?: TCampaignClientMetricEnum;
	onConfirm: (config: TCampaignClientMetricFilterConfig) => void;
	closeModal: () => void;
};

/**
 * Editor da condição METRICA_CLIENTE: métrica → faixa (mínimo e/ou máximo, inclusivos). Os valores
 * vêm de colunas mantidas a cada venda, então o filtro não pesa na resolução da audiência.
 */
export default function ClientMetricEditor({ initialValue, initialMetric, onConfirm, closeModal }: ClientMetricEditorProps) {
	const [metrica, setMetrica] = useState<TCampaignClientMetricEnum>(initialValue?.metrica ?? initialMetric ?? "TOTAL_PEDIDOS");
	const [minimoText, setMinimoText] = useState(formatNumberInputValue(initialValue?.minimo));
	const [maximoText, setMaximoText] = useState(formatNumberInputValue(initialValue?.maximo));
	const labels = CLIENT_METRIC_LABELS[metrica];

	const toValue = (text: string) => {
		const value = parseNumberInputText(text);
		if (value === null) return null;
		return labels.integer ? Math.floor(value) : value;
	};
	const candidate = { metrica, minimo: toValue(minimoText), maximo: toValue(maximoText) };
	const preview = CampaignClientMetricFilterConfigSchema.safeParse(candidate);
	const isBlank = candidate.minimo === null && candidate.maximo === null;
	// Vazio é estado inicial, não erro: só a faixa invertida é pintada como problema.
	const rangeError = !preview.success && !isBlank ? (preview.error.issues[0]?.message ?? "Faixa inválida.") : null;

	function handleConfirm() {
		if (!preview.success) return;
		onConfirm(preview.data);
		closeModal();
	}

	function applyPreset(minimo: number | null, maximo: number | null) {
		setMinimoText(formatNumberInputValue(minimo));
		setMaximoText(formatNumberInputValue(maximo));
	}

	return (
		<ResponsiveMenu
			menuTitle="MÉTRICA DO CLIENTE"
			menuDescription="Filtre clientes por quanto e quando compram. Os limites são inclusivos; deixe um deles em branco para uma faixa aberta."
			menuActionButtonText="CONFIRMAR"
			menuCancelButtonText="CANCELAR"
			menuActionButtonDisabled={!preview.success}
			actionFunction={handleConfirm}
			actionIsLoading={false}
			stateIsLoading={false}
			stateError={null}
			closeMenu={closeModal}
			dialogVariant="sm"
		>
			<ResponsiveMenuSection title="MÉTRICA" icon={<Gauge className="size-4" />}>
				<div role="radiogroup" aria-label="Métrica" className="grid w-full grid-cols-2 gap-1.5">
					{CLIENT_METRIC_ORDER.map((option) => {
						const optionLabels = CLIENT_METRIC_LABELS[option];
						const Icon = optionLabels.icon;
						const selected = metrica === option;
						return (
							<button
								key={option}
								type="button"
								role="radio"
								aria-checked={selected}
								onClick={() => setMetrica(option)}
								className={cn(
									"flex min-h-11 items-center gap-2.5 rounded-xl border p-1.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
									selected ? "border-brand bg-brand/10" : "border-border hover:bg-muted/60",
								)}
							>
								<span
									className={cn(
										"flex size-8 shrink-0 items-center justify-center rounded-lg",
										CONDITION_TONE_CLASSES[option === "SALDO_CASHBACK" ? "clube" : "compra"],
									)}
								>
									<Icon className="size-4" aria-hidden />
								</span>
								<span className="text-sm font-semibold">{optionLabels.shortLabel}</span>
							</button>
						);
					})}
				</div>
				<p className="text-micro text-muted-foreground">{labels.description}</p>
			</ResponsiveMenuSection>

			<ResponsiveMenuSection title="FAIXA" icon={<SlidersHorizontal className="size-4" />}>
				{labels.presets.length > 0 ? (
					<div className="flex w-full flex-wrap items-center gap-1.5">
						{labels.presets.map((preset) => {
							const active = candidate.minimo === preset.minimo && candidate.maximo === preset.maximo;
							return (
								<button
									key={preset.label}
									type="button"
									aria-pressed={active}
									onClick={() => applyPreset(preset.minimo, preset.maximo)}
									className={cn(
										"h-9 rounded-full border px-3.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
										active ? "border-brand bg-brand/10" : "border-border text-foreground/80 hover:bg-muted/60",
									)}
								>
									{preset.label}
								</button>
							);
						})}
					</div>
				) : null}

				<div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
					<RangeInput
						label="MÍNIMO"
						value={minimoText}
						onChange={setMinimoText}
						integer={labels.integer}
						prefix={labels.inputPrefix}
						suffix={labels.inputSuffix}
						invalid={!!rangeError}
					/>
					<RangeInput
						label="MÁXIMO"
						value={maximoText}
						onChange={setMaximoText}
						integer={labels.integer}
						prefix={labels.inputPrefix}
						suffix={labels.inputSuffix}
						invalid={!!rangeError}
					/>
				</div>

				{rangeError ? (
					<p role="alert" className="flex items-center gap-2 rounded-xl bg-destructive-surface px-3 py-2 text-sm text-destructive-surface-foreground">
						<TriangleAlert className="size-4 shrink-0" aria-hidden />
						{rangeError}
					</p>
				) : preview.success ? (
					<p className="rounded-xl bg-info-surface px-3 py-2 text-sm text-info-surface-foreground">
						Clientes com <strong>{describeClientMetricFilter(preview.data)}</strong>.
					</p>
				) : (
					<p className="rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">Informe o mínimo, o máximo ou os dois, ou escolha um atalho.</p>
				)}
			</ResponsiveMenuSection>
		</ResponsiveMenu>
	);
}

function RangeInput({
	label,
	value,
	onChange,
	integer,
	prefix,
	suffix,
	invalid,
}: {
	label: string;
	value: string;
	onChange: (value: string) => void;
	integer: boolean;
	prefix?: string;
	suffix?: string;
	invalid: boolean;
}) {
	const id = useId();
	return (
		<div className="flex w-full flex-col gap-1">
			<Label htmlFor={id} className="text-label text-muted-foreground">
				{label}
			</Label>
			<div className="relative">
				{prefix ? (
					<span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground" aria-hidden>
						{prefix}
					</span>
				) : null}
				<Input
					id={id}
					type="text"
					inputMode={integer ? "numeric" : "decimal"}
					placeholder="sem limite"
					value={value}
					aria-invalid={invalid || undefined}
					// Sem sinal: a faixa nunca é negativa.
					onChange={(event) => onChange(sanitizeNumberInputText(event.target.value).replaceAll("-", ""))}
					className={cn("placeholder:italic", prefix && "pl-10", suffix && "pr-16")}
				/>
				{suffix ? (
					<span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground" aria-hidden>
						{suffix}
					</span>
				) : null}
			</div>
		</div>
	);
}
