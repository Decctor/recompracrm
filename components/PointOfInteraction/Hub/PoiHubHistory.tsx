"use client";

import type { TGetPoiHubHistoryOutput } from "@/app/api/point-of-interaction/hub/history/route";
import { POI_HUB_EVENT_KINDS, POI_HUB_EVENT_KIND_ORDER, PoiHubEventKindTile } from "@/components/PointOfInteraction/Hub/event-kinds";
import { Button } from "@/components/ui/button";
import { InteractiveFilter, type InteractiveFilterOption } from "@/components/ui/interactive-filter";
import { formatInteractiveDateRangeSummary } from "@/components/ui/interactive-filter-formatting";
import { Section } from "@/components/ui/section";
import { getErrorMessage } from "@/lib/errors";
import { formatCashbackValue, formatToMoney } from "@/lib/formatting";
import { appRoutes } from "@/lib/navigation/routes";
import { type TPeriodPreset, toFullDayRange } from "@/lib/period-presets";
import { usePoiHubHistory } from "@/lib/queries/poi-hub";
import { cn } from "@/lib/utils";
import type { TCashbackProgramTerminologyEnum, TPoiHubEventKindEnum } from "@/schemas/enums";
import dayjs from "dayjs";
import { Calendar, ChevronDown, ChevronRight, History, ListFilter, Loader2, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

type TPoiHubHistoryDay = TGetPoiHubHistoryOutput["data"]["dias"][number];
type TPoiHubHistoryEvent = TPoiHubHistoryDay["eventos"][number];

/** O histórico cobre no máximo 31 dias (teto da rota); os atalhos ficam dentro dele. */
const POI_HISTORY_PERIOD_PRESETS: readonly TPeriodPreset[] = [
	{ id: "today", label: "HOJE", getValue: (ref) => ({ from: dayjs(ref).startOf("day").toDate(), to: dayjs(ref).endOf("day").toDate() }) },
	{
		id: "today-yesterday",
		label: "HOJE E ONTEM",
		getValue: (ref) => ({ from: dayjs(ref).subtract(1, "day").startOf("day").toDate(), to: dayjs(ref).endOf("day").toDate() }),
	},
	{
		id: "last-7-days",
		label: "ÚLTIMOS 7 DIAS",
		getValue: (ref) => ({ from: dayjs(ref).subtract(6, "day").startOf("day").toDate(), to: dayjs(ref).endOf("day").toDate() }),
	},
	{
		id: "last-30-days",
		label: "ÚLTIMOS 30 DIAS",
		getValue: (ref) => ({ from: dayjs(ref).subtract(29, "day").startOf("day").toDate(), to: dayjs(ref).endOf("day").toDate() }),
	},
];

const KIND_OPTIONS: InteractiveFilterOption<TPoiHubEventKindEnum>[] = POI_HUB_EVENT_KIND_ORDER.map((kind) => ({
	id: kind,
	value: kind,
	label: POI_HUB_EVENT_KINDS[kind].label,
	startContent: <PoiHubEventKindTile kind={kind} size="sm" />,
}));

function formatDayLabel(dia: string) {
	const day = dayjs(dia);
	if (day.isSame(dayjs(), "day")) return "Hoje";
	if (day.isSame(dayjs().subtract(1, "day"), "day")) return "Ontem";
	return day.format("DD/MM/YYYY");
}

function describeEvent(event: TPoiHubHistoryEvent, terminology: TCashbackProgramTerminologyEnum) {
	const clientName = event.cliente?.nome ?? "Cliente não identificado";
	switch (event.tipo) {
		case "PONTUACAO":
			return event.agrupados.length > 0
				? { title: `${event.agrupados.length} vendas de ${clientName} · ${formatToMoney(event.valorFinal ?? 0)}`, detail: `entre ${dayjs(event.agrupados[event.agrupados.length - 1].data).format("HH:mm")} e ${dayjs(event.data).format("HH:mm")}` }
				: { title: `Venda de ${formatToMoney(event.valorFinal ?? 0)}`, detail: clientName };
		case "DESCONTO":
			return {
				title: `Venda de ${formatToMoney(event.valorBruto ?? 0)} · pagou ${formatToMoney(event.valorFinal ?? 0)}`,
				detail: event.cashbackGerado > 0 ? `${clientName} · gerou + ${formatCashbackValue(event.cashbackGerado, terminology)}` : clientName,
			};
		case "CUPOM":
			return {
				title: `Venda de ${formatToMoney(event.valorBruto ?? 0)} · cupom ${event.cupomCodigo ?? ""}`.trim(),
				detail: event.cashbackGerado > 0 ? `${clientName} · gerou + ${formatCashbackValue(event.cashbackGerado, terminology)}` : clientName,
			};
		case "RECOMPENSA":
			return {
				title: `Resgate · ${event.recompensas.map((prize) => (prize.quantidade > 1 ? `${prize.titulo} ×${prize.quantidade}` : prize.titulo)).join(", ")}`,
				detail: clientName,
			};
		case "RECOMPENSA_AVULSA":
			return { title: `Recompensa avulsa · ${event.recompensaAvulsaDescricao ?? ""}`, detail: clientName };
		case "REJEITADA":
			return {
				title: event.valorBruto != null ? `Solicitação de ${formatToMoney(event.valorBruto)} rejeitada` : "Solicitação rejeitada",
				detail: event.motivoRejeicao ? `${clientName} · ${event.motivoRejeicao}` : clientName,
			};
		case "CADASTRO":
			return { title: `${clientName} entrou no clube`, detail: "Cadastro pelo ponto de interação" };
	}
}

/** O efeito no saldo, na cor do tipo: cashback gerado em verde, saldo usado na cor da operação. */
function EventEffect({ event, terminology }: { event: TPoiHubHistoryEvent; terminology: TCashbackProgramTerminologyEnum }) {
	if (event.saldoUsado > 0) {
		return (
			<>
				<span className={cn("text-xs font-bold", event.tipo === "DESCONTO" ? "text-primary" : "text-violet-700 dark:text-violet-300")}>
					− {formatCashbackValue(event.saldoUsado, terminology)}
				</span>
				<span className="text-[0.65rem] text-muted-foreground">saldo usado</span>
			</>
		);
	}
	if (event.cupomDesconto > 0) {
		return (
			<>
				<span className="text-xs font-bold text-warning-surface-foreground">− {formatToMoney(event.cupomDesconto)}</span>
				<span className="text-[0.65rem] text-muted-foreground">desconto do cupom</span>
			</>
		);
	}
	if (event.cashbackGerado > 0) {
		return (
			<>
				<span className="text-xs font-bold text-green-700 dark:text-green-400">+ {formatCashbackValue(event.cashbackGerado, terminology)}</span>
				<span className="text-[0.65rem] text-muted-foreground">cashback gerado</span>
			</>
		);
	}
	return <span className="text-xs text-muted-foreground">—</span>;
}

function EventStatus({ event, expanded, onToggle }: { event: TPoiHubHistoryEvent; expanded: boolean; onToggle: () => void }) {
	if (event.agrupados.length > 0) {
		return (
			<Button type="button" variant="outline" size="xs" onClick={onToggle} aria-expanded={expanded}>
				{event.agrupados.length} REGISTROS
				<ChevronDown className={cn("h-3 w-3 transition-transform", expanded && "rotate-180")} />
			</Button>
		);
	}
	if (event.tipo === "REJEITADA")
		return <span className="rounded-lg bg-destructive-surface px-2 py-0.5 text-[0.65rem] font-semibold uppercase text-destructive-surface-foreground">Rejeitada</span>;
	if (event.tipo === "CADASTRO")
		return <span className="rounded-lg bg-info-surface px-2 py-0.5 text-[0.65rem] font-semibold uppercase text-info-surface-foreground">Cadastro</span>;
	return <span className="rounded-lg bg-success-surface px-2 py-0.5 text-[0.65rem] font-semibold uppercase text-success-surface-foreground">Aprovada</span>;
}

function EventRow({ event, terminology }: { event: TPoiHubHistoryEvent; terminology: TCashbackProgramTerminologyEnum }) {
	const [expanded, setExpanded] = useState(false);
	const { title, detail } = describeEvent(event, terminology);
	const operatorLabel = event.operador?.nome ?? (event.agrupados.length > 0 ? [...new Set(event.agrupados.map((child) => child.operador?.nome).filter(Boolean))].join(", ") : "—");
	// Sem venda, o detalhe é a ficha do cliente; a recompensa avulsa só mexe no saldo, então abre no extrato (aba CASHBACK).
	const clientHref =
		event.cliente && !event.cliente.id.startsWith("solicitacao:")
			? `${appRoutes.customers.details(event.cliente.id)}${event.tipo === "RECOMPENSA_AVULSA" ? "?tab=cashback" : ""}`
			: null;
	const detailHref = event.vendaId ? appRoutes.sales.details(event.vendaId) : clientHref;

	return (
		<li className="flex flex-col border-b border-border last:border-b-0">
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 pr-2 pl-3 transition-colors hover:bg-muted/40 sm:flex-nowrap">
				<span className="w-9 shrink-0 text-[0.7rem] text-muted-foreground">{dayjs(event.data).format("HH:mm")}</span>
				<PoiHubEventKindTile kind={event.tipo} />
				<div className="flex min-w-0 flex-[1_1_220px] flex-col">
					<span className="text-xs font-bold">{title}</span>
					<span className="text-[0.7rem] text-muted-foreground">{detail}</span>
				</div>
				<span className="hidden w-36 shrink-0 truncate text-[0.7rem] text-muted-foreground md:block">{operatorLabel}</span>
				<span className="flex w-28 shrink-0 flex-col items-end">
					<EventEffect event={event} terminology={terminology} />
				</span>
				<span className="flex w-28 shrink-0 justify-end">
					<EventStatus event={event} expanded={expanded} onToggle={() => setExpanded((prev) => !prev)} />
				</span>
				{detailHref ? (
					<Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Abrir detalhes" asChild>
						<Link href={detailHref}>
							<ChevronRight className="h-4 w-4" />
						</Link>
					</Button>
				) : (
					<span className="w-8 shrink-0" />
				)}
			</div>
			{expanded && event.agrupados.length > 0 ? (
				<ul className="mb-2 ml-[5.25rem] mr-3 flex flex-col border-l border-border pl-3">
					{event.agrupados.map((child) => (
						<li key={child.id} className="flex items-center gap-3 py-1 text-[0.7rem]">
							<span className="w-9 text-muted-foreground">{dayjs(child.data).format("HH:mm")}</span>
							<span className="min-w-0 flex-1 truncate">Venda de {formatToMoney(child.valorFinal ?? 0)}</span>
							<span className="hidden w-36 truncate text-muted-foreground md:block">{child.operador?.nome ?? "—"}</span>
							<span className="w-20 text-right font-semibold text-green-700 dark:text-green-400">+ {formatCashbackValue(child.cashbackGerado, terminology)}</span>
							{child.vendaId ? (
								<Link href={appRoutes.sales.details(child.vendaId)} className="text-primary hover:underline">
									Ver
								</Link>
							) : null}
						</li>
					))}
				</ul>
			) : null}
		</li>
	);
}

function describeDaySummary(day: TPoiHubHistoryDay, terminology: TCashbackProgramTerminologyEnum) {
	const parts = [`${day.resumo.vendas} ${day.resumo.vendas === 1 ? "venda" : "vendas"}`, formatToMoney(day.resumo.valorVendido)];
	if (day.resumo.cashbackGerado > 0) parts.push(`+ ${formatCashbackValue(day.resumo.cashbackGerado, terminology)} em cashback`);
	if (day.resumo.resgates > 0) parts.push(`${day.resumo.resgates} ${day.resumo.resgates === 1 ? "resgate" : "resgates"}`);
	return parts.join(" · ");
}

type PoiHubHistoryProps = {
	terminology: TCashbackProgramTerminologyEnum;
	operators: { id: string; nome: string }[];
};

/**
 * Tudo o que passou pelo ponto de interação, compactado (ver `lib/point-of-interaction/hub-history.ts`).
 * Os filtros são os do resto do painel (`InteractiveFilter`); o tipo mostra a cor e o ícone de cada operação.
 */
export function PoiHubHistory({ terminology, operators }: PoiHubHistoryProps) {
	const [initialPeriod] = useState(() => POI_HISTORY_PERIOD_PRESETS[1].getValue(new Date()));
	const { data, isLoading, isError, error, params, updateParams } = usePoiHubHistory({
		initialParams: { periodAfter: initialPeriod.from, periodBefore: initialPeriod.to, kinds: [], operatorIds: [] },
	});
	const operatorOptions: InteractiveFilterOption<string>[] = operators.map((operator) => ({ id: operator.id, value: operator.id, label: operator.nome }));
	const selectedOperators = operators.filter((operator) => params.operatorIds.includes(operator.id));

	return (
		<Section.Root>
			<Section.Header>
				<Section.Icon>
					<History />
				</Section.Icon>
				<Section.Title>Histórico</Section.Title>
				<Section.Actions>
					<Button variant="ghost" size="sm" asChild>
						<Link href={appRoutes.sales.results()}>
							TODAS AS VENDAS
							<ChevronRight className="h-3.5 w-3.5" />
						</Link>
					</Button>
				</Section.Actions>
				<div className="-ml-3 flex basis-full flex-wrap items-center gap-2">
					<InteractiveFilter.Root>
						<InteractiveFilter.Trigger>
							<InteractiveFilter.Icon>
								<Calendar className="h-4 w-4" />
								<InteractiveFilter.Label>PERÍODO</InteractiveFilter.Label>
							</InteractiveFilter.Icon>
							<InteractiveFilter.Value>{formatInteractiveDateRangeSummary(params.periodAfter, params.periodBefore)}</InteractiveFilter.Value>
						</InteractiveFilter.Trigger>
						<InteractiveFilter.Content className="w-auto p-0">
							<InteractiveFilter.DateRangeContent
								value={{ from: params.periodAfter, to: params.periodBefore }}
								presets={POI_HISTORY_PERIOD_PRESETS}
								onChange={(period) => {
									const range = toFullDayRange(period);
									if (range.from && range.to) updateParams({ periodAfter: range.from, periodBefore: range.to });
								}}
							/>
						</InteractiveFilter.Content>
					</InteractiveFilter.Root>

					<InteractiveFilter.Root>
						<InteractiveFilter.Trigger>
							<InteractiveFilter.Icon>
								<ListFilter className="h-4 w-4" />
								<InteractiveFilter.Label>TIPO</InteractiveFilter.Label>
							</InteractiveFilter.Icon>
							<InteractiveFilter.Value>
								{params.kinds.length === 0
									? "TODOS"
									: params.kinds.map((kind) => (
											<span key={kind} className="flex items-center gap-1 text-foreground">
												<PoiHubEventKindTile kind={kind} size="xs" />
												{POI_HUB_EVENT_KINDS[kind].shortLabel}
											</span>
										))}
							</InteractiveFilter.Value>
							{params.kinds.length > 0 ? <InteractiveFilter.Clear onClear={() => updateParams({ kinds: [] })} /> : null}
						</InteractiveFilter.Trigger>
						<InteractiveFilter.Content>
							<InteractiveFilter.MultiContent
								options={KIND_OPTIONS}
								value={params.kinds}
								onChange={(kinds) => updateParams({ kinds })}
								onClear={() => updateParams({ kinds: [] })}
								isCleared={params.kinds.length === 0}
								clearLabel="TODOS"
								searchPlaceholder="Buscar tipo..."
							/>
						</InteractiveFilter.Content>
					</InteractiveFilter.Root>

					{operatorOptions.length > 0 ? (
						<InteractiveFilter.Root>
							<InteractiveFilter.Trigger>
								<InteractiveFilter.Icon>
									<Users className="h-4 w-4" />
									<InteractiveFilter.Label>OPERADOR</InteractiveFilter.Label>
								</InteractiveFilter.Icon>
								<InteractiveFilter.Value>
									{selectedOperators.length === 0
										? "TODOS"
										: selectedOperators.length <= 2
											? selectedOperators.map((operator) => operator.nome).join(", ")
											: `${selectedOperators.length} OPERADORES`}
								</InteractiveFilter.Value>
								{params.operatorIds.length > 0 ? <InteractiveFilter.Clear onClear={() => updateParams({ operatorIds: [] })} /> : null}
							</InteractiveFilter.Trigger>
							<InteractiveFilter.Content>
								<InteractiveFilter.MultiContent
									options={operatorOptions}
									value={params.operatorIds}
									onChange={(operatorIds) => updateParams({ operatorIds })}
									onClear={() => updateParams({ operatorIds: [] })}
									isCleared={params.operatorIds.length === 0}
									clearLabel="TODOS"
									searchPlaceholder="Buscar operador..."
								/>
							</InteractiveFilter.Content>
						</InteractiveFilter.Root>
					) : null}
				</div>
			</Section.Header>
			<Section.Bleed>
				{isLoading ? (
					<div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground">
						<Loader2 className="h-4 w-4 animate-spin" /> Carregando histórico...
					</div>
				) : isError ? (
					<p className="px-3 py-4 text-sm text-destructive">{getErrorMessage(error)}</p>
				) : !data || data.dias.length === 0 ? (
					<p className="px-3 py-4 text-sm text-muted-foreground">Nada no período{params.kinds.length > 0 || params.operatorIds.length > 0 ? " com esses filtros" : ""}.</p>
				) : (
					<>
						{data.dias.map((day) => (
							<div key={day.dia} className="flex flex-col">
								<div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/40 px-3 py-1.5">
									<span className="text-[0.65rem] font-semibold uppercase">{formatDayLabel(day.dia)}</span>
									<span className="text-[0.65rem] text-muted-foreground">{describeDaySummary(day, terminology)}</span>
								</div>
								<ul className="flex flex-col">
									{day.eventos.map((event) => (
										<EventRow key={event.id} event={event} terminology={terminology} />
									))}
								</ul>
							</div>
						))}
						{data.truncado ? (
							<p className="px-3 py-2 text-[0.7rem] text-muted-foreground">O período tem vendas demais para mostrar todas aqui. Reduza o período para ver o restante.</p>
						) : null}
					</>
				)}
			</Section.Bleed>
		</Section.Root>
	);
}
