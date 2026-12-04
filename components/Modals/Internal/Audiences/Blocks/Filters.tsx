"use client";

import AudiencePreviewPanel from "@/app/dashboard/growth/campaigns/_module/shared/form/Blocks/FilterTree/AudiencePreviewPanel";
import FilterTreeEditor from "@/app/dashboard/growth/campaigns/_module/shared/form/Blocks/FilterTree/FilterTreeEditor";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { pruneIncompleteFilterGroups } from "@/lib/campaigns/filter-tree";
import { useAudiencePreview } from "@/lib/queries/audiences";
import type { TUseInternalAudienceState } from "@/state-hooks/use-internal-audience-state";
import { Filter } from "lucide-react";

type AudienceFiltersBlockProps = {
	filtros: TUseInternalAudienceState["state"]["filtros"];
	segmentacoes: TUseInternalAudienceState["state"]["segmentacoes"];
	addFilterCondition: TUseInternalAudienceState["addFilterCondition"];
	updateFilterCondition: TUseInternalAudienceState["updateFilterCondition"];
	addFilterGroup: TUseInternalAudienceState["addFilterGroup"];
	updateFilterGroupOperator: TUseInternalAudienceState["updateFilterGroupOperator"];
	removeFilterNode: TUseInternalAudienceState["removeFilterNode"];
};

export default function AudienceFiltersBlock({ filtros, segmentacoes, ...actions }: AudienceFiltersBlockProps) {
	// A prévia ignora grupos ainda vazios em vez de mandar ao servidor uma árvore que ele recusa.
	const { filters: previewFilters, prunedGroups } = pruneIncompleteFilterGroups(filtros);
	const isIdle = segmentacoes.length === 0 && !previewFilters;
	const preview = useAudiencePreview({ segmentacoes, filtros: previewFilters }, { enabled: !isIdle });

	return (
		<ResponsiveMenuSection title="FILTROS AVANÇADOS" icon={<Filter className="size-4" />}>
			<p className="text-sm text-muted-foreground">Refine o público além das segmentações.</p>
			<FilterTreeEditor filtros={filtros} audienceNoun="o público" {...actions} />
			<AudiencePreviewPanel
				title="PRÉVIA DO PÚBLICO"
				data={preview.data}
				isLoading={preview.isLoading}
				isFetching={preview.isFetching}
				isError={preview.isError}
				onRetry={() => preview.refetch()}
				idleText={isIdle ? "Escolha segmentações ou adicione um filtro para ver quantos clientes entram." : null}
				prunedGroups={prunedGroups}
			/>
		</ResponsiveMenuSection>
	);
}
