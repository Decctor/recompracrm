"use client";

import { formatPoints, resolveMetricValues, roundTo, SELLER_COMPETITION_METRICS } from "@/lib/seller-competitions/metrics";
import { computeScore } from "@/lib/seller-competitions/scoring";
import { cn } from "@/lib/utils";
import type { TSellerCompetitionCriterion } from "@/schemas/seller-competitions";
import { Calculator } from "lucide-react";
import { type ReactNode, useState } from "react";
import { COMPETITION_TONES, METRIC_VISUALS } from "../competition-visuals";
import { InlineNumber } from "./InlineNumber";

type TSimulatedSeller = {
	valorVendido: number;
	quantidadeVendas: number;
	novosClientes: number;
	vendasIdentificadas: number;
	metaPercentual: number;
};

function SimulatorField({ label, suffix, children }: { label: string; suffix?: string; children: ReactNode }) {
	return (
		<div className="flex items-center gap-2">
			<span className="w-20 shrink-0 text-muted-foreground">{label}</span>
			{children}
			{suffix ? <span className="text-muted-foreground">{suffix}</span> : null}
		</div>
	);
}

const DEFAULT_SELLER: TSimulatedSeller = { valorVendido: 5000, quantidadeVendas: 40, novosClientes: 5, vendasIdentificadas: 30, metaPercentual: 80 };

/**
 * "Um vendedor que vendeu R$ 5.000 em 40 vendas faria quantos pontos?" — o gestor calibra os pesos
 * vendo o efeito, em vez de adivinhar se 20 pontos por cliente novo pesa mais que o faturamento.
 * Usa a mesma conta da apuração (`resolveMetricValues` + `computeScore`).
 */
export function ScoreSimulator({ criteria }: { criteria: TSellerCompetitionCriterion[] }) {
	const [seller, setSeller] = useState<TSimulatedSeller>(DEFAULT_SELLER);
	const metrics = new Set(criteria.map((criterion) => criterion.metrica));
	const needs = {
		valor: metrics.has("VALOR_VENDIDO") || metrics.has("TICKET_MEDIO") || metrics.has("ATINGIMENTO_META"),
		vendas: metrics.has("QUANTIDADE_VENDAS") || metrics.has("TICKET_MEDIO"),
		novos: metrics.has("NOVOS_CLIENTES"),
		identificadas: metrics.has("VENDAS_IDENTIFICADAS"),
		meta: metrics.has("ATINGIMENTO_META"),
	};

	const values = resolveMetricValues({
		criteria,
		aggregates: {
			valorVendido: seller.valorVendido,
			quantidadeVendas: seller.quantidadeVendas,
			quantidadeVendasAcimaMinimo: seller.quantidadeVendas,
			vendasIdentificadas: Math.min(seller.vendasIdentificadas, seller.quantidadeVendas || seller.vendasIdentificadas),
			novosClientes: seller.novosClientes,
			metaValor: seller.metaPercentual > 0 ? seller.valorVendido / (seller.metaPercentual / 100) : null,
		},
	});
	const total = computeScore({ criteria, values });
	const update = (changes: Partial<TSimulatedSeller>) => setSeller((current) => ({ ...current, ...changes }));

	return (
		<div className="flex w-full flex-col gap-3 rounded-xl border border-dashed border-primary/30 bg-primary/[0.03] p-3.5">
			<div className="flex items-center gap-2">
				<span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
					<Calculator className="size-4" aria-hidden />
				</span>
				<div className="flex flex-col">
					<span className="text-sm font-semibold">Simule um vendedor</span>
					<span className="text-xs text-muted-foreground">Mude os números e veja quantos pontos ele faria numa rodada.</span>
				</div>
			</div>
			<div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
				{needs.valor ? (
					<SimulatorField label="Vendeu">
						<InlineNumber label="Valor vendido" prefix="R$" placeholder="0" value={seller.valorVendido} onChange={(value) => update({ valorVendido: value })} />
					</SimulatorField>
				) : null}
				{needs.vendas ? (
					<SimulatorField label="Em" suffix="vendas">
						<InlineNumber label="Número de vendas" placeholder="0" value={seller.quantidadeVendas} onChange={(value) => update({ quantidadeVendas: Math.round(value) })} />
					</SimulatorField>
				) : null}
				{needs.novos ? (
					<SimulatorField label="Trouxe" suffix="clientes novos">
						<InlineNumber label="Novos clientes" placeholder="0" value={seller.novosClientes} onChange={(value) => update({ novosClientes: Math.round(value) })} />
					</SimulatorField>
				) : null}
				{needs.identificadas ? (
					<SimulatorField label="Identificou" suffix="vendas">
						<InlineNumber
							label="Vendas identificadas"
							placeholder="0"
							value={seller.vendasIdentificadas}
							onChange={(value) => update({ vendasIdentificadas: Math.round(value) })}
						/>
					</SimulatorField>
				) : null}
				{needs.meta ? (
					<SimulatorField label="Bateu" suffix="% da meta">
						<InlineNumber label="Percentual da meta" placeholder="0" value={seller.metaPercentual} onChange={(value) => update({ metaPercentual: value })} />
					</SimulatorField>
				) : null}
			</div>
			<div className="flex flex-col gap-1 border-t border-primary/15 pt-2.5">
				{criteria.map((criterion) => {
					const visual = METRIC_VISUALS[criterion.metrica];
					const Icon = visual.icon;
					const points = roundTo((values[criterion.metrica] ?? 0) * criterion.pontosPorUnidade, 2);
					return (
						<div key={criterion.metrica} className="flex items-center gap-2 text-xs">
							<Icon className={cn("size-3.5 shrink-0", COMPETITION_TONES[visual.tone].text)} aria-hidden />
							<span className="min-w-0 flex-1 truncate text-muted-foreground">{SELLER_COMPETITION_METRICS[criterion.metrica].label}</span>
							<span className="font-medium tabular-nums">{values[criterion.metrica] === null ? "não conta" : formatPoints(points)}</span>
						</div>
					);
				})}
				<div className="mt-1 flex items-center justify-between gap-2">
					<span className="text-sm font-semibold">Total na rodada</span>
					<span className="text-lg font-black tabular-nums text-primary">{formatPoints(total)}</span>
				</div>
			</div>
		</div>
	);
}
