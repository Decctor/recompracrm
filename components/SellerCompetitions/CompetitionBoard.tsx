"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Ranking } from "@/components/ui/ranking";
import { Section } from "@/components/ui/section";
import type { TGetSellerCompetitionStandingsOutputData } from "@/app/api/seller-competitions/standings/route";
import { formatNameAsInitials } from "@/lib/formatting";
import { formatMetricValue, formatPoints } from "@/lib/seller-competitions/metrics";
import { cn } from "@/lib/utils";
import { ChevronLeft, ChevronRight, EyeOff, Gift, ListChecks, Medal, Trophy } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export type TCompetitionBoardData = TGetSellerCompetitionStandingsOutputData;

const LIFECYCLE_LABELS: Record<TCompetitionBoardData["competicao"]["situacao"], { label: string; className: string }> = {
	RASCUNHO: { label: "RASCUNHO", className: "bg-muted text-muted-foreground" },
	AGENDADA: { label: "AGENDADA", className: "bg-info-surface text-info-surface-foreground" },
	EM_ANDAMENTO: { label: "EM ANDAMENTO", className: "bg-success-surface text-success-surface-foreground" },
	ENCERRADA: { label: "ENCERRADA", className: "bg-muted text-muted-foreground" },
	CANCELADA: { label: "CANCELADA", className: "bg-destructive-surface text-destructive-surface-foreground" },
};

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
	day: "2-digit",
	month: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	timeZone: "America/Sao_Paulo",
});
const MONEY_FORMATTER = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Navegação entre períodos: por callback (no app) ou por link (página pública, renderizada no servidor). */
export type TCompetitionBoardPeriodNavigation = { onSelectPeriod: (periodId: string) => void } | { periodHref: (periodId: string) => string };

function PeriodStep({ periodId, navigation, label, children }: { periodId: string | null; navigation: TCompetitionBoardPeriodNavigation; label: string; children: ReactNode }) {
	if (!periodId)
		return (
			<Button variant="ghost" size="icon" disabled aria-label={label}>
				{children}
			</Button>
		);
	if ("periodHref" in navigation)
		return (
			<Button variant="ghost" size="icon" aria-label={label} asChild>
				<Link href={navigation.periodHref(periodId)} scroll={false}>
					{children}
				</Link>
			</Button>
		);
	return (
		<Button variant="ghost" size="icon" aria-label={label} onClick={() => navigation.onSelectPeriod(periodId)}>
			{children}
		</Button>
	);
}

function PrizeBadge({ row, className }: { row: TCompetitionBoardData["ranking"][number]; className?: string }) {
	if (!row.premiacaoDescricao) return null;
	return (
		<Badge className={cn("max-w-full gap-1 rounded-full bg-brand/15 text-[0.6rem] font-bold text-foreground", className)}>
			<Gift className="size-3 shrink-0" />
			<span className="truncate">{row.premiacaoValor !== null ? `${row.premiacaoDescricao} · ${MONEY_FORMATTER.format(row.premiacaoValor)}` : row.premiacaoDescricao}</span>
		</Badge>
	);
}

function describePeriodStatus(periodo: NonNullable<TCompetitionBoardData["periodo"]>) {
	if (periodo.dataApuracao) return `Resultado apurado em ${DATE_TIME_FORMATTER.format(new Date(periodo.dataApuracao))}.`;
	if (periodo.emAndamento) return "Parcial ao vivo: os pontos mudam a cada venda.";
	if (periodo.apuracaoPrevista) {
		const dueAt = new Date(periodo.apuracaoPrevista);
		// Passou da hora e ainda não apurou: a rotina roda de hora em hora, ou o gestor apura agora.
		if (dueAt.getTime() <= Date.now()) return `Período encerrado. Aguardando apuração (prevista para ${DATE_TIME_FORMATTER.format(dueAt)}).`;
		return `Período encerrado. Apuração em ${DATE_TIME_FORMATTER.format(dueAt)}.`;
	}
	return "Período encerrado.";
}

/**
 * O placar de uma competição, igual para o gestor, para o vendedor no app e para a página do link
 * do WhatsApp. O que o vendedor não pode ver já chega nulo do servidor: aqui só se desenha o
 * placeholder, nunca se esconde um dado que veio.
 */
export function CompetitionBoard({ board, navigation, actions }: { board: TCompetitionBoardData; navigation: TCompetitionBoardPeriodNavigation; actions?: ReactNode }) {
	const { competicao, periodo, periodos, ranking } = board;
	const periodIndex = periodo ? periodos.findIndex((item) => item.id === periodo.id) : -1;
	const previousPeriodId = periodIndex > 0 ? periodos[periodIndex - 1].id : null;
	const nextPeriodId = periodIndex >= 0 && periodIndex < periodos.length - 1 ? periodos[periodIndex + 1].id : null;
	const lifecycle = LIFECYCLE_LABELS[competicao.situacao];
	const own = ranking.find((row) => row.ehVoce) ?? null;
	const hidesIdentity = board.visao === "VENDEDOR" && competicao.exibicaoIdentidade === "ANONIMA";
	const hidesValues = board.visao === "VENDEDOR" && competicao.exibicaoValores === "SO_PONTOS";

	return (
		<div className="flex w-full flex-col gap-3">
			<Section.Root>
				<Section.Header>
					<Section.Icon>
						<Trophy />
					</Section.Icon>
					<Section.Title>{competicao.titulo}</Section.Title>
					<Badge className={cn("rounded-full text-[0.6rem] font-bold", lifecycle.className)}>{lifecycle.label}</Badge>
					{actions ? <Section.Actions>{actions}</Section.Actions> : null}
				</Section.Header>
				<Section.Body>
					{competicao.descricao ? <p className="text-sm text-muted-foreground">{competicao.descricao}</p> : null}
					{periodo ? (
						<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-2 py-1.5">
							<div className="flex items-center gap-1">
								<PeriodStep periodId={previousPeriodId} navigation={navigation} label="Período anterior">
									<ChevronLeft />
								</PeriodStep>
								<div className="flex flex-col px-1">
									<span className="text-sm font-bold tabular-nums">{periodo.rotulo}</span>
									<span className="text-[0.7rem] text-muted-foreground">{describePeriodStatus(periodo)}</span>
								</div>
								<PeriodStep periodId={nextPeriodId} navigation={navigation} label="Próximo período">
									<ChevronRight />
								</PeriodStep>
							</div>
							{periodos.length > 1 ? (
								<span className="text-[0.7rem] text-muted-foreground tabular-nums">
									Período {periodIndex + 1} de {periodos.length}
								</span>
							) : null}
						</div>
					) : (
						<p className="text-sm text-muted-foreground">
							{competicao.situacao === "AGENDADA" ? `A competição começa em ${competicao.periodo.startDay.split("-").reverse().join("/")}.` : "Nenhum período ainda."}
						</p>
					)}

					{own ? (
						<div className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
							<Medal className="size-5 text-primary" />
							<div className="flex min-w-0 flex-col">
								<span className="text-sm font-bold">
									Você está em {own.posicao}º lugar, com {formatPoints(own.pontuacao)}.
								</span>
								<span className="text-xs text-muted-foreground">
									{own.pontosParaProxima !== null
										? `Faltam ${formatPoints(own.pontosParaProxima)} para subir uma posição.`
										: own.posicao === 1 && own.pontuacao > 0
											? "Você lidera o ranking."
											: "Cada venda conta: veja abaixo como pontuar."}
								</span>
							</div>
						</div>
					) : null}

					{board.vendasSemVendedor ? (
						<Callout.Root tone="warning">
							<Callout.Description>
								{board.vendasSemVendedor === 1
									? "1 venda do período está sem vendedor e não conta para ninguém. Atribua o vendedor na venda para que ela pontue."
									: `${board.vendasSemVendedor} vendas do período estão sem vendedor e não contam para ninguém. Atribua o vendedor nas vendas para que elas pontuem.`}
							</Callout.Description>
						</Callout.Root>
					) : null}
				</Section.Body>
			</Section.Root>

			<Ranking.Provider>
				<Ranking.Panel>
					<Ranking.Header>
						<Ranking.Title>Ranking</Ranking.Title>
						{hidesIdentity || hidesValues ? (
							<span className="flex items-center gap-1 text-[0.7rem] text-muted-foreground">
								<EyeOff className="size-3" />
								{hidesIdentity && hidesValues
									? "Os nomes e os valores dos colegas ficam ocultos nesta competição."
									: hidesIdentity
										? "Os nomes dos colegas ficam ocultos nesta competição."
										: "Os valores dos colegas ficam ocultos nesta competição."}
							</span>
						) : null}
					</Ranking.Header>
					<Ranking.List>
						{ranking.length === 0 ? (
							<Ranking.Empty>Nenhum vendedor participando neste período.</Ranking.Empty>
						) : (
							ranking.map((row, index) => (
								<Ranking.Item key={row.vendedorId ?? `oculto-${index}`} rank={row.posicao} className={cn(row.ehVoce && "ring-2 ring-inset ring-primary/50")}>
									<Ranking.ItemMedia>
										{row.nome ? (
											<Avatar className="h-8 w-8 min-h-8 min-w-8">
												<AvatarImage src={row.avatarUrl ?? undefined} alt={row.nome} />
												<AvatarFallback>{formatNameAsInitials(row.nome)}</AvatarFallback>
											</Avatar>
										) : (
											<div className="h-8 w-8 rounded-full bg-muted" />
										)}
									</Ranking.ItemMedia>
									<Ranking.ItemTitleRow>
										{row.nome ? (
											<Ranking.ItemTitle>{row.ehVoce ? `${row.nome} (você)` : row.nome}</Ranking.ItemTitle>
										) : (
											// Placeholder de tamanho fixo: o nome real não veio, e o tamanho da barra não entrega o tamanho do nome.
											<span className="h-3 w-28 rounded-full bg-muted" role="img" aria-label="Vendedor oculto" />
										)}
										{/* No celular o prêmio desce para a linha de baixo: na mesma linha ele espremia o nome até "An…". */}
										<PrizeBadge row={row} className="hidden sm:inline-flex" />
									</Ranking.ItemTitleRow>
									<Ranking.ItemMeta className="flex-col items-start gap-1 sm:flex-row sm:items-center">
										<PrizeBadge row={row} className="sm:hidden" />
										{row.metricas ? (
											<span className="flex min-w-0 flex-wrap gap-x-2 text-[0.65rem] font-medium tabular-nums">
												{competicao.criterios.map((criterion) => (
													<span key={criterion.metrica} className="truncate">
														{criterion.label}: {formatMetricValue(criterion.metrica, row.metricas?.[criterion.metrica])}
													</span>
												))}
											</span>
										) : (
											// Valores ocultos: o aviso fica uma vez no cabeçalho do ranking, aqui só o placeholder.
											<span className="h-2 w-20 rounded-full bg-muted" role="img" aria-label="Valores ocultos" />
										)}
									</Ranking.ItemMeta>
									<Ranking.ItemMetric icon={Trophy} value={formatPoints(row.pontuacao)} />
								</Ranking.Item>
							))
						)}
					</Ranking.List>
				</Ranking.Panel>
			</Ranking.Provider>

			<div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
				<Section.Root>
					<Section.Header>
						<Section.Icon>
							<ListChecks />
						</Section.Icon>
						<Section.Title>Como pontuar</Section.Title>
					</Section.Header>
					<Section.Body>
						<ul className="flex flex-col gap-2">
							{competicao.criterios.map((criterion) => (
								<li key={criterion.metrica} className="flex flex-col">
									<span className="text-sm font-semibold">{criterion.label}</span>
									<span className="text-xs text-muted-foreground">
										{criterion.regra}
										{criterion.parametros?.valorMinimoVenda ? ` · vendas a partir de ${MONEY_FORMATTER.format(criterion.parametros.valorMinimoVenda)}` : ""}
										{criterion.parametros?.minimoVendas ? ` · mínimo de ${criterion.parametros.minimoVendas} vendas` : ""}
									</span>
								</li>
							))}
						</ul>
					</Section.Body>
				</Section.Root>
				<Section.Root>
					<Section.Header>
						<Section.Icon>
							<Gift />
						</Section.Icon>
						<Section.Title>Prêmios</Section.Title>
					</Section.Header>
					<Section.Body>
						{competicao.premiacoes.length === 0 ? (
							<p className="text-sm text-muted-foreground">Esta competição vale pelo reconhecimento: não há prêmios definidos.</p>
						) : (
							<ul className="flex flex-col gap-2">
								{competicao.premiacoes.map((prize, index) => (
									<li key={`${prize.tipo}-${index}`} className="flex flex-col">
										<span className="text-sm font-semibold">{prize.condicao}</span>
										<span className="text-xs text-muted-foreground">
											{prize.descricao}
											{prize.valor && !hidesValues ? ` · ${MONEY_FORMATTER.format(prize.valor)}` : ""}
										</span>
									</li>
								))}
							</ul>
						)}
						<p className="text-[0.7rem] text-muted-foreground">Empates dividem a posição: cada empatado leva o prêmio dela. Sem pontos, sem prêmio.</p>
					</Section.Body>
				</Section.Root>
			</div>
		</div>
	);
}
