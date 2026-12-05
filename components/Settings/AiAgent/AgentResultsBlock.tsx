"use client";

import ErrorComponent from "@/components/Layouts/ErrorComponent";
import { InteractiveFilter } from "@/components/ui/interactive-filter";
import { formatInteractiveDateRangeSummary } from "@/components/ui/interactive-filter-formatting";
import { Metric } from "@/components/ui/metric";
import { getErrorMessage } from "@/lib/errors";
import { formatDecimalPlaces } from "@/lib/formatting";
import { type TChatsStatsPeriod, useChatsStatsOverview } from "@/lib/queries/chats-stats";
import { appRoutes } from "@/lib/navigation/routes";
import dayjs from "dayjs";
import { Calendar } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AgentIconTile, type TAgentTone } from "./design/agent-ui";
import { ChatSmileIcon, CheckCircleIcon, PersonRouteIcon, RetryIcon, type TAgentIcon } from "./design/icons";

type TResultTile = {
	key: string;
	icon: TAgentIcon;
	tone: TAgentTone;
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
			icon: ChatSmileIcon,
			tone: "blue",
			label: "Conversas com o agente",
			value: String(pegos),
			hint: "atendimentos que o agente pegou",
		},
		{
			key: "resolvidos",
			icon: CheckCircleIcon,
			tone: "green",
			label: "Resolvidas sem a equipe",
			value: String(atendimento?.encerradosPelaIA ?? 0),
			hint: `${formatDecimalPlaces((atendimento?.contencaoIA ?? 0) * 100)}% das que ele pegou`,
		},
		{
			key: "transferidos",
			icon: PersonRouteIcon,
			tone: "neutral",
			label: "Passadas para a equipe",
			value: String(atendimento?.handoffs ?? 0),
			hint: "quando precisou de uma pessoa",
		},
		{
			key: "retomadas",
			icon: RetryIcon,
			tone: "gold",
			label: "Clientes que voltaram",
			value: String(atendimento?.retomadas.respondidas ?? 0),
			hint: `de ${atendimento?.retomadas.enviadas ?? 0} retomadas enviadas`,
		},
	];

	return (
		<section className="flex w-full flex-col gap-4 rounded-xl border border-border bg-card px-3 py-4 shadow-xs" aria-labelledby="agent-results-title">
			<div className="flex w-full flex-wrap items-center justify-between gap-2">
				<h2 id="agent-results-title" className="text-xs font-bold tracking-tight uppercase">
					Desempenho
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
			<div className="-mt-2 flex justify-end">
				<Link href={appRoutes.conversations.stats()} className="text-xs font-medium text-primary underline-offset-2 hover:underline">
					Conversas › Estatísticas ↗
				</Link>
			</div>

			{isError ? (
				<ErrorComponent msg={getErrorMessage(error)} />
			) : (
				<div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
					{tiles.map((tile) => {
						return (
							<div key={tile.key} className="flex min-w-0 items-start gap-3 rounded-[10px] border border-border px-3 py-3">
								<AgentIconTile icon={tile.icon} tone={tile.tone} size="md" />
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
