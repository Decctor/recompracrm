"use client";

import { StagedFlowStepper } from "@/components/StagedFlow/StagedFlowStepper";
import { formatQuantity } from "../helpers/format";
import { BUILDER_STAGES, type TBuilderStageId } from "../helpers/stages";
import { useBuilder } from "./builder-provider";

/** Três etapas lado a lado; o subtítulo resume o que já foi escolhido em cada uma. */
export default function BuilderStepper() {
	const { stage, goToStage, isStageLocked, selection, recipe, plan, manualInputsCount, manualOutputsCount } = useBuilder();

	function getSubLabel(stageId: TBuilderStageId, placeholder: string) {
		if (stageId === "recipe") {
			if (selection?.kind === "manual") return "Produção manual";
			if (selection?.kind === "recipe") return recipe?.titulo ?? selection.preview?.titulo ?? "Carregando…";
			return placeholder;
		}
		if (stageId === "quantities") {
			if (selection?.kind === "manual") return `${manualInputsCount} entradas · ${manualOutputsCount} saídas`;
			if (plan && !plan.missingOutput) {
				const saldo = plan.escala.quantidadeSaldo;
				return `${formatQuantity(plan.escala.quantidadeSaida, plan.unit)}${saldo > 0 ? ` · saldo ${formatQuantity(saldo, plan.unit)}` : ""}`;
			}
			return placeholder;
		}
		return placeholder;
	}

	return (
		<StagedFlowStepper
			ariaLabel="Etapas da produção"
			current={stage}
			onSelect={goToStage}
			stages={BUILDER_STAGES.map((item) => ({
				id: item.id,
				label: item.label,
				subLabel: getSubLabel(item.id, item.placeholder),
				locked: isStageLocked(item.id),
			}))}
		/>
	);
}
