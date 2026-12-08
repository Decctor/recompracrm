"use client";

import { Chip } from "@/components/ui/chip";
import type { TSellerCompetitionLifecycle } from "@/lib/seller-competitions/periods";
import { LIFECYCLE_VISUALS } from "./competition-visuals";

/** A situação da competição como chip: mesmo ícone, cor e rótulo na lista, no cabeçalho e no placar. */
export function LifecycleChip({ situacao, size = "sm" }: { situacao: TSellerCompetitionLifecycle; size?: "xs" | "sm" | "md" }) {
	const visual = LIFECYCLE_VISUALS[situacao];
	const Icon = visual.icon;
	return (
		<Chip.Root variant={visual.chip} size={size} shape="pill" title={visual.hint}>
			<Chip.Icon>
				<Icon aria-hidden />
			</Chip.Icon>
			<Chip.Label weight="semibold">{visual.label}</Chip.Label>
		</Chip.Root>
	);
}
