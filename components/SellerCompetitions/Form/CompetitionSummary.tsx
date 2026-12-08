"use client";

import { Button } from "@/components/ui/button";
import { useSellersSimplified } from "@/lib/queries/sellers";
import { describeCriterionRule, SELLER_COMPETITION_METRICS } from "@/lib/seller-competitions/metrics";
import { describePrizeCondition } from "@/lib/seller-competitions/scoring";
import { cn } from "@/lib/utils";
import type { TSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import type { LucideIcon } from "lucide-react";
import { CalendarRange, Eye, Gift, Medal, PencilLine, Sparkles, Target, Users } from "lucide-react";
import type { ReactNode } from "react";
import { COMPETITION_TONES, METRIC_VISUALS, RECURRENCE_VISUALS, resolveMedalClasses } from "../competition-visuals";
import { describeRounds } from "./FormatFields";
import { CASH_PRIZE_DEFAULT_DESCRIPTION } from "@/lib/seller-competitions/form";
import { describeRankingDelivery } from "./VisibilityFields";

const MONEY_FORMATTER = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export type TCompetitionSummarySection = "formato" | "pontuacao" | "premios" | "participantes" | "visibilidade";

function SummaryBlock({ icon: Icon, title, onEdit, children }: { icon: LucideIcon; title: string; onEdit?: () => void; children: ReactNode }) {
	return (
		<div className="flex w-full flex-col gap-2 rounded-xl border border-border bg-card p-3.5 shadow-2xs">
			<div className="flex items-center gap-2">
				<Icon className="size-4 text-primary" aria-hidden />
				<span className="flex-1 text-sm font-bold">{title}</span>
				{onEdit ? (
					<Button type="button" variant="ghost" size="xs" onClick={onEdit}>
						<PencilLine />
						ALTERAR
					</Button>
				) : null}
			</div>
			<div className="flex flex-col gap-1.5 text-sm">{children}</div>
		</div>
	);
}

/** O cadastro inteiro em frases, uma caixa por seção — a revisão antes de publicar. */
export function CompetitionSummary({ state, onEdit }: { state: TSellerCompetitionState; onEdit?: (section: TCompetitionSummarySection) => void }) {
	const { data: sellers } = useSellersSimplified();
	const { competition, period } = state;
	const rounds = describeRounds({ recorrencia: competition.recorrencia, startDay: period.startDay, lastDay: period.lastDay ?? null });
	const recurrence = RECURRENCE_VISUALS[competition.recorrencia];
	const podium = state.prizes.flatMap((prize) => (prize.tipo === "POSICAO" ? [prize] : [])).sort((a, b) => a.posicao - b.posicao);
	const targets = state.prizes.flatMap((prize) => (prize.tipo === "PONTUACAO_MINIMA" ? [prize] : [])).sort((a, b) => a.pontos - b.pontos);
	const participantNames = (sellers ?? []).filter((seller) => state.participantIds.includes(seller.id)).map((seller) => seller.nome);

	return (
		<div className="grid w-full grid-cols-1 gap-3 md:grid-cols-2">
			<SummaryBlock icon={CalendarRange} title="Formato" onEdit={onEdit ? () => onEdit("formato") : undefined}>
				<span className="font-semibold">{recurrence.short}</span>
				{rounds ? <span className="text-muted-foreground">{rounds}</span> : null}
				{competition.descricao?.trim() ? <span className="text-xs text-muted-foreground italic">“{competition.descricao.trim()}”</span> : null}
			</SummaryBlock>

			<SummaryBlock icon={Sparkles} title="Pontuação" onEdit={onEdit ? () => onEdit("pontuacao") : undefined}>
				{state.criteria.map((criterion) => {
					const visual = METRIC_VISUALS[criterion.metrica];
					const MetricIcon = visual.icon;
					return (
						<span key={criterion.metrica} className="flex items-start gap-2">
							<MetricIcon className={cn("mt-0.5 size-4 shrink-0", COMPETITION_TONES[visual.tone].text)} aria-hidden />
							<span>
								<span className="font-semibold">{SELLER_COMPETITION_METRICS[criterion.metrica].label}:</span>{" "}
								<span className="text-muted-foreground">{describeCriterionRule(criterion)}</span>
							</span>
						</span>
					);
				})}
			</SummaryBlock>

			<SummaryBlock icon={Gift} title="Prêmios por rodada" onEdit={onEdit ? () => onEdit("premios") : undefined}>
				{state.prizes.length === 0 ? <span className="text-muted-foreground">Sem prêmios: a rodada vale pelo reconhecimento.</span> : null}
				{[...podium, ...targets].map((prize, index) => {
					const medal = prize.tipo === "POSICAO" ? resolveMedalClasses(prize.posicao) : null;
					const descricao = prize.descricao.trim() || (prize.valor !== null && prize.valor !== undefined ? CASH_PRIZE_DEFAULT_DESCRIPTION : "");
					return (
						<span key={`${prize.tipo}-${index}`} className="flex items-start gap-2">
							{prize.tipo === "POSICAO" ? (
								<Medal className={cn("mt-0.5 size-4 shrink-0", medal?.icon)} aria-hidden />
							) : (
								<Target className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
							)}
							<span>
								<span className="font-semibold">{describePrizeCondition(prize)}:</span> <span className="text-muted-foreground">{descricao}</span>
								{prize.valor ? <span className="font-semibold text-success"> · {MONEY_FORMATTER.format(prize.valor)}</span> : null}
							</span>
						</span>
					);
				})}
			</SummaryBlock>

			<SummaryBlock icon={Users} title="Participantes" onEdit={onEdit ? () => onEdit("participantes") : undefined}>
				{competition.escopoParticipantes === "TODOS_ATIVOS" ? (
					<span>
						<span className="font-semibold">Todos os vendedores ativos</span>
						{sellers ? <span className="text-muted-foreground"> · {sellers.length} hoje</span> : null}
					</span>
				) : (
					<>
						<span className="font-semibold">
							{state.participantIds.length} {state.participantIds.length === 1 ? "vendedor escolhido" : "vendedores escolhidos"}
						</span>
						{participantNames.length > 0 ? (
							<span className="text-muted-foreground">
								{participantNames.slice(0, 6).join(", ")}
								{participantNames.length > 6 ? ` e mais ${participantNames.length - 6}` : ""}
							</span>
						) : null}
					</>
				)}
			</SummaryBlock>

			<SummaryBlock icon={Eye} title="Visibilidade e envio" onEdit={onEdit ? () => onEdit("visibilidade") : undefined}>
				<span>
					<span className="font-semibold">{competition.exibicaoIdentidade === "ANONIMA" ? "Anônimo" : "Nomes visíveis"}</span>
					<span className="text-muted-foreground"> · {competition.exibicaoValores === "VALORES" ? "pontos e valores dos colegas" : "só os pontos dos colegas"}</span>
				</span>
				<span className="text-muted-foreground">{describeRankingDelivery(competition)}</span>
			</SummaryBlock>
		</div>
	);
}
