"use client";

import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import { StatEmptyState } from "@/components/SalesStats/StatEmptyState";
import { CommercialInlineFilters } from "@/components/Stats/CommercialInlineFilters";
import { ComparisonPeriodFilter } from "@/components/Stats/ComparisonPeriodFilter";
import { getErrorMessage } from "@/lib/errors";
import { useSalesResultsUrlState } from "@/lib/hooks/use-sales-results-url-state";
import { resolveComparisonPeriod } from "@/lib/period-presets";
import { useSalesComparison } from "@/lib/queries/stats/comparison";
import dayjs from "dayjs";
import { ChartNoAxesColumnIncreasing } from "lucide-react";
import { ComparisonChartBlock } from "./comparison-chart-block";
import { ComparisonRankingsBlock } from "./comparison-rankings-block";
import { ComparisonSummaryBlock } from "./comparison-summary-block";

type ComparisonViewProps = {
	/** Ids de vendedor do escopo de resultados do membro; `null` = sem escopo (organização inteira). */
	scopeSellersIds: string[] | null;
};

/**
 * Comparativo de dois períodos. O período base e os filtros são os mesmos da análise comercial
 * (`lib/sales/results/url-state.ts`), e tudo vive na URL para que a comparação possa ser
 * compartilhada. Uma regra (`compare`) acompanha o período base; só o recorte personalizado
 * (`compareAfter`/`compareBefore`) fixa datas.
 */
export function ComparisonView({ scopeSellersIds }: ComparisonViewProps) {
	const { queryParams, updateQueryParams, base, comparisonSelection, updateComparison } = useSalesResultsUrlState({
		scopeSellersIds,
		allowNoComparison: false,
	});
	// O "agora" vai ao minuto: a chave da consulta não muda a cada render.
	const referenceDate = dayjs().startOf("minute").toDate();
	// Sem "sem comparação" aqui, a seleção sempre resolve num recorte.
	const comparacao = resolveComparisonPeriod(comparisonSelection, base, referenceDate) ?? base;

	const { data, isLoading, isError, error } = useSalesComparison({
		base,
		comparacao,
		filters: {
			total: queryParams.total,
			sellersIds: queryParams.sellersIds,
			integrationsIds: queryParams.integrationsIds,
			clientRFMTitles: queryParams.clientRFMTitles,
			excludedSalesIds: queryParams.excludedSalesIds,
		},
	});

	const hasSales = (data?.qtdeVendas.base ?? 0) > 0 || (data?.qtdeVendas.comparacao ?? 0) > 0;

	return (
		<div className="flex w-full flex-col gap-4">
			<CommercialInlineFilters scopeSellersIds={scopeSellersIds} queryParams={queryParams} updateQueryParams={updateQueryParams}>
				<ComparisonPeriodFilter base={base} referenceDate={referenceDate} value={comparisonSelection} onChange={updateComparison} />
			</CommercialInlineFilters>

			{isLoading ? (
				<LoadingComponent />
			) : isError ? (
				<ErrorComponent msg={getErrorMessage(error)} />
			) : !data ? null : !hasSales ? (
				<StatEmptyState
					icon={ChartNoAxesColumnIncreasing}
					title="Nenhuma venda nos dois períodos"
					description="Ajuste os períodos ou os filtros para ver a comparação."
				/>
			) : (
				<>
					<ComparisonSummaryBlock data={data} />
					<ComparisonChartBlock data={data} />
					<ComparisonRankingsBlock data={data} />
				</>
			)}
		</div>
	);
}
