"use client";

import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import { resolveCampaignStatsComparisonPeriod } from "@/lib/campaigns/stats-period";
import { getErrorMessage } from "@/lib/errors";
import { useStatsPeriodUrlState } from "@/lib/hooks/use-stats-period-url-state";
import type { TProductionPagePermissions } from "../../_lib/require-production-access";
import { useProductionStats } from "@/lib/queries/productions";
import { cn } from "@/lib/utils";
import { parseAsArrayOf, parseAsString, useQueryState } from "nuqs";
import { useMemo } from "react";
import { InputsConsumed } from "./inputs-consumed";
import { RecipesRanking } from "./recipes-ranking";
import { ResultSection } from "./result-section";
import { StatsToolbar } from "./stats-toolbar";
import { YieldSection } from "./yield-section";

type ProductionStatsPageProps = {
	/** A rota já exige `visualizar`; daqui só importa `visualizarCustos`, que esconde custo e margem. */
	permissions: TProductionPagePermissions;
};

/**
 * Estatísticas de produção: resultado do período contra o anterior, rendimento, ranking de receitas e
 * insumos consumidos. Uma consulta só alimenta todos os blocos — tudo sai das produções concluídas.
 */
export default function ProductionStatsPage({ permissions }: ProductionStatsPageProps) {
	const canViewCosts = permissions.visualizarCustos;
	// Período e receitas vivem na URL: o recorte vai num link e sobrevive ao recarregar.
	const { period, setPeriod } = useStatsPeriodUrlState();
	const [recipeIds, setRecipeIds] = useQueryState("recipeIds", parseAsArrayOf(parseAsString).withDefault([]).withOptions({ history: "replace" }));
	const comparingPeriod = useMemo(() => resolveCampaignStatsComparisonPeriod(period), [period]);

	const {
		data: stats,
		isLoading,
		isError,
		error,
		isPlaceholderData,
	} = useProductionStats({
		periodAfter: period.startDate,
		periodBefore: period.endDate,
		comparingPeriodAfter: comparingPeriod.startDate,
		comparingPeriodBefore: comparingPeriod.endDate,
		recipeIds,
	});

	return (
		<div className="flex w-full flex-col gap-3">
			<StatsToolbar period={period} onPeriodChange={setPeriod} recipeIds={recipeIds} onRecipeIdsChange={setRecipeIds} />
			{isLoading ? <LoadingComponent /> : null}
			{isError && !stats ? <ErrorComponent msg={getErrorMessage(error)} /> : null}
			{stats ? (
				<div className={cn("flex w-full flex-col gap-3 transition-opacity", isPlaceholderData && "opacity-60")} aria-busy={isPlaceholderData}>
					<ResultSection stats={stats} period={period} comparingPeriod={comparingPeriod} canViewCosts={canViewCosts} />
					<YieldSection stats={stats} canViewCosts={canViewCosts} />
					<div className="grid w-full grid-cols-1 items-start gap-3 2xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
						<RecipesRanking ranking={stats.ranking} />
						<InputsConsumed inputs={stats.inputs} canViewCosts={canViewCosts} />
					</div>
				</div>
			) : null}
		</div>
	);
}
