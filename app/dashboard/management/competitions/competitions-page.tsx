"use client";

import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import { ControlSellerCompetition } from "@/components/Modals/SellerCompetitions/ControlSellerCompetition";
import { NewSellerCompetition } from "@/components/Modals/SellerCompetitions/NewSellerCompetition";
import { CompetitionBoard } from "@/components/SellerCompetitions/CompetitionBoard";
import { CompetitionPrizeHistory } from "@/components/SellerCompetitions/CompetitionPrizeHistory";
import { SellerCompetitionsList } from "@/components/SellerCompetitions/SellerCompetitionsList";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Tabs, TabsContent, TabsList, TabsTrigger, tabsPageToolbarActionsClassName, tabsPageToolbarClassName } from "@/components/ui/tabs";
import { getErrorMessage } from "@/lib/errors";
import { settleSellerCompetitionPeriod } from "@/lib/mutations/seller-competitions";
import type { TGoalPermissions } from "@/lib/permissions/goals";
import { useSellerCompetitionStandings } from "@/lib/queries/seller-competitions";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ListOrdered, Pencil, Plus, Trophy } from "lucide-react";
import { parseAsString, parseAsStringEnum, useQueryState } from "nuqs";
import { useState } from "react";
import { toast } from "sonner";

type CompetitionsPageProps = {
	goalPermissions: TGoalPermissions;
	/** Membro vinculado a um vendedor, sem permissão de metas: só o próprio placar. */
	isSellerView: boolean;
	organizationHasErp: boolean;
	canEditFinances: boolean;
};

export default function CompetitionsPage({ goalPermissions, isSellerView, organizationHasErp, canEditFinances }: CompetitionsPageProps) {
	const queryClient = useQueryClient();
	const [view, setView] = useQueryState("view", parseAsStringEnum(["ranking", "competicoes"]));
	const [competitionId, setCompetitionId] = useQueryState("competicao", parseAsString);
	const [periodId, setPeriodId] = useQueryState("periodo", parseAsString);
	const [newModalIsOpen, setNewModalIsOpen] = useState(false);
	const [editingCompetitionId, setEditingCompetitionId] = useState<string | null>(null);

	const invalidateAll = async () => {
		await Promise.all([
			queryClient.invalidateQueries({ queryKey: ["seller-competitions"] }),
			queryClient.invalidateQueries({ queryKey: ["seller-competition-standings"] }),
			queryClient.invalidateQueries({ queryKey: ["seller-competition-history"] }),
		]);
	};

	const openCompetition = (id: string) => {
		void setPeriodId(null);
		void setCompetitionId(id);
		void setView("ranking");
	};

	const ranking = (
		<CompetitionRankingView
			competitionId={competitionId}
			periodId={periodId}
			onSelectPeriod={(id) => void setPeriodId(id)}
			isSellerView={isSellerView}
			goalPermissions={goalPermissions}
			canEditFinances={canEditFinances}
			onEdit={goalPermissions.editar ? (id) => setEditingCompetitionId(id) : null}
			onCreate={goalPermissions.criar ? () => setNewModalIsOpen(true) : null}
			onSettled={invalidateAll}
		/>
	);

	return (
		<div className="flex h-full w-full flex-col gap-3">
			{isSellerView ? (
				ranking
			) : (
				<Tabs value={view ?? "ranking"} onValueChange={(value) => void setView(value as "ranking" | "competicoes")}>
					<div className={tabsPageToolbarClassName}>
						<TabsList variant="page">
							<TabsTrigger value="ranking">
								<Trophy className="h-4 min-h-4 w-4 min-w-4" />
								Ranking
							</TabsTrigger>
							<TabsTrigger value="competicoes">
								<ListOrdered className="h-4 min-h-4 w-4 min-w-4" />
								Competições
							</TabsTrigger>
						</TabsList>
						{goalPermissions.criar ? (
							<div className={tabsPageToolbarActionsClassName}>
								<Button className="flex items-center gap-2" size="sm" onClick={() => setNewModalIsOpen(true)}>
									<Plus className="h-4 min-h-4 w-4 min-w-4" />
									NOVA COMPETIÇÃO
								</Button>
							</div>
						) : null}
					</div>
					<TabsContent value="ranking">{ranking}</TabsContent>
					<TabsContent value="competicoes">
						<SellerCompetitionsList
							goalPermissions={goalPermissions}
							onOpen={openCompetition}
							onEdit={(id) => setEditingCompetitionId(id)}
							onCreate={goalPermissions.criar ? () => setNewModalIsOpen(true) : null}
							onSettled={invalidateAll}
						/>
					</TabsContent>
				</Tabs>
			)}

			{newModalIsOpen ? (
				<NewSellerCompetition organizationHasErp={organizationHasErp} closeModal={() => setNewModalIsOpen(false)} callbacks={{ onSettled: invalidateAll }} />
			) : null}
			{editingCompetitionId ? (
				<ControlSellerCompetition
					competitionId={editingCompetitionId}
					organizationHasErp={organizationHasErp}
					closeModal={() => setEditingCompetitionId(null)}
					callbacks={{ onSettled: invalidateAll }}
				/>
			) : null}
		</div>
	);
}

type CompetitionRankingViewProps = {
	competitionId: string | null;
	periodId: string | null;
	onSelectPeriod: (periodId: string) => void;
	isSellerView: boolean;
	goalPermissions: TGoalPermissions;
	canEditFinances: boolean;
	onEdit: ((competitionId: string) => void) | null;
	onCreate: (() => void) | null;
	onSettled: () => Promise<void>;
};

function CompetitionRankingView({
	competitionId,
	periodId,
	onSelectPeriod,
	isSellerView,
	goalPermissions,
	canEditFinances,
	onEdit,
	onCreate,
	onSettled,
}: CompetitionRankingViewProps) {
	const { data: board, isLoading, isError, error } = useSellerCompetitionStandings({ competitionId, periodId });

	const { mutate: settle, isPending: isSettling } = useMutation({
		mutationKey: ["settle-seller-competition-period"],
		mutationFn: settleSellerCompetitionPeriod,
		onSuccess: (response) => toast.success(response.message),
		onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
		onSettled: () => onSettled(),
	});

	if (isLoading) return <LoadingComponent />;
	if (isError) return <ErrorComponent msg={getErrorMessage(error)} />;
	if (!board) {
		return (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<Trophy />
					</EmptyMedia>
					<EmptyTitle>{isSellerView ? "Nenhuma competição em andamento" : "Crie a primeira competição"}</EmptyTitle>
					<EmptyDescription>
						{isSellerView
							? "Quando a loja abrir uma competição, o seu placar aparece aqui."
							: "Pontue a equipe por valor vendido, número de vendas, clientes novos e mais. O ranking sai toda semana no WhatsApp de cada vendedor."}
					</EmptyDescription>
				</EmptyHeader>
				{onCreate ? (
					<EmptyContent>
						<Button size="sm" onClick={onCreate}>
							<Plus />
							NOVA COMPETIÇÃO
						</Button>
					</EmptyContent>
				) : null}
			</Empty>
		);
	}

	const period = board.periodo;
	// "Apurar agora" só depois do fim do período: antes disso ainda há vendas por vir.
	const canSettleNow =
		goalPermissions.editar && !!period && !period.dataApuracao && !period.emAndamento && new Date(period.fim).getTime() <= Date.now();
	const actions =
		!isSellerView && (canSettleNow || onEdit) ? (
			<>
				{canSettleNow && period ? (
					<Button size="xs" disabled={isSettling} onClick={() => settle({ periodId: period.id })}>
						APURAR AGORA
					</Button>
				) : null}
				{onEdit && board.competicao.situacao !== "CANCELADA" ? (
					<Button size="xs" variant="outline" onClick={() => onEdit(board.competicao.id)}>
						<Pencil />
						EDITAR
					</Button>
				) : null}
			</>
		) : null;

	return (
		<div className="flex w-full flex-col gap-3">
			<CompetitionBoard board={board} navigation={{ onSelectPeriod }} actions={actions} />
			{!isSellerView ? <CompetitionPrizeHistory competitionId={board.competicao.id} canEdit={goalPermissions.editar} canEditFinances={canEditFinances} /> : null}
		</div>
	);
}
