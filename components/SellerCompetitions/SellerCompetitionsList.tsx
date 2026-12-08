"use client";

import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import GeneralPaginationComponent from "@/components/Utils/Pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import type { TGetSellerCompetitionsOutputDefaultCompetition } from "@/app/api/seller-competitions/route";
import { getErrorMessage } from "@/lib/errors";
import { cancelSellerCompetition, deleteSellerCompetition, publishSellerCompetition } from "@/lib/mutations/seller-competitions";
import type { TGoalPermissions } from "@/lib/permissions/goals";
import { useSellerCompetitions } from "@/lib/queries/seller-competitions";
import { SELLER_COMPETITION_METRICS } from "@/lib/seller-competitions/metrics";
import { cn } from "@/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { Ban, Eye, Pencil, Rocket, Trash2, Trophy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

const LIFECYCLE: Record<TGetSellerCompetitionsOutputDefaultCompetition["situacao"], { label: string; className: string }> = {
	RASCUNHO: { label: "RASCUNHO", className: "bg-muted text-muted-foreground" },
	AGENDADA: { label: "AGENDADA", className: "bg-info-surface text-info-surface-foreground" },
	EM_ANDAMENTO: { label: "EM ANDAMENTO", className: "bg-success-surface text-success-surface-foreground" },
	ENCERRADA: { label: "ENCERRADA", className: "bg-muted text-muted-foreground" },
	CANCELADA: { label: "CANCELADA", className: "bg-destructive-surface text-destructive-surface-foreground" },
};
const RECURRENCE_LABELS: Record<TGetSellerCompetitionsOutputDefaultCompetition["recorrencia"], string> = {
	SEMANAL: "Rodadas semanais",
	MENSAL: "Rodadas mensais",
	NENHUMA: "Rodada única",
};

function formatDayKey(key: string) {
	return key.split("-").reverse().join("/");
}

type SellerCompetitionsListProps = {
	goalPermissions: TGoalPermissions;
	onOpen: (competitionId: string) => void;
	onEdit: (competitionId: string) => void;
	onCreate: (() => void) | null;
	onSettled: () => Promise<void>;
};

export function SellerCompetitionsList({ goalPermissions, onOpen, onEdit, onCreate, onSettled }: SellerCompetitionsListProps) {
	const [page, setPage] = useState(1);
	const { data, isLoading, isError, error } = useSellerCompetitions({ page });

	const handlers = {
		onSuccess: (response: { message: string }) => toast.success(response.message),
		onError: (mutationError: Error) => toast.error(getErrorMessage(mutationError)),
		onSettled: () => onSettled(),
	};
	const publish = useMutation({ mutationKey: ["publish-seller-competition"], mutationFn: publishSellerCompetition, ...handlers });
	const cancel = useMutation({ mutationKey: ["cancel-seller-competition"], mutationFn: cancelSellerCompetition, ...handlers });
	const remove = useMutation({ mutationKey: ["delete-seller-competition"], mutationFn: deleteSellerCompetition, ...handlers });
	const isMutating = publish.isPending || cancel.isPending || remove.isPending;

	if (isLoading) return <LoadingComponent />;
	if (isError) return <ErrorComponent msg={getErrorMessage(error)} />;
	const competitions = data?.competitions ?? [];
	if (competitions.length === 0 && page === 1) {
		return (
			<div className="flex w-full flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-10 text-center">
				<Trophy className="size-8 text-muted-foreground" />
				<p className="text-sm text-muted-foreground">Nenhuma competição criada ainda.</p>
				{onCreate ? (
					<Button size="sm" onClick={onCreate}>
						NOVA COMPETIÇÃO
					</Button>
				) : null}
			</div>
		);
	}

	return (
		<div className="flex w-full flex-col gap-3">
			<GeneralPaginationComponent
				activePage={page}
				totalPages={data?.totalPages ?? 1}
				selectPage={setPage}
				queryLoading={isLoading}
				itemsMatchedText={data?.competitionsMatched === 1 ? "1 competição encontrada" : `${data?.competitionsMatched ?? 0} competições encontradas`}
				itemsShowingText={`mostrando ${competitions.length}`}
			/>
			{competitions.map((competition) => {
				const lifecycle = LIFECYCLE[competition.situacao];
				const isDraft = competition.situacao === "RASCUNHO";
				const isCancelled = competition.situacao === "CANCELADA";
				return (
					<Section.Root key={competition.id}>
						<Section.Header>
							<Section.Icon>
								<Trophy />
							</Section.Icon>
							<Section.Title>{competition.titulo}</Section.Title>
							<Badge className={cn("rounded-full text-[0.6rem] font-bold", lifecycle.className)}>{lifecycle.label}</Badge>
							<Section.Actions>
								{!isDraft ? (
									<Button size="xs" variant="outline" onClick={() => onOpen(competition.id)}>
										<Eye />
										RANKING
									</Button>
								) : null}
								{goalPermissions.editar && !isCancelled ? (
									<Button size="xs" variant="outline" onClick={() => onEdit(competition.id)}>
										<Pencil />
										EDITAR
									</Button>
								) : null}
								{goalPermissions.editar && isDraft ? (
									<Button size="xs" disabled={isMutating} onClick={() => publish.mutate({ competitionId: competition.id })}>
										<Rocket />
										PUBLICAR
									</Button>
								) : null}
								{goalPermissions.editar && !isDraft && !isCancelled && competition.situacao !== "ENCERRADA" ? (
									<Button
										size="xs"
										variant="ghost-destructive"
										disabled={isMutating}
										onClick={() => {
											if (!window.confirm(`Cancelar "${competition.titulo}"? As rodadas já apuradas e os prêmios delas ficam; nada novo é apurado nem enviado.`)) return;
											cancel.mutate({ competitionId: competition.id });
										}}
									>
										<Ban />
										CANCELAR
									</Button>
								) : null}
								{goalPermissions.excluir && isDraft ? (
									<Button
										size="xs"
										variant="ghost-destructive"
										disabled={isMutating}
										onClick={() => {
											if (!window.confirm(`Excluir o rascunho "${competition.titulo}"?`)) return;
											remove.mutate(competition.id);
										}}
									>
										<Trash2 />
										EXCLUIR
									</Button>
								) : null}
							</Section.Actions>
						</Section.Header>
						<Section.Body>
							<div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
								<span>{RECURRENCE_LABELS[competition.recorrencia]}</span>
								<span>
									{competition.periodo.lastDay
										? `${formatDayKey(competition.periodo.startDay)} a ${formatDayKey(competition.periodo.lastDay)}`
										: `Desde ${formatDayKey(competition.periodo.startDay)}, sem término`}
								</span>
								<span>{competition.criterios.map((criterion) => SELLER_COMPETITION_METRICS[criterion.metrica].label).join(" + ")}</span>
								<span>
									{competition.premiacoes.length === 0
										? "Sem prêmios"
										: competition.premiacoes.length === 1
											? "1 prêmio por rodada"
											: `${competition.premiacoes.length} prêmios por rodada`}
								</span>
								<span>{competition.exibicaoIdentidade === "ANONIMA" ? "Ranking anônimo" : "Ranking com nomes"}</span>
								<span>{competition.envioRanking.ativo ? "Envio no WhatsApp ligado" : "Sem envio no WhatsApp"}</span>
							</div>
						</Section.Body>
					</Section.Root>
				);
			})}
		</div>
	);
}
