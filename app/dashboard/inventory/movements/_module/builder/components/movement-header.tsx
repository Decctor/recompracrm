"use client";

import { StagedFlowHeader } from "@/components/StagedFlow/StagedFlowHeader";
import { StagedFlowStepper } from "@/components/StagedFlow/StagedFlowStepper";
import { STOCK_MOVEMENT_NATURES } from "@/lib/stock/movement-natures";
import { MOVEMENT_STAGES, type TMovementStageId } from "../helpers/stages";
import { useMovement } from "./movement-provider";

export default function MovementHeader({ onBack }: { onBack: () => void }) {
	const { stage, goToStage, isStageLocked, direction, lines, defaultNature, movingCount } = useMovement();

	function getSubLabel(stageId: TMovementStageId, placeholder: string) {
		if (stageId === "items") {
			if (lines.length === 0) return placeholder;
			return `${direction === "SAIDA" ? "Saída" : "Entrada"} · ${lines.length} ${lines.length === 1 ? "item" : "itens"}`;
		}
		if (stageId === "quantities") {
			if (stage === "items" || lines.length === 0) return placeholder;
			return STOCK_MOVEMENT_NATURES[defaultNature].label;
		}
		return movingCount > 0 && stage === "review" ? `${movingCount} ${movingCount === 1 ? "item" : "itens"} a registrar` : placeholder;
	}

	return (
		<StagedFlowHeader eyebrow="Estoque" title="NOVA MOVIMENTAÇÃO" onBack={onBack}>
			<StagedFlowStepper
				ariaLabel="Etapas da movimentação"
				current={stage}
				onSelect={goToStage}
				stages={MOVEMENT_STAGES.map((item) => ({
					id: item.id,
					label: item.label,
					subLabel: getSubLabel(item.id, item.placeholder),
					locked: isStageLocked(item.id),
				}))}
			/>
		</StagedFlowHeader>
	);
}
