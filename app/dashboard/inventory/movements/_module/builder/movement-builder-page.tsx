"use client";

import { appRoutes } from "@/lib/navigation/routes";
import type { TStockMovementDirectionEnum } from "@/schemas/enums";
import { useRouter } from "next/navigation";
import MovementActionBar from "./components/movement-action-bar";
import MovementHeader from "./components/movement-header";
import { MovementProvider, useMovement } from "./components/movement-provider";
import MovementResult from "./components/movement-result";
import StageItems from "./stages/stage-items";
import StageQuantities from "./stages/stage-quantities";
import StageReview from "./stages/stage-review";

type MovementBuilderPageProps = {
	initialDirection: TStockMovementDirectionEnum;
	initialProductId: string | null;
	initialProductVariantId: string | null;
	canViewCosts: boolean;
};

/**
 * Movimentação manual de estoque em página cheia, pensada para o tablet do balcão: itens → quantidades →
 * revisão. Entrada e saída são o mesmo fluxo; a direção é escolhida na primeira etapa.
 */
export default function MovementBuilderPage({ initialDirection, initialProductId, initialProductVariantId, canViewCosts }: MovementBuilderPageProps) {
	return (
		// A chave recomeça o fluxo quando o link muda (a página é a mesma para `?direction=` e `?productId=`).
		<MovementProvider
			key={`${initialDirection}:${initialProductId ?? ""}:${initialProductVariantId ?? ""}`}
			initialDirection={initialDirection}
			initialProductId={initialProductId}
			initialProductVariantId={initialProductVariantId}
			canViewCosts={canViewCosts}
		>
			<MovementBuilderContent />
		</MovementProvider>
	);
}

function MovementBuilderContent() {
	const router = useRouter();
	const { stage, result } = useMovement();

	return (
		<div className="flex w-full flex-col gap-3.5 py-4 tabular-nums">
			<MovementHeader onBack={() => router.push(appRoutes.inventory.movements())} />
			{result ? (
				<MovementResult />
			) : (
				<>
					{stage === "items" ? <StageItems /> : null}
					{stage === "quantities" ? <StageQuantities /> : null}
					{stage === "review" ? <StageReview /> : null}
					<MovementActionBar />
				</>
			)}
		</div>
	);
}
