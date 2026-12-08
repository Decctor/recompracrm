"use client";

import NumberInput from "@/components/Inputs/NumberInput";
import { cn } from "@/lib/utils";

type InlineNumberProps = {
	/** Lido por leitores de tela: o campo não tem rótulo visível, a frase em volta é o rótulo. */
	label: string;
	value: number | null | undefined;
	placeholder: string;
	onChange: (value: number) => void;
	prefix?: string;
	editable?: boolean;
	className?: string;
};

/** Número dentro de uma frase ("1 ponto a cada R$ [10] vendidos"): a regra se lê como se escreve. */
export function InlineNumber({ label, value, placeholder, onChange, prefix, editable = true, className }: InlineNumberProps) {
	return (
		<span className={cn("inline-flex items-center gap-1 align-middle", className)}>
			{prefix ? <span className="text-sm font-medium text-muted-foreground">{prefix}</span> : null}
			<span className="w-24">
				<NumberInput
					label={label}
					showLabel={false}
					value={value}
					placeholder={placeholder}
					editable={editable}
					holderClassName="h-8 px-2 py-1 text-center font-semibold tabular-nums"
					handleChange={onChange}
				/>
			</span>
		</span>
	);
}
