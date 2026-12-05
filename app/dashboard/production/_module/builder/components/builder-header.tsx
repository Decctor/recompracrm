"use client";

import { StagedFlowHeader } from "@/components/StagedFlow/StagedFlowHeader";
import BuilderStepper from "./builder-stepper";

export default function BuilderHeader({ onBack }: { onBack: () => void }) {
	return (
		<StagedFlowHeader eyebrow="Nova produção" title="CONSTRUTOR DE PRODUÇÃO" onBack={onBack}>
			<BuilderStepper />
		</StagedFlowHeader>
	);
}
