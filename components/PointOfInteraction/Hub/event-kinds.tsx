import { POI_OPERATION_KINDS } from "@/components/PointOfInteraction/operation-kinds";
import { cn } from "@/lib/utils";
import type { TPoiHubEventKindEnum } from "@/schemas/enums";
import { BadgePercent, CirclePlus, Gift, type LucideIcon, PenLine, Ticket, UserPlus, X } from "lucide-react";

/**
 * Tipos de evento do histórico do hub, com a mesma cor das operações do ponto de interação
 * (`operation-kinds.tsx`): verde pontua, azul usa saldo como desconto, violeta troca por recompensa
 * (tracejado quando avulsa). Cupom é o ouro da marca, rejeição o destrutivo e cadastro o neutro.
 */
type TPoiHubEventKindMeta = {
	label: string;
	shortLabel: string;
	icon: LucideIcon;
	/** Quadrado sólido do ícone (linha do histórico, opção do filtro, valor do filtro). */
	tile: string;
};

export const POI_HUB_EVENT_KIND_ORDER: TPoiHubEventKindEnum[] = ["PONTUACAO", "DESCONTO", "CUPOM", "RECOMPENSA", "RECOMPENSA_AVULSA", "REJEITADA", "CADASTRO"];

export const POI_HUB_EVENT_KINDS: Record<TPoiHubEventKindEnum, TPoiHubEventKindMeta> = {
	PONTUACAO: { label: "Pontuação", shortLabel: "Pontuação", icon: CirclePlus, tile: POI_OPERATION_KINDS["sale-only"].classes.iconTile },
	DESCONTO: { label: "Desconto com saldo", shortLabel: "Desconto", icon: BadgePercent, tile: POI_OPERATION_KINDS.discount.classes.iconTile },
	CUPOM: { label: "Cupom", shortLabel: "Cupom", icon: Ticket, tile: "bg-brand text-brand-foreground" },
	RECOMPENSA: { label: "Recompensa do catálogo", shortLabel: "Recompensa", icon: Gift, tile: POI_OPERATION_KINDS.prize.classes.iconTile },
	RECOMPENSA_AVULSA: { label: "Recompensa avulsa", shortLabel: "Avulsa", icon: PenLine, tile: POI_OPERATION_KINDS["free-form"].classes.iconTile },
	REJEITADA: { label: "Rejeitada", shortLabel: "Rejeitada", icon: X, tile: "bg-destructive text-white" },
	CADASTRO: { label: "Cadastro no clube", shortLabel: "Cadastro", icon: UserPlus, tile: "bg-muted text-foreground" },
};

const TILE_SIZES = {
	xs: "h-4.5 w-4.5 min-w-4.5 rounded-[5px] [&_svg]:h-3 [&_svg]:w-3",
	sm: "h-5.5 w-5.5 min-w-5.5 rounded-md [&_svg]:h-3.5 [&_svg]:w-3.5",
	md: "h-7 w-7 min-w-7 rounded-md [&_svg]:h-3.5 [&_svg]:w-3.5",
} as const;

export function PoiHubEventKindTile({ kind, size = "md", className }: { kind: TPoiHubEventKindEnum; size?: keyof typeof TILE_SIZES; className?: string }) {
	const meta = POI_HUB_EVENT_KINDS[kind];
	const Icon = meta.icon;
	return (
		<span className={cn("flex items-center justify-center", TILE_SIZES[size], meta.tile, className)} aria-hidden="true">
			<Icon />
		</span>
	);
}
