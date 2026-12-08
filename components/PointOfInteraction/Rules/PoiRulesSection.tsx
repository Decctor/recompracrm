import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { PropsWithChildren, ReactNode } from "react";

/** Tons do quadrado de ícone de cada grupo; todos da paleta fechada (DESIGN.md §2). */
const SECTION_TONES = {
	info: "bg-info-surface text-info-surface-foreground",
	primary: "bg-primary/10 text-primary dark:bg-primary/20",
	success: "bg-success-surface text-success-surface-foreground",
	warning: "bg-warning-surface text-warning-surface-foreground",
} as const;

type PoiRulesSectionProps = PropsWithChildren<{
	icon: LucideIcon;
	tone: keyof typeof SECTION_TONES;
	title: string;
	description: string;
	action?: ReactNode;
}>;

/** Um grupo de regras do painel: ícone, título em frase e uma linha dizendo o que ele decide. */
export function PoiRulesSection({ icon: Icon, tone, title, description, action, children }: PoiRulesSectionProps) {
	return (
		<section className="flex w-full flex-col gap-4 border-b border-border px-6 py-5 last:border-b-0">
			<header className="flex items-start gap-3">
				<span aria-hidden="true" className={cn("flex h-9 w-9 min-w-9 items-center justify-center rounded-xl", SECTION_TONES[tone])}>
					<Icon className="h-4.5 w-4.5" />
				</span>
				<div className="flex min-w-0 grow flex-col gap-0.5">
					<h3 className="text-base leading-tight font-extrabold tracking-tight">{title}</h3>
					<p className="text-xs leading-snug text-muted-foreground">{description}</p>
				</div>
				{action}
			</header>
			{children}
		</section>
	);
}

/** Uma pergunta dentro do grupo, em frase, acima das opções. */
export function PoiRulesQuestion({ label, children }: PropsWithChildren<{ label: string }>) {
	return (
		<div className="flex w-full flex-col gap-2">
			<span className="text-sm font-semibold">{label}</span>
			{children}
		</div>
	);
}

/**
 * Regra que o painel mostra mas não edita — mora em outro lugar (o programa de cashback, o suporte).
 * Diz o estado e, quando houver, para onde ir.
 */
export function PoiRulesStatusRow({
	icon: Icon,
	label,
	active,
	activeLabel,
	inactiveLabel,
	description,
	action,
}: {
	icon: LucideIcon;
	label: string;
	active: boolean;
	activeLabel: string;
	inactiveLabel: string;
	description: string;
	action?: ReactNode;
}) {
	return (
		<div className="flex w-full items-start gap-3 rounded-2xl bg-muted/50 p-3">
			<Icon aria-hidden="true" className="mt-0.5 h-4 w-4 min-w-4 text-muted-foreground" />
			<div className="flex min-w-0 grow flex-col gap-1">
				<div className="flex flex-wrap items-center gap-2">
					<span className="text-sm font-semibold">{label}</span>
					<Chip.Root variant={active ? "success" : "muted"} size="xs" shape="pill">
						<Chip.Label weight="bold">{active ? activeLabel : inactiveLabel}</Chip.Label>
					</Chip.Root>
				</div>
				<p className="text-xs leading-snug text-muted-foreground">{description}</p>
			</div>
			{action}
		</div>
	);
}
