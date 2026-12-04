"use client";

import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { pruneIncompleteFilterGroups } from "@/lib/campaigns/filter-tree";
import { useCampaignUtilPreviewAudience } from "@/lib/queries/campaigns";
import type { TUseCampaignState } from "@/state-hooks/use-campaign-state";
import { Filter } from "lucide-react";
import AudiencePreviewPanel from "./FilterTree/AudiencePreviewPanel";
import FilterTreeEditor from "./FilterTree/FilterTreeEditor";

type CampaignsFiltersBlockProps = {
	filtros: TUseCampaignState["state"]["filtros"];
	campaignSegmentations: TUseCampaignState["state"]["segmentations"];
	addFilterCondition: TUseCampaignState["addFilterCondition"];
	updateFilterCondition: TUseCampaignState["updateFilterCondition"];
	addFilterGroup: TUseCampaignState["addFilterGroup"];
	updateFilterGroupOperator: TUseCampaignState["updateFilterGroupOperator"];
	removeFilterNode: TUseCampaignState["removeFilterNode"];
};

export default function CampaignsFiltersBlock({ filtros, campaignSegmentations, ...actions }: CampaignsFiltersBlockProps) {
	const activeSegmentations = campaignSegmentations.filter((item) => !item.deletar).map((item) => item.segmentacao);
	// A prévia ignora grupos ainda vazios em vez de mandar ao servidor uma árvore que ele recusa.
	const { filters: previewFilters, prunedGroups } = pruneIncompleteFilterGroups(filtros);
	const preview = useCampaignUtilPreviewAudience({ segmentations: activeSegmentations, filters: previewFilters });

	return (
		<ResponsiveMenuSection title="FILTROS" icon={<Filter className="size-4" />}>
			<p className="text-sm text-muted-foreground">Refine quem recebe a campanha além das segmentações.</p>
			<FilterTreeEditor filtros={filtros} audienceNoun="a audiência" {...actions} />
			<AudiencePreviewPanel
				title="PRÉVIA DA AUDIÊNCIA"
				data={preview.data}
				isLoading={preview.isLoading}
				isFetching={preview.isFetching}
				isError={preview.isError}
				onRetry={() => preview.refetch()}
				prunedGroups={prunedGroups}
			/>
		</ResponsiveMenuSection>
	);
}
