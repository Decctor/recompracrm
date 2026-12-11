"use client";

import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import { CompetitionBoard } from "@/components/SellerCompetitions/CompetitionBoard";
import { CompetitionCard, CurrentCompetitionHero } from "@/components/SellerCompetitions/CompetitionCards";
import GeneralPaginationComponent from "@/components/Utils/Pagination";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { getErrorMessage } from "@/lib/errors";
import { appRoutes } from "@/lib/navigation/routes";
import type { TGoalPermissions } from "@/lib/permissions/goals";
import { useSellerCompetitionStandings, useSellerCompetitions } from "@/lib/queries/seller-competitions";
import { Plus, Trophy } from "lucide-react";
import Link from "next/link";
import { parseAsString, useQueryState } from "nuqs";
import { useState } from "react";

type CompetitionsPageProps = {
	goalPermissions: TGoalPermissions;
	/** Membro vinculado a um vendedor, sem permissão de metas: só o próprio placar. */
	isSellerView: boolean;
};

export default function CompetitionsPage({ goalPermissions, isSellerView }: CompetitionsPageProps) {
	if (isSellerView) return <SellerCompetitionView />;
	return <ManagerCompetitionsView goalPermissions={goalPermissions} />;
}

/** O vendedor vê o placar da competição vigente, com o anonimato dela aplicado no servidor. */
function SellerCompetitionView() {
	const [periodId, setPeriodId] = useQueryState("periodId", parseAsString);
	const { data: board, isLoading, isError, error } = useSellerCompetitionStandings({ competitionId: null, periodId });

	if (isLoading) return <LoadingComponent />;
	if (isError) return <ErrorComponent msg={getErrorMessage(error)} />;
	if (!board) {
		return (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<Trophy />
					</EmptyMedia>
					<EmptyTitle>Nenhuma competição em andamento</EmptyTitle>
					<EmptyDescription>Quando a loja abrir uma competição, o seu placar aparece aqui.</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}
	return (
		<div className="flex w-full flex-col gap-3 py-3">
			<CompetitionBoard board={board} navigation={{ onSelectPeriod: (id) => void setPeriodId(id) }} />
		</div>
	);
}

/**
 * O gestor abre na competição vigente em destaque (rodada, quanto falta, pódio ao vivo) e, abaixo,
 * todas as competições em cartões. Criar abre o construtor; cada cartão abre a página da competição.
 */
function ManagerCompetitionsView({ goalPermissions }: { goalPermissions: TGoalPermissions }) {
	const [page, setPage] = useState(1);
	const { data, isLoading, isError, error } = useSellerCompetitions({ page });
	const { data: current } = useSellerCompetitionStandings({ competitionId: null, periodId: null });
	const showHero = !!current && (current.competicao.situacao === "EM_ANDAMENTO" || current.competicao.situacao === "AGENDADA");

	const newButton = goalPermissions.criar ? (
		<Button size="sm" asChild>
			<Link href={appRoutes.management.newCompetition()}>
				<Plus />
				NOVA COMPETIÇÃO
			</Link>
		</Button>
	) : null;

	if (isLoading) return <LoadingComponent />;
	if (isError) return <ErrorComponent msg={getErrorMessage(error)} />;
	const competitions = data?.competitions ?? [];

	if (competitions.length === 0 && page === 1) {
		return (
			<div className="flex w-full flex-col py-3">
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<Trophy />
						</EmptyMedia>
						<EmptyTitle>Crie a primeira competição</EmptyTitle>
						<EmptyDescription>
							Pontue a equipe por valor vendido, número de vendas, clientes novos e mais. O ranking sai toda semana no WhatsApp de cada vendedor.
						</EmptyDescription>
					</EmptyHeader>
					{newButton ? <EmptyContent>{newButton}</EmptyContent> : null}
				</Empty>
			</div>
		);
	}

	return (
		<div className="flex w-full flex-col gap-5 py-3">
			{showHero && current ? <CurrentCompetitionHero board={current} /> : null}

			<div className="flex flex-col gap-3">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<h2 className="text-sm font-semibold text-muted-foreground">Todas as competições</h2>
					{newButton}
				</div>
				<div className="grid w-full grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
					{competitions.map((competition) => (
						<CompetitionCard key={competition.id} competition={competition} />
					))}
				</div>
				{(data?.totalPages ?? 1) > 1 ? (
					<GeneralPaginationComponent activePage={page} totalPages={data?.totalPages ?? 1} selectPage={setPage} queryLoading={isLoading} />
				) : null}
			</div>
		</div>
	);
}
