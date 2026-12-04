"use client";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

/**
 * Tom do ícone da seção. Só os tons com par suave do `DESIGN.md` (§ "Os quatro papéis de um tom")
 * e o azul da marca: uma seção nova escolhe entre eles, não abre matiz.
 */
const ICON_TONE_CLASSES = {
	primary: "bg-primary/10 text-primary",
	info: "bg-info-surface text-info-surface-foreground",
	success: "bg-success-surface text-success-surface-foreground",
	warning: "bg-warning-surface text-warning-surface-foreground",
	neutral: "bg-muted text-muted-foreground",
} as const;

export type TAgentConfigSectionTone = keyof typeof ICON_TONE_CLASSES;

type AgentConfigSectionProps = {
	id: string;
	icon: LucideIcon;
	tone: TAgentConfigSectionTone;
	title: string;
	/** O estado atual em uma linha: dá para conferir a configuração sem abrir nada. */
	summary: ReactNode;
	defaultOpen?: boolean;
	children: ReactNode;
};

/**
 * Seção recolhível da configuração do agente. Fechada mostra o que está valendo; aberta, o
 * formulário. É o "progressive disclosure" da página: quem só quer conferir lê os resumos, quem
 * quer mudar abre a seção — sem abas escondendo uma parte da configuração.
 */
export default function AgentConfigSection({ id, icon: Icon, tone, title, summary, defaultOpen = false, children }: AgentConfigSectionProps) {
	const [open, setOpen] = useState(defaultOpen);

	return (
		<Collapsible open={open} onOpenChange={setOpen} className="w-full rounded-lg border border-border bg-card" id={id}>
			<CollapsibleTrigger asChild>
				<button
					type="button"
					className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
				>
					<span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", ICON_TONE_CLASSES[tone])}>
						<Icon className="size-[18px]" />
					</span>
					<span className="flex min-w-0 grow flex-col">
						<span className="text-sm font-bold uppercase tracking-tight">{title}</span>
						<span className="text-xs text-muted-foreground">{summary}</span>
					</span>
					<ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
				</button>
			</CollapsibleTrigger>
			<CollapsibleContent>
				<div className="border-t border-border px-4 py-4">{children}</div>
			</CollapsibleContent>
		</Collapsible>
	);
}
