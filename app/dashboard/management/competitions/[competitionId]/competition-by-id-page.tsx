"use client";

import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import { CompetitionPrizeHistory } from "@/components/SellerCompetitions/CompetitionPrizeHistory";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getErrorMessage } from "@/lib/errors";
import type { TGoalPermissions } from "@/lib/permissions/goals";
import { useSellerCompetitionById } from "@/lib/queries/seller-competitions";
import { useQueryClient } from "@tanstack/react-query";
import { History, PencilLine, Trophy } from "lucide-react";
import { parseAsStringEnum, useQueryState } from "nuqs";
import { CompetitionDetailHeader } from "./_components/CompetitionDetailHeader";
import { CompetitionRankingTab } from "./_components/CompetitionRankingTab";
import { CompetitionRegistryTab } from "./_components/CompetitionRegistryTab";

const TABS = ["ranking", "rodadas", "cadastro"] as const;
type TCompetitionTab = (typeof TABS)[number];

type CompetitionByIdPageProps = {
	competitionId: string;
	goalPermissions: TGoalPermissions;
	organizationHasErp: boolean;
	canEditFinances: boolean;
};

/**
 * A página de uma competição, em abas: o placar (padrão — é o que se abre para ver), o acerto das
 * rodadas apuradas e o cadastro editável por seção. Um rascunho abre no cadastro: ainda não há
 * placar a mostrar.
 */
export default function CompetitionByIdPage({ competitionId, goalPermissions, organizationHasErp, canEditFinances }: CompetitionByIdPageProps) {
	const queryClient = useQueryClient();
	const [tab, setTab] = useQueryState("tab", parseAsStringEnum([...TABS]));
	const { data: competition, queryKey, isLoading, isError, error } = useSellerCompetitionById({ id: competitionId });

	const invalidateAll = async () => {
		await Promise.all([
			queryClient.invalidateQueries({ queryKey: ["seller-competitions"] }),
			queryClient.invalidateQueries({ queryKey }),
			queryClient.invalidateQueries({ queryKey: ["seller-competition-standings"] }),
			queryClient.invalidateQueries({ queryKey: ["seller-competition-history"] }),
		]);
	};

	if (isLoading) return <LoadingComponent />;
	if (isError) return <ErrorComponent msg={getErrorMessage(error)} />;
	if (!competition) return null;

	const isDraft = competition.situacao === "RASCUNHO";
	const activeTab: TCompetitionTab = tab ?? (isDraft ? "cadastro" : "ranking");

	return (
		<div className="flex w-full max-w-full grow flex-col gap-6 overflow-x-hidden bg-background py-3">
			<CompetitionDetailHeader competition={competition} goalPermissions={goalPermissions} onSettled={invalidateAll} />
			<Tabs value={activeTab} onValueChange={(value) => void setTab(value as TCompetitionTab)}>
				{/* No celular o rótulo encurta e a barra rola: as três abas por extenso passam de 400px. */}
				<TabsList variant="page" className="max-w-full overflow-x-auto">
					<TabsTrigger value="ranking">
						<Trophy className="h-4 w-4 min-h-4 min-w-4" />
						RANKING
					</TabsTrigger>
					<TabsTrigger value="rodadas">
						<History className="h-4 w-4 min-h-4 min-w-4" />
						<span className="sm:hidden">RODADAS</span>
						<span className="hidden sm:inline">RODADAS E PRÊMIOS</span>
						{competition.periodosApurados > 0 ? (
							<span className="flex h-5 items-center rounded-full bg-secondary px-2 text-xs font-bold tabular-nums">{competition.periodosApurados}</span>
						) : null}
					</TabsTrigger>
					<TabsTrigger value="cadastro">
						<PencilLine className="h-4 w-4 min-h-4 min-w-4" />
						CADASTRO
					</TabsTrigger>
				</TabsList>
				<TabsContent value="ranking" className="mt-4">
					{activeTab === "ranking" ? <CompetitionRankingTab competitionId={competition.id} canSettle={goalPermissions.editar} onSettled={invalidateAll} /> : null}
				</TabsContent>
				<TabsContent value="rodadas" className="mt-4">
					{activeTab === "rodadas" ? (
						<CompetitionPrizeHistory competitionId={competition.id} canEdit={goalPermissions.editar} canEditFinances={canEditFinances} />
					) : null}
				</TabsContent>
				<TabsContent value="cadastro" className="mt-4">
					<CompetitionRegistryTab
						competition={competition}
						canEdit={goalPermissions.editar}
						organizationHasErp={organizationHasErp}
						callbacks={{ onMutate: () => void queryClient.cancelQueries({ queryKey }), onSettled: () => void invalidateAll() }}
					/>
				</TabsContent>
			</Tabs>
		</div>
	);
}
