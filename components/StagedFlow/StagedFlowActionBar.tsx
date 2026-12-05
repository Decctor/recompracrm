"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ArrowLeft, Loader2, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { STAGED_FLOW_TONE_CLASSES, type TStagedFlowTone } from "./tones";

export type TStagedFlowMessage = { tone: TStagedFlowTone; icon: LucideIcon; text: string };

type StagedFlowActionBarProps = {
	message: TStagedFlowMessage;
	/** Sem `onBack`, a barra não mostra VOLTAR (primeira etapa). */
	onBack?: () => void;
	backDisabled?: boolean;
	/** Ações da etapa, da secundária para a principal. */
	children: ReactNode;
};

/** Barra fixa no rodapé dos fluxos em etapas: o que falta (ou que está tudo certo) e a ação da etapa. */
export function StagedFlowActionBar({ message, onBack, backDisabled, children }: StagedFlowActionBarProps) {
	const MessageIcon = message.icon;
	return (
		<div className="sticky bottom-2 z-10 flex flex-wrap items-center gap-2.5 rounded-[18px] border border-border bg-card p-2 shadow-lg">
			{onBack ? (
				<Button type="button" variant="ghost" className="h-14 gap-2 rounded-full px-5 text-sm" onClick={onBack} disabled={backDisabled}>
					<ArrowLeft className="h-[18px] w-[18px]" />
					VOLTAR
				</Button>
			) : null}
			<div
				role="status"
				aria-live="polite"
				className={cn("flex min-h-14 min-w-[220px] flex-1 items-center gap-2.5 rounded-[14px] px-3.5 py-1.5", STAGED_FLOW_TONE_CLASSES[message.tone])}
			>
				<MessageIcon className={cn("h-4 w-4 shrink-0", message.icon === Loader2 && "animate-spin")} />
				<span className="text-sm font-semibold leading-snug">{message.text}</span>
			</div>
			{children}
		</div>
	);
}
