"use client";

import type { TGetSellerCompetitionsOutputDefaultCompetition } from "@/app/api/seller-competitions/route";
import type { TCompetitionBoardData } from "@/components/SellerCompetitions/CompetitionBoard";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { formatNameAsInitials } from "@/lib/formatting";
import { appRoutes } from "@/lib/navigation/routes";
import { SELLER_COMPETITION_METRICS, formatPoints } from "@/lib/seller-competitions/metrics";
import { cn } from "@/lib/utils";
import { ArrowRight, Eye, EyeOff, Gift, Medal, MessageCircle, Trophy } from "lucide-react";
import Link from "next/link";
import { COMPETITION_TONES, formatDayKeyLong, METRIC_VISUALS, RECURRENCE_VISUALS, resolveMedalClasses } from "./competition-visuals";
import { LifecycleChip } from "./LifecycleChip";

const DAY_MS = 86_400_000;

function describeDates(periodo: { startDay: string; lastDay: string | null }) {
	return periodo.lastDay ? `${formatDayKeyLong(periodo.startDay)} a ${formatDayKeyLong(periodo.lastDay)}` : `Desde ${formatDayKeyLong(periodo.startDay)}, sem término`;
}

/**
 * A competição vigente em destaque: rodada atual com o quanto já passou dela e o pódio ao vivo.
 * É o que o gestor quer ver ao abrir a página; o resto está um clique adiante.
 */
export function CurrentCompetitionHero({ board }: { board: TCompetitionBoardData }) {
	const { competicao, periodo, periodos, ranking } = board;
	const periodIndex = periodo ? periodos.findIndex((item) => item.id === periodo.id) : -1;
	const progress =
		periodo && periodo.emAndamento
			? Math.min(1, Math.max(0, (Date.now() - new Date(periodo.inicio).getTime()) / (new Date(periodo.fim).getTime() - new Date(periodo.inicio).getTime())))
			: null;
	const daysLeft = periodo && periodo.emAndamento ? Math.max(0, Math.ceil((new Date(periodo.fim).getTime() - Date.now()) / DAY_MS)) : null;
	const podium = ranking.filter((row) => row.pontuacao > 0).slice(0, 3);

	return (
		<Link
			href={appRoutes.management.competition(competicao.id)}
			className="group flex w-full flex-col gap-4 rounded-2xl border border-brand/40 bg-gradient-to-br from-brand/[0.12] via-card to-card p-4 shadow-sm transition-shadow hover:shadow-md lg:flex-row lg:items-stretch lg:p-5"
		>
			<div className="flex min-w-0 flex-1 flex-col gap-3">
				<div className="flex flex-wrap items-center gap-2">
					<span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand/25">
						<Trophy className="size-5 text-brand" aria-hidden />
					</span>
					<span className="text-xs font-semibold text-muted-foreground">Competição vigente</span>
					<LifecycleChip situacao={competicao.situacao} size="xs" />
				</div>
				<h2 className="text-xl font-extrabold leading-tight tracking-tight md:text-2xl">{competicao.titulo}</h2>
				{periodo ? (
					<div className="flex flex-col gap-1.5">
						<div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
							<span className="font-semibold">
								{periodos.length > 1 ? `Rodada ${periodIndex + 1} · ` : ""}
								{periodo.rotulo}
							</span>
							{daysLeft !== null ? (
								<span className="text-xs text-muted-foreground">
									{daysLeft === 0 ? "Termina hoje" : daysLeft === 1 ? "Falta 1 dia" : `Faltam ${daysLeft} dias`}
								</span>
							) : null}
						</div>
						{progress !== null ? (
							<div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
								<div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(progress * 100, 3)}%` }} />
							</div>
						) : null}
					</div>
				) : (
					<p className="text-sm text-muted-foreground">Começa em {formatDayKeyLong(competicao.periodo.startDay)}.</p>
				)}
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
					{competicao.criterios.map((criterion) => {
						const visual = METRIC_VISUALS[criterion.metrica];
						const MetricIcon = visual.icon;
						return (
							<span key={criterion.metrica} className="flex items-center gap-1">
								<MetricIcon className={cn("size-3.5", COMPETITION_TONES[visual.tone].text)} aria-hidden />
								{criterion.label}
							</span>
						);
					})}
				</div>
			</div>

			<div className="flex w-full flex-col gap-1.5 lg:w-80">
				{podium.length === 0 ? (
					<div className="flex h-full min-h-24 items-center justify-center rounded-xl border border-dashed border-border px-3 text-center text-xs text-muted-foreground">
						{periodo ? "Ninguém pontuou nesta rodada ainda." : "O pódio aparece quando a primeira rodada começar."}
					</div>
				) : (
					podium.map((row, index) => {
						const medal = resolveMedalClasses(row.posicao);
						return (
							<div key={row.vendedorId ?? `pos-${index}`} className="flex items-center gap-2.5 rounded-xl border border-border bg-background/70 px-2.5 py-2">
								<span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", medal.box)}>
									<Medal className={cn("size-3.5", medal.icon)} aria-hidden />
								</span>
								<Avatar className="size-7">
									<AvatarImage src={row.avatarUrl ?? undefined} alt={row.nome ?? ""} />
									<AvatarFallback className="text-[0.6rem]">{row.nome ? formatNameAsInitials(row.nome) : "?"}</AvatarFallback>
								</Avatar>
								<span className="min-w-0 flex-1 truncate text-sm font-semibold">{row.nome ?? "Vendedor"}</span>
								<span className="text-sm font-black tabular-nums">{formatPoints(row.pontuacao)}</span>
							</div>
						);
					})
				)}
				<span className="flex items-center justify-end gap-1 pt-1 text-xs font-semibold text-primary group-hover:underline">
					Ver ranking completo
					<ArrowRight className="size-3.5" aria-hidden />
				</span>
			</div>
		</Link>
	);
}

/** Um cartão por competição: o que é, quando, como pontua. O cartão inteiro abre a página dela. */
export function CompetitionCard({ competition }: { competition: TGetSellerCompetitionsOutputDefaultCompetition }) {
	const recurrence = RECURRENCE_VISUALS[competition.recorrencia];
	const RecurrenceIcon = recurrence.icon;
	const muted = competition.situacao === "CANCELADA" || competition.situacao === "ENCERRADA";
	return (
		<Link
			href={appRoutes.management.competition(competition.id)}
			className={cn(
				"group flex w-full flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-2xs transition-[border-color,box-shadow] hover:border-primary/40 hover:shadow-sm",
				muted && "bg-muted/20",
			)}
		>
			<div className="flex items-start justify-between gap-2">
				<h3 className={cn("min-w-0 text-base font-bold leading-snug tracking-tight", muted && "text-foreground/70")}>{competition.titulo}</h3>
				<LifecycleChip situacao={competition.situacao} size="xs" />
			</div>
			<span className="flex items-center gap-1.5 text-xs text-muted-foreground">
				<RecurrenceIcon className="size-3.5 shrink-0" aria-hidden />
				{recurrence.short} · {describeDates(competition.periodo)}
			</span>
			<div className="flex flex-wrap gap-1.5">
				{competition.criterios.map((criterion) => {
					const visual = METRIC_VISUALS[criterion.metrica];
					const MetricIcon = visual.icon;
					return (
						<span
							key={criterion.metrica}
							className={cn("flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.7rem] font-medium", COMPETITION_TONES[visual.tone].iconBox)}
						>
							<MetricIcon className="size-3" aria-hidden />
							{SELLER_COMPETITION_METRICS[criterion.metrica].label}
						</span>
					);
				})}
			</div>
			<div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-2.5 text-xs text-muted-foreground">
				<span className="flex items-center gap-1">
					<Gift className="size-3.5" aria-hidden />
					{competition.premiacoes.length === 0 ? "Sem prêmios" : competition.premiacoes.length === 1 ? "1 prêmio" : `${competition.premiacoes.length} prêmios`}
				</span>
				<span className="flex items-center gap-1">
					{competition.exibicaoIdentidade === "ANONIMA" ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
					{competition.exibicaoIdentidade === "ANONIMA" ? "Anônimo" : "Com nomes"}
				</span>
				{competition.envioRanking.ativo ? (
					<span className="flex items-center gap-1">
						<MessageCircle className="size-3.5 text-success" aria-hidden />
						WhatsApp
					</span>
				) : null}
				<ArrowRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
			</div>
		</Link>
	);
}
