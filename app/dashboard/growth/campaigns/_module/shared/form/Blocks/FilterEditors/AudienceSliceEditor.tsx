"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { cn } from "@/lib/utils";
import { CampaignAudienceSliceFilterConfigSchema, type TCampaignAudienceSliceFilterConfig } from "@/schemas/campaigns";
import { Shuffle, SlidersHorizontal, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";

type AudienceSliceEditorProps = {
	initialValue?: TCampaignAudienceSliceFilterConfig;
	onConfirm: (config: TCampaignAudienceSliceFilterConfig) => void;
	closeModal: () => void;
};

const SLICE_PRESETS: { label: string; inicio: number; fim: number }[] = [
	{ label: "Onda 1 · 0–25%", inicio: 0, fim: 25 },
	{ label: "Onda 2 · 25–50%", inicio: 25, fim: 50 },
	{ label: "Onda 3 · 50–100%", inicio: 50, fim: 100 },
	{ label: "Metade A · 0–50%", inicio: 0, fim: 50 },
	{ label: "Metade B · 50–100%", inicio: 50, fim: 100 },
];

export function describeAudienceSlice({ semente, inicio, fim }: TCampaignAudienceSliceFilterConfig) {
	return `${inicio}% a ${fim}% da divisão “${semente.trim()}”`;
}

/**
 * Editor da condição FATIA: uma faixa fixa da base, sorteada pelo id do cliente. É o que divide uma
 * campanha em ondas sem que um cliente receba duas vezes: mesmo nome de divisão, faixas que não se
 * cruzam.
 */
export default function AudienceSliceEditor({ initialValue, onConfirm, closeModal }: AudienceSliceEditorProps) {
	const seedId = useId();
	const [semente, setSemente] = useState(initialValue?.semente ?? "");
	const [inicioText, setInicioText] = useState(initialValue ? String(initialValue.inicio) : "");
	const [fimText, setFimText] = useState(initialValue ? String(initialValue.fim) : "");

	const toValue = (text: string) => (text.trim() === "" ? null : Number(text));
	const candidate = { semente, inicio: toValue(inicioText), fim: toValue(fimText) };
	const preview = CampaignAudienceSliceFilterConfigSchema.safeParse(candidate);
	const rangeTouched = candidate.inicio !== null && candidate.fim !== null;
	const rangeIssue = !preview.success && rangeTouched ? preview.error.issues.find((issue) => issue.path[0] !== "semente") : undefined;

	function handleConfirm() {
		if (!preview.success) return;
		onConfirm(preview.data);
		closeModal();
	}

	return (
		<ResponsiveMenu
			menuTitle="FATIA DA BASE"
			menuDescription="Divide os clientes em partes fixas, sorteadas uma vez pelo cadastro. Campanhas com o mesmo nome de divisão e faixas que não se cruzam nunca falam com o mesmo cliente."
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
			<ResponsiveMenuSection title="DIVISÃO" icon={<Shuffle className="size-4" />}>
				<div className="flex w-full flex-col gap-1">
					<Label htmlFor={seedId} className="text-label text-muted-foreground">
						NOME DA DIVISÃO
					</Label>
					<Input
						id={seedId}
						type="text"
						placeholder="ex.: reinauguracao-dez"
						value={semente}
						maxLength={60}
						onChange={(event) => setSemente(event.target.value)}
					/>
				</div>
				<p className="text-micro text-muted-foreground">
					Use exatamente o mesmo nome em todas as campanhas da sequência (maiúsculas e espaços nas pontas não contam). Um nome novo sorteia a base de novo.
				</p>
			</ResponsiveMenuSection>

			<ResponsiveMenuSection title="FAIXA" icon={<SlidersHorizontal className="size-4" />}>
				<div className="flex w-full flex-wrap items-center gap-1.5">
					{SLICE_PRESETS.map((preset) => {
						const active = candidate.inicio === preset.inicio && candidate.fim === preset.fim;
						return (
							<button
								key={preset.label}
								type="button"
								aria-pressed={active}
								onClick={() => {
									setInicioText(String(preset.inicio));
									setFimText(String(preset.fim));
								}}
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
				<div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
					<PercentInput label="DE" value={inicioText} onChange={setInicioText} invalid={!!rangeIssue} />
					<PercentInput label="ATÉ" value={fimText} onChange={setFimText} invalid={!!rangeIssue} />
				</div>
				{rangeIssue ? (
					<p role="alert" className="flex items-center gap-2 rounded-xl bg-destructive-surface px-3 py-2 text-sm text-destructive-surface-foreground">
						<TriangleAlert className="size-4 shrink-0" aria-hidden />
						{rangeIssue.message}
					</p>
				) : preview.success ? (
					<p className="rounded-xl bg-info-surface px-3 py-2 text-sm text-info-surface-foreground">
						Entram cerca de <strong>{preview.data.fim - preview.data.inicio}%</strong> dos clientes: a faixa de{" "}
						<strong>{describeAudienceSlice(preview.data)}</strong>. A próxima onda começa em {preview.data.fim}%.
					</p>
				) : (
					<p className="rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">
						Dê um nome à divisão e escolha a faixa. O início entra, o fim não: 0–25% e 25–50% não se cruzam.
					</p>
				)}
			</ResponsiveMenuSection>
		</ResponsiveMenu>
	);
}

function PercentInput({ label, value, onChange, invalid }: { label: string; value: string; onChange: (value: string) => void; invalid: boolean }) {
	const id = useId();
	return (
		<div className="flex w-full flex-col gap-1">
			<Label htmlFor={id} className="text-label text-muted-foreground">
				{label}
			</Label>
			<div className="relative">
				<Input
					id={id}
					type="text"
					inputMode="numeric"
					value={value}
					aria-invalid={invalid || undefined}
					onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, 3))}
					className="pr-10"
				/>
				<span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground" aria-hidden>
					%
				</span>
			</div>
		</div>
	);
}
