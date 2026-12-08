import type { TSellerCompetitionLifecycle } from "@/lib/seller-competitions/periods";
import type { TSellerCompetitionMetricEnum, TSellerCompetitionRecurrenceEnum } from "@/schemas/enums";
import {
	Ban,
	CalendarClock,
	CalendarDays,
	CalendarRange,
	CircleDollarSign,
	Flag,
	IdCard,
	type LucideIcon,
	PencilLine,
	Radio,
	Receipt,
	ShoppingBag,
	Target,
	UserPlus,
} from "lucide-react";

/**
 * Ícones e tons das competições. A cor confirma o que o ícone e o texto já dizem, nunca vem
 * sozinha, e fica dentro da paleta fechada do DESIGN.md: sucesso, informação, aviso, primário, ouro
 * da marca e neutro — violeta, magenta e laranja são só dos cupons.
 *
 * As classes vêm escritas por inteiro porque o Tailwind só gera as utilidades que encontra no código.
 */
export type TCompetitionTone = {
	/** Quadrado do ícone: fundo suave com o ícone no tom. */
	iconBox: string;
	/** Fundo e borda de um cartão selecionado nesse tom. */
	selected: string;
	/** Só a cor do texto. */
	text: string;
};

const TONES = {
	success: {
		iconBox: "bg-success-surface text-success-surface-foreground",
		selected: "border-success/50 bg-success-surface/60",
		text: "text-success-surface-foreground",
	},
	info: {
		iconBox: "bg-info-surface text-info-surface-foreground",
		selected: "border-info/50 bg-info-surface/60",
		text: "text-info-surface-foreground",
	},
	primary: {
		iconBox: "bg-primary/10 text-primary",
		selected: "border-primary/50 bg-primary/[0.06]",
		text: "text-primary",
	},
	brand: {
		iconBox: "bg-brand/20 text-foreground",
		selected: "border-brand/60 bg-brand/[0.08]",
		text: "text-foreground",
	},
	warning: {
		iconBox: "bg-warning-surface text-warning-surface-foreground",
		selected: "border-warning/50 bg-warning-surface/60",
		text: "text-warning-surface-foreground",
	},
	neutral: {
		iconBox: "bg-muted text-foreground/80",
		selected: "border-foreground/30 bg-muted/40",
		text: "text-foreground/80",
	},
	danger: {
		iconBox: "bg-destructive-surface text-destructive-surface-foreground",
		selected: "border-destructive/50 bg-destructive-surface/60",
		text: "text-destructive-surface-foreground",
	},
} satisfies Record<string, TCompetitionTone>;

export type TCompetitionToneName = keyof typeof TONES;
export const COMPETITION_TONES: Record<TCompetitionToneName, TCompetitionTone> = TONES;

/** Valor vendido é dinheiro (sucesso); cliente novo é o ouro da marca, o mesmo do cashback. */
export const METRIC_VISUALS: Record<TSellerCompetitionMetricEnum, { icon: LucideIcon; tone: TCompetitionToneName }> = {
	VALOR_VENDIDO: { icon: CircleDollarSign, tone: "success" },
	QUANTIDADE_VENDAS: { icon: ShoppingBag, tone: "info" },
	TICKET_MEDIO: { icon: Receipt, tone: "primary" },
	NOVOS_CLIENTES: { icon: UserPlus, tone: "brand" },
	VENDAS_IDENTIFICADAS: { icon: IdCard, tone: "neutral" },
	ATINGIMENTO_META: { icon: Target, tone: "warning" },
};

export const LIFECYCLE_VISUALS: Record<
	TSellerCompetitionLifecycle,
	{ label: string; icon: LucideIcon; chip: "muted" | "info" | "success" | "destructive"; hint: string }
> = {
	RASCUNHO: { label: "Rascunho", icon: PencilLine, chip: "muted", hint: "Ninguém vê ainda. Publique para começar a contar." },
	AGENDADA: { label: "Agendada", icon: CalendarClock, chip: "info", hint: "Publicada. Começa a contar no primeiro dia." },
	EM_ANDAMENTO: { label: "Em andamento", icon: Radio, chip: "success", hint: "O ranking muda a cada venda." },
	ENCERRADA: { label: "Encerrada", icon: Flag, chip: "muted", hint: "Terminou. As rodadas apuradas ficam no histórico." },
	CANCELADA: { label: "Cancelada", icon: Ban, chip: "destructive", hint: "Cancelada. Nada novo é apurado nem enviado." },
};

export const RECURRENCE_VISUALS: Record<TSellerCompetitionRecurrenceEnum, { label: string; short: string; description: string; icon: LucideIcon }> = {
	SEMANAL: {
		label: "Semanal",
		short: "Rodadas semanais",
		description: "Um ranking novo toda semana, com prêmios próprios.",
		icon: CalendarDays,
	},
	MENSAL: {
		label: "Mensal",
		short: "Rodadas mensais",
		description: "Um ranking por mês, com parcial semanal no WhatsApp.",
		icon: CalendarRange,
	},
	NENHUMA: {
		label: "Período único",
		short: "Rodada única",
		description: "Um ranking só, do primeiro ao último dia.",
		icon: Flag,
	},
};

/** Ouro, prata e bronze: os mesmos tons das coroas do `Ranking`. Do 4º em diante, neutro. */
export function resolveMedalClasses(position: number) {
	if (position === 1) return { box: "bg-brand/20 text-foreground ring-1 ring-brand/50", icon: "text-brand" };
	if (position === 2) return { box: "bg-muted text-foreground ring-1 ring-muted-foreground/30", icon: "text-muted-foreground" };
	if (position === 3) return { box: "bg-orange-600/10 text-foreground ring-1 ring-orange-600/35", icon: "text-orange-600" };
	return { box: "bg-muted/60 text-foreground/80", icon: "text-foreground/60" };
}

/** "2026-12-14" → "14/12/2026". */
export function formatDayKeyLong(key: string) {
	return key.split("-").reverse().join("/");
}
