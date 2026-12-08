import type { TSellerCompetitionFormSection } from "@/lib/seller-competitions/form";
import { CalendarRange, Eye, Gift, ListChecks, type LucideIcon, Sparkles, Users } from "lucide-react";

export const COMPETITION_STAGE_IDS = ["formato", "pontuacao", "premios", "participantes", "visibilidade", "revisao"] as const;
export type TCompetitionStageId = (typeof COMPETITION_STAGE_IDS)[number];

export type TCompetitionStageMeta = {
	id: TCompetitionStageId;
	label: string;
	title: string;
	description: string;
	icon: LucideIcon;
	/** A seção do formulário que a etapa valida; a revisão valida todas. */
	section: TSellerCompetitionFormSection | null;
};

export const COMPETITION_STAGES: Record<TCompetitionStageId, TCompetitionStageMeta> = {
	formato: {
		id: "formato",
		label: "Formato",
		title: "Quando a competição acontece",
		description: "Rodadas semanais, mensais ou um período único. Cada rodada tem ranking e prêmios próprios.",
		icon: CalendarRange,
		section: "FORMATO",
	},
	pontuacao: {
		id: "pontuacao",
		label: "Pontuação",
		title: "O que vale ponto",
		description: "Escolha o que conta e quanto vale. Os pontos de cada critério se somam.",
		icon: Sparkles,
		section: "PONTUACAO",
	},
	premios: {
		id: "premios",
		label: "Prêmios",
		title: "O que os vendedores ganham",
		description: "Por posição no pódio, por pontuação alcançada, ou os dois. Vale para cada rodada.",
		icon: Gift,
		section: "PREMIOS",
	},
	participantes: {
		id: "participantes",
		label: "Participantes",
		title: "Quem participa",
		description: "Toda a equipe de vendas ou só alguns vendedores.",
		icon: Users,
		section: "PARTICIPANTES",
	},
	visibilidade: {
		id: "visibilidade",
		label: "Visibilidade e envio",
		title: "O que cada vendedor vê",
		description: "Quanto dos colegas aparece no ranking e quando ele chega no WhatsApp.",
		icon: Eye,
		section: "VISIBILIDADE",
	},
	revisao: {
		id: "revisao",
		label: "Revisão",
		title: "Confira e publique",
		description: "Publicada, a competição começa a contar no primeiro dia. Como rascunho, ninguém vê.",
		icon: ListChecks,
		section: null,
	},
};

export const COMPETITION_STAGE_ORDER: TCompetitionStageId[] = [...COMPETITION_STAGE_IDS];

export function stageForSection(section: TSellerCompetitionFormSection): TCompetitionStageId {
	return COMPETITION_STAGE_ORDER.find((stage) => COMPETITION_STAGES[stage].section === section) ?? "formato";
}
