"use client";

import type { TGetSellerCompetitionsOutputById } from "@/app/api/seller-competitions/route";
import { CompetitionConfirmDialog } from "@/components/SellerCompetitions/CompetitionConfirmDialog";
import { COMPETITION_TONES, formatDayKeyLong, LIFECYCLE_VISUALS, METRIC_VISUALS, RECURRENCE_VISUALS } from "@/components/SellerCompetitions/competition-visuals";
import { LifecycleChip } from "@/components/SellerCompetitions/LifecycleChip";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { getErrorMessage } from "@/lib/errors";
import { cancelSellerCompetition, deleteSellerCompetition, publishSellerCompetition } from "@/lib/mutations/seller-competitions";
import { appRoutes } from "@/lib/navigation/routes";
import type { TGoalPermissions } from "@/lib/permissions/goals";
import { SELLER_COMPETITION_METRICS } from "@/lib/seller-competitions/metrics";
import { cn } from "@/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban, EllipsisVertical, Eye, EyeOff, Gift, MessageCircle, MessageCircleOff, Rocket, Trash2, Trophy, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

type CompetitionDetailHeaderProps = {
	competition: TGetSellerCompetitionsOutputById;
	goalPermissions: TGoalPermissions;
	onSettled: () => Promise<void>;
};

function describeDates(periodo: TGetSellerCompetitionsOutputById["periodo"]) {
	return periodo.lastDay ? `${formatDayKeyLong(periodo.startDay)} a ${formatDayKeyLong(periodo.lastDay)}` : `Desde ${formatDayKeyLong(periodo.startDay)}, sem término`;
}

/**
 * Cabeçalho da página da competição: nome, situação e as regras em uma linha de fatos. As ações que
 * não têm volta (publicar, cancelar, excluir) pedem confirmação dizendo o que acontece depois.
 */
export function CompetitionDetailHeader({ competition, goalPermissions, onSettled }: CompetitionDetailHeaderProps) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const [confirming, setConfirming] = useState<"publicar" | "cancelar" | "excluir" | null>(null);
	const isDraft = competition.situacao === "RASCUNHO";
	const canCancel = goalPermissions.editar && !isDraft && competition.situacao !== "CANCELADA" && competition.situacao !== "ENCERRADA";
	const canDelete = goalPermissions.excluir && isDraft;
	const recurrence = RECURRENCE_VISUALS[competition.recorrencia];
	const RecurrenceIcon = recurrence.icon;

	const handlers = {
		onSuccess: (response: { message: string }) => {
			toast.success(response.message);
			setConfirming(null);
		},
		onError: (error: Error) => toast.error(getErrorMessage(error)),
		onSettled: () => onSettled(),
	};
	const publish = useMutation({ mutationKey: ["publish-seller-competition", competition.id], mutationFn: publishSellerCompetition, ...handlers });
	const cancel = useMutation({ mutationKey: ["cancel-seller-competition", competition.id], mutationFn: cancelSellerCompetition, ...handlers });
	const remove = useMutation({
		mutationKey: ["delete-seller-competition", competition.id],
		mutationFn: deleteSellerCompetition,
		onSuccess: async (response) => {
			toast.success(response.message);
			await queryClient.invalidateQueries({ queryKey: ["seller-competitions"] });
			router.push(appRoutes.management.competitions());
		},
		onError: (error: Error) => toast.error(getErrorMessage(error)),
	});

	return (
		<div className="flex w-full flex-col gap-4">
			<Button variant="ghost" size="fit" asChild className="flex w-fit items-center gap-1 rounded-full px-2 py-2 hover:bg-primary/10">
				<Link href={appRoutes.management.competitions()} className="flex items-center gap-1">
					<ArrowLeft className="h-5 w-5" />
					VOLTAR
				</Link>
			</Button>

			<div className="flex w-full flex-col gap-3 lg:flex-row lg:items-start">
				<div className="flex min-w-0 flex-1 flex-col gap-2.5">
					<div className="flex flex-wrap items-center gap-2">
						<span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand/20 text-foreground">
							<Trophy className="size-5 text-brand" aria-hidden />
						</span>
						<h1 className="text-xl font-extrabold leading-tight tracking-tight md:text-2xl">{competition.titulo}</h1>
						<LifecycleChip situacao={competition.situacao} />
					</div>
					{competition.descricao ? <p className="max-w-[70ch] text-sm text-muted-foreground">{competition.descricao}</p> : null}

					<div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
						<span className="flex items-center gap-1.5">
							<RecurrenceIcon className="size-3.5" aria-hidden />
							{recurrence.short} · {describeDates(competition.periodo)}
						</span>
						<span className="flex flex-wrap items-center gap-1.5">
							{competition.criterios.map((criterion) => {
								const visual = METRIC_VISUALS[criterion.metrica];
								const MetricIcon = visual.icon;
								return (
									<span key={criterion.metrica} className="flex items-center gap-1">
										<MetricIcon className={cn("size-3.5", COMPETITION_TONES[visual.tone].text)} aria-hidden />
										{SELLER_COMPETITION_METRICS[criterion.metrica].label}
									</span>
								);
							})}
						</span>
						<span className="flex items-center gap-1.5">
							<Gift className="size-3.5" aria-hidden />
							{competition.premiacoes.length === 0
								? "Sem prêmios"
								: competition.premiacoes.length === 1
									? "1 prêmio por rodada"
									: `${competition.premiacoes.length} prêmios por rodada`}
						</span>
						<span className="flex items-center gap-1.5">
							<Users className="size-3.5" aria-hidden />
							{competition.escopoParticipantes === "TODOS_ATIVOS"
								? "Todos os vendedores"
								: competition.participantesIds.length === 1
									? "1 vendedor"
									: `${competition.participantesIds.length} vendedores`}
						</span>
						<span className="flex items-center gap-1.5">
							{competition.exibicaoIdentidade === "ANONIMA" ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
							{competition.exibicaoIdentidade === "ANONIMA" ? "Ranking anônimo" : "Ranking com nomes"}
						</span>
						<span className="flex items-center gap-1.5">
							{competition.envioRanking.ativo ? <MessageCircle className="size-3.5 text-success" aria-hidden /> : <MessageCircleOff className="size-3.5" aria-hidden />}
							{competition.envioRanking.ativo ? "Ranking no WhatsApp" : "Sem envio no WhatsApp"}
						</span>
					</div>
				</div>

				{goalPermissions.editar || canDelete ? (
					<div className="flex shrink-0 items-center gap-2">
						{isDraft && goalPermissions.editar ? (
							<Button type="button" size="sm" onClick={() => setConfirming("publicar")}>
								<Rocket />
								PUBLICAR
							</Button>
						) : null}
						{canCancel || canDelete ? (
							<DropdownMenu>
								<DropdownMenuTrigger
									render={
										<Button type="button" variant="ghost" size="icon-sm" aria-label="Mais ações da competição">
											<EllipsisVertical />
										</Button>
									}
								/>
								<DropdownMenuContent align="end" className="w-auto">
									{canCancel ? (
										<DropdownMenuItem variant="destructive" onClick={() => setConfirming("cancelar")}>
											<Ban />
											Cancelar competição
										</DropdownMenuItem>
									) : null}
									{canDelete ? (
										<DropdownMenuItem variant="destructive" onClick={() => setConfirming("excluir")}>
											<Trash2 />
											Excluir rascunho
										</DropdownMenuItem>
									) : null}
								</DropdownMenuContent>
							</DropdownMenu>
						) : null}
					</div>
				) : null}
			</div>

			{isDraft ? (
				<div className="flex items-start gap-2 rounded-xl border border-dashed border-border bg-muted/30 px-3.5 py-2.5 text-sm">
					<span className="text-muted-foreground">{LIFECYCLE_VISUALS.RASCUNHO.hint}</span>
				</div>
			) : null}

			{confirming === "publicar" ? (
				<CompetitionConfirmDialog
					icon={Rocket}
					title="Publicar a competição?"
					description={`A partir de ${formatDayKeyLong(competition.periodo.startDay)} as vendas passam a pontuar e cada vendedor vê o ranking no app${competition.envioRanking.ativo ? " e recebe no WhatsApp" : ""}. Depois de publicada, ela não volta a rascunho: só pode ser cancelada.`}
					confirmText="PUBLICAR"
					isPending={publish.isPending}
					onConfirm={() => publish.mutate({ competitionId: competition.id })}
					closeModal={() => setConfirming(null)}
				/>
			) : null}
			{confirming === "cancelar" ? (
				<CompetitionConfirmDialog
					icon={Ban}
					tone="destructive"
					title="Cancelar a competição?"
					description="Uma rodada que já terminou é apurada antes, e tudo o que foi apurado fica no histórico com os prêmios. A rodada em andamento é descartada e nada novo é enviado aos vendedores. Não dá para desfazer."
					confirmText="CANCELAR COMPETIÇÃO"
					isPending={cancel.isPending}
					onConfirm={() => cancel.mutate({ competitionId: competition.id })}
					closeModal={() => setConfirming(null)}
				/>
			) : null}
			{confirming === "excluir" ? (
				<CompetitionConfirmDialog
					icon={Trash2}
					tone="destructive"
					title="Excluir o rascunho?"
					description={`"${competition.titulo}" nunca foi publicada: ninguém viu e nada foi apurado. O rascunho é apagado de vez.`}
					confirmText="EXCLUIR"
					isPending={remove.isPending}
					onConfirm={() => remove.mutate(competition.id)}
					closeModal={() => setConfirming(null)}
				/>
			) : null}
		</div>
	);
}
