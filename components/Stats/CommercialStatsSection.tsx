"use client";
import GroupedStatsBlock from "@/components/SalesStats/Blocks/GroupedStatsBlock";
import OverallStatsBlock from "@/components/SalesStats/Blocks/OverallStatsBlock";
import SalesGraphBlock from "@/components/SalesStats/Blocks/SalesGraphBlock";
import { CommercialInlineFilters } from "@/components/Stats/CommercialInlineFilters";
import { ComparisonPeriodFilter } from "@/components/Stats/ComparisonPeriodFilter";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { useSalesResultsUrlState } from "@/lib/hooks/use-sales-results-url-state";
import { resolveComparisonPeriod } from "@/lib/period-presets";
import dayjs from "dayjs";

type CommercialStatsSectionProps = {
	user: TAuthUserSession["user"];
	userOrg: NonNullable<TAuthUserSession["membership"]>["organizacao"];
	membership: NonNullable<TAuthUserSession["membership"]>;
	/** Ids de vendedor já resolvidos a partir de `resultados.escopo` (que guarda ids de usuário). */
	scopeSellersIds: string[] | null;
};

/**
 * Análise comercial do período. Os filtros vivem na URL (`lib/sales/results/url-state.ts`), os
 * mesmos do comparativo: o recorte pode ser compartilhado por link e sobrevive à troca de aba.
 */
export function CommercialStatsSection({ user, userOrg, membership, scopeSellersIds }: CommercialStatsSectionProps) {
	const { queryParams, updateQueryParams, base, comparisonSelection, updateComparison } = useSalesResultsUrlState({
		scopeSellersIds,
		allowNoComparison: true,
	});

	// A comparação vive fora de `queryParams`: só os cards a usam, e trocá-la não deve recarregar o
	// gráfico e os agrupamentos. O "agora" vai ao minuto para a chave da consulta não mudar a cada
	// render.
	const referenceDate = dayjs().startOf("minute").toDate();
	const comparisonPeriod = resolveComparisonPeriod(comparisonSelection, base, referenceDate);

	return (
		<div className="w-full flex flex-col gap-3">
			<CommercialInlineFilters scopeSellersIds={scopeSellersIds} queryParams={queryParams} updateQueryParams={updateQueryParams}>
				<ComparisonPeriodFilter base={base} referenceDate={referenceDate} value={comparisonSelection} onChange={updateComparison} allowNone />
			</CommercialInlineFilters>
			<OverallStatsBlock
				generalQueryParams={queryParams}
				comparisonPeriod={comparisonPeriod ? { after: comparisonPeriod.after.toISOString(), before: comparisonPeriod.before.toISOString() } : null}
				user={user}
				userMembership={membership}
				userOrg={userOrg}
			/>
			<SalesGraphBlock generalQueryParams={queryParams} user={user} />
			<GroupedStatsBlock generalQueryParams={queryParams} user={user} userOrg={userOrg} />
		</div>
	);
}
