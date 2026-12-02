"use client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { TExportFieldDefinition, TExportFieldGroup } from "@/lib/exportations/field-catalog";
import { cn } from "@/lib/utils";
import { Check, Lock } from "lucide-react";

type TPickerGroup = TExportFieldGroup & { fields: TExportFieldDefinition[] };

type ExportFieldPickerProps = {
	groups: TPickerGroup[];
	selected: string[];
	/** Recebe as chaves marcadas; quem chama normaliza a ordem. */
	onChange: (keys: string[]) => void;
	/** Colunas que sempre saem (identificação) — mostradas travadas. */
	lockedLabels: string[];
	onResetToPreset: () => void;
	isPreset: boolean;
};

/**
 * Seletor de colunas de uma exportação: grupos com marcação em bloco e cada campo como um botão
 * liga/desliga. O rótulo é o próprio cabeçalho da coluna, então o que se vê aqui é o que sai.
 */
export default function ExportFieldPicker({ groups, selected, onChange, lockedLabels, onResetToPreset, isPreset }: ExportFieldPickerProps) {
	const selectedSet = new Set(selected);
	const allKeys = groups.flatMap((group) => group.fields.map((field) => field.key));

	const toggle = (key: string) => {
		const next = new Set(selectedSet);
		if (next.has(key)) next.delete(key);
		else next.add(key);
		onChange([...next]);
	};
	const toggleGroup = (group: TPickerGroup, checked: boolean) => {
		const next = new Set(selectedSet);
		for (const field of group.fields) {
			if (checked) next.add(field.key);
			else next.delete(field.key);
		}
		onChange([...next]);
	};

	return (
		<div className="flex flex-col gap-3">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-baseline gap-2">
					<h2 className="text-xs font-medium tracking-tight uppercase">Campos da planilha</h2>
					<span className="text-muted-foreground text-xs tabular-nums">
						{selected.length} de {allKeys.length}
					</span>
				</div>
				<div className="flex flex-wrap items-center gap-1">
					<Button type="button" variant="ghost" size="xs" onClick={onResetToPreset} disabled={isPreset}>
						PADRÃO DA ABA
					</Button>
					<Button type="button" variant="ghost" size="xs" onClick={() => onChange(allKeys)} disabled={selected.length === allKeys.length}>
						TODOS
					</Button>
					<Button type="button" variant="ghost" size="xs" onClick={() => onChange([])} disabled={selected.length === 0}>
						NENHUM
					</Button>
				</div>
			</div>

			<div className="flex flex-wrap items-center gap-1.5">
				<span className="text-muted-foreground text-[0.7rem]">Sempre incluídos:</span>
				{lockedLabels.map((label) => (
					<span key={label} className="bg-muted text-muted-foreground inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[0.65rem] font-semibold">
						<Lock className="h-2.5 w-2.5 min-h-2.5 min-w-2.5" />
						{label}
					</span>
				))}
			</div>

			<div className="flex flex-col gap-3">
				{groups.map((group) => {
					const count = group.fields.filter((field) => selectedSet.has(field.key)).length;
					const state = count === 0 ? false : count === group.fields.length ? true : "indeterminate";
					const checkboxId = `export-group-${group.key}`;
					return (
						<div key={group.key} className="flex flex-col gap-1.5">
							<div className="flex items-center gap-2">
								<Checkbox id={checkboxId} checked={state} onCheckedChange={(checked) => toggleGroup(group, checked === true)} />
								<label htmlFor={checkboxId} className="cursor-pointer text-xs font-bold tracking-tight">
									{group.label}
								</label>
								<span className="text-muted-foreground text-[0.65rem] tabular-nums">
									{count}/{group.fields.length}
								</span>
							</div>
							{group.description ? <p className="text-muted-foreground -mt-1 pl-6 text-[0.7rem]">{group.description}</p> : null}
							<div className="flex flex-wrap gap-1.5 pl-6">
								{group.fields.map((field) => {
									const isSelected = selectedSet.has(field.key);
									return (
										<button
											key={field.key}
											type="button"
											aria-pressed={isSelected}
											title={field.description}
											onClick={() => toggle(field.key)}
											className={cn(
												"inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[0.65rem] font-semibold tracking-tight transition-colors disabled:cursor-not-allowed disabled:opacity-60",
												isSelected
													? "border-primary/50 bg-primary/10 text-foreground"
													: "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
											)}
										>
											{isSelected ? <Check className="h-3 w-3 min-h-3 min-w-3" /> : null}
											{field.label}
											{field.periodic && !field.label.includes("PERÍODO") ? <span className="text-muted-foreground font-medium">· período</span> : null}
										</button>
									);
								})}
							</div>
						</div>
					);
				})}
			</div>
		</div>
	);
}
