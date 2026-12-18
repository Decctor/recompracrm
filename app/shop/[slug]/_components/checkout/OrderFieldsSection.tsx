"use client";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { TOrderField } from "@/lib/custom-fields/order-fields-shared";
import { cn } from "@/lib/utils";
import type { TCustomFieldValue } from "@/schemas/custom-fields";
import { Check } from "lucide-react";

type OrderFieldsSectionProps = {
	fields: TOrderField[];
	answers: Record<string, TCustomFieldValue>;
	onAnswer: (campoId: string, valor: TCustomFieldValue | null) => void;
};

/**
 * As perguntas do pedido (configuracoes.camposPedido) já filtradas pela modalidade. Cada pergunta
 * é um bloco: cabeçalho com o enunciado e a exigência, opções em linhas tocáveis. Escolha única
 * se desmarca tocando de novo — só quando a pergunta é opcional, para que uma obrigatória nunca
 * volte a ficar em branco por engano.
 */
export default function OrderFieldsSection({ fields, answers, onAnswer }: OrderFieldsSectionProps) {
	if (fields.length === 0) return null;
	return (
		<div className="flex flex-col gap-4">
			{fields.map((field) => (
				<OrderFieldBlock key={field.campoId} field={field} valor={answers[field.campoId]} onAnswer={(valor) => onAnswer(field.campoId, valor)} />
			))}
		</div>
	);
}

function describeRequirement(field: TOrderField) {
	if (field.tipo === "ESCOLHA_UNICA") return "Escolha 1 opção";
	if (field.tipo === "ESCOLHA_MULTIPLA") return "Escolha uma ou mais opções";
	return null;
}

function OrderFieldBlock({
	field,
	valor,
	onAnswer,
}: {
	field: TOrderField;
	valor: TCustomFieldValue | undefined;
	onAnswer: (valor: TCustomFieldValue | null) => void;
}) {
	const requirement = describeRequirement(field);
	const headingId = `order-field-${field.campoId}`;

	return (
		<section className="overflow-hidden rounded-2xl border" aria-labelledby={headingId}>
			<div className="flex items-start justify-between gap-3 bg-muted/60 px-4 py-3">
				<div className="min-w-0">
					<h3 id={headingId} className="text-sm font-bold leading-snug">
						{field.titulo}
					</h3>
					{field.descricao ? <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{field.descricao}</p> : null}
					{requirement ? <p className="mt-0.5 text-xs text-muted-foreground">{requirement}</p> : null}
				</div>
				<span
					className={cn(
						"shrink-0 rounded-md px-2 py-1 text-[0.65rem] font-bold tracking-wide",
						field.obrigatorio ? "bg-foreground text-background" : "bg-background text-muted-foreground",
					)}
				>
					{field.obrigatorio ? "OBRIGATÓRIO" : "OPCIONAL"}
				</span>
			</div>
			<OrderFieldInput field={field} valor={valor} onAnswer={onAnswer} headingId={headingId} />
		</section>
	);
}

function OrderFieldInput({
	field,
	valor,
	onAnswer,
	headingId,
}: {
	field: TOrderField;
	valor: TCustomFieldValue | undefined;
	onAnswer: (valor: TCustomFieldValue | null) => void;
	headingId: string;
}) {
	if (field.tipo === "ESCOLHA_UNICA" || field.tipo === "ESCOLHA_MULTIPLA") {
		const isMultiple = field.tipo === "ESCOLHA_MULTIPLA";
		const selected = new Set(Array.isArray(valor) ? valor : typeof valor === "string" ? [valor] : []);
		const toggle = (optionValue: string) => {
			if (isMultiple) {
				const next = selected.has(optionValue) ? [...selected].filter((item) => item !== optionValue) : [...selected, optionValue];
				// Mantém a ordem declarada das opções, como o servidor grava.
				const ordered = field.opcoes.map((option) => option.valor).filter((item) => next.includes(item));
				onAnswer(ordered.length > 0 ? ordered : null);
				return;
			}
			if (selected.has(optionValue)) {
				if (!field.obrigatorio) onAnswer(null);
				return;
			}
			onAnswer(optionValue);
		};
		return (
			<div role={isMultiple ? "group" : "radiogroup"} aria-labelledby={headingId} className="divide-y">
				{field.opcoes.map((option) => {
					const isSelected = selected.has(option.valor);
					return (
						<button
							key={option.valor}
							type="button"
							role={isMultiple ? "checkbox" : "radio"}
							aria-checked={isSelected}
							onClick={() => toggle(option.valor)}
							className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left transition-colors hover:bg-muted/30"
						>
							<span className="min-w-0 text-sm leading-snug">
								{option.titulo}
								{option.legenda ? <span className="mt-0.5 block text-xs text-muted-foreground">{option.legenda}</span> : null}
							</span>
							<span
								aria-hidden
								className={cn(
									"flex size-6 shrink-0 items-center justify-center border-2 transition-colors",
									isMultiple ? "rounded-md" : "rounded-full",
									isSelected ? "border-brand bg-brand text-brand-foreground" : "border-border bg-muted",
								)}
							>
								{isSelected ? <Check className="size-3.5" strokeWidth={3} /> : null}
							</span>
						</button>
					);
				})}
			</div>
		);
	}

	if (field.tipo === "TEXTO") {
		return (
			<div className="p-4">
				<Textarea
					aria-labelledby={headingId}
					value={typeof valor === "string" ? valor : ""}
					onChange={(event) => onAnswer(event.target.value.length > 0 ? event.target.value : null)}
					rows={3}
					className="text-base"
				/>
			</div>
		);
	}

	if (field.tipo === "NUMERO") {
		return (
			<div className="p-4">
				<Input
					aria-labelledby={headingId}
					type="number"
					inputMode="numeric"
					value={typeof valor === "number" || typeof valor === "string" ? String(valor) : ""}
					onChange={(event) => {
						const raw = event.target.value;
						const parsed = Number(raw);
						onAnswer(raw.trim() === "" || !Number.isFinite(parsed) ? null : parsed);
					}}
					className="h-12 text-base"
				/>
			</div>
		);
	}

	// DATA: o input nativo devolve "aaaa-mm-dd", que o servidor grava como ISO.
	return (
		<div className="p-4">
			<Input
				aria-labelledby={headingId}
				type="date"
				value={typeof valor === "string" ? valor.slice(0, 10) : ""}
				onChange={(event) => onAnswer(event.target.value || null)}
				className="h-12 text-base"
			/>
		</div>
	);
}
