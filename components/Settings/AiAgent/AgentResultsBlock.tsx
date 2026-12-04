"use client";

import ErrorComponent from "@/components/Layouts/ErrorComponent";
import { InteractiveFilter } from "@/components/ui/interactive-filter";
import { formatInteractiveDateRangeSummary } from "@/components/ui/interactive-filter-formatting";
import { Metric } from "@/components/ui/metric";
import { getErrorMessage } from "@/lib/errors";
import { formatDecimalPlaces } from "@/lib/formatting";
import { type TChatsStatsPeriod, useChatsStatsOverview } from "@/lib/queries/chats-stats";
import { cn } from "@/lib/utils";
import dayjs from "dayjs";
import { Bot, Calendar, CheckCheck, type LucideIcon, RotateCcw, UserRoundCheck } from "lucide-react";
import { useMemo, useState } from "react";

const ICON_TONE_CLASSES = {
	primary: "bg-primary/10 text-primary",
	success: "bg-success-surface text-success-surface-foreground",
	warning: "bg-warning-surface text-warning-surface-foreground",
	info: "bg-info-surface text-info-surface-foreground",
} as const;

type TResultTile = {
	key: string;
	icon: LucideIcon;
	tone: keyof typeof ICON_TONE_CLASSES;
	label: string;
	value: string;
	hint: string;
};

/**
 * O que o agente entregou no período, em atendimentos — nunca em consumo. Lê as mesmas
 * estatísticas da tela de Conversas (`/api/chats/stats/overview`), então os números batem com
 * os de lá. Gasto, tokens e quantidade de consultas ficam fora de propósito: são da plataforma.
 */
export default function AgentResultsBlock() {
	const [period, setPeriod] = useState(() => ({ startDate: dayjs().startOf("month").toDate(), endDate: dayjs().endOf("day").toDate() }));
	const statsPeriod: TChatsStatsPeriod = useMemo(() => ({ startDate: period.startDate, endDate: period.endDate }), [period]);
	const { data: overview, isPending, isError, error } = useChatsStatsOverview({ period: statsPeriod });

	const atendimento = overview?.atendimento;
	const pegos = atendimento?.porTipoResponsavel.find((item) => item.tipo === "AGENTE")?.quantidade ?? 0;
	const tiles: TResultTile[] = [
		{
			key: "atendidos",
			icon: Bot,
			tone: "primary",
			label: "Conversas com o agente",
			value: String(pegos),
			hint: "atendimentos que o agente pegou",
		},
		{
			key: "resolvidos",
			icon: CheckCheck,
			tone: "success",
			label: "Resolvidas sem a equipe",
			value: String(atendimento?.encerradosPelaIA ?? 0),
			hint: `${formatDecimalPlaces((atendimento?.contencaoIA ?? 0) * 100)}% das que ele pegou`,
		},
		{
			key: "transferidos",
			icon: UserRoundCheck,
			tone: "warning",
			label: "Passadas para a equipe",
			value: String(atendimento?.handoffs ?? 0),
			hint: "quando precisou de uma pessoa",
		},
		{
			key: "retomadas",
			icon: RotateCcw,
			tone: "info",
			label: "Clientes que voltaram",
			value: String(atendimento?.retomadas.respondidas ?? 0),
			hint: `de ${atendimento?.retomadas.enviadas ?? 0} retomadas enviadas`,
		},
	];

	return (
		<section className="flex w-full flex-col gap-3" aria-labelledby="agent-results-title">
			<div className="flex w-full flex-wrap items-center justify-between gap-2">
				<h2 id="agent-results-title" className="text-sm font-bold uppercase tracking-tight">
					RESULTADOS
				</h2>
				<InteractiveFilter.Root className="w-fit">
					<InteractiveFilter.Trigger>
						<InteractiveFilter.Icon>
							<Calendar className="h-4 w-4" />
							<InteractiveFilter.Label>PERÍODO</InteractiveFilter.Label>
						</InteractiveFilter.Icon>
						<InteractiveFilter.Value>
							{formatInteractiveDateRangeSummary(period.startDate.toISOString(), period.endDate.toISOString())}
						</InteractiveFilter.Value>
					</InteractiveFilter.Trigger>
					<InteractiveFilter.Content className="w-auto p-0">
						<InteractiveFilter.DateRangeContent
							value={{ from: period.startDate, to: period.endDate }}
							onChange={(range) => {
								if (range.from && range.to) setPeriod({ startDate: range.from, endDate: dayjs(range.to).endOf("day").toDate() });
								else if (range.from) setPeriod({ startDate: range.from, endDate: dayjs(range.from).endOf("day").toDate() });
							}}
						/>
					</InteractiveFilter.Content>
				</InteractiveFilter.Root>
			</div>

			{isError ? (
				<ErrorComponent msg={getErrorMessage(error)} />
			) : (
				<div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
					{tiles.map((tile) => {
						const Icon = tile.icon;
						return (
							<div key={tile.key} className="flex min-w-0 items-start gap-3 rounded-lg border border-border bg-card px-4 py-3">
								<span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", ICON_TONE_CLASSES[tile.tone])}>
									<Icon className="size-[18px]" />
								</span>
								<Metric.Root className="min-w-0">
									<Metric.Label>{tile.label}</Metric.Label>
									{isPending ? <span className="mt-1 h-6 w-12 animate-pulse rounded bg-muted" /> : <Metric.Value>{tile.value}</Metric.Value>}
									<Metric.Hint>{tile.hint}</Metric.Hint>
								</Metric.Root>
							</div>
						);
					})}
				</div>
			)}
		</section>
	);
}
