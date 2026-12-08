"use client";

import { Button } from "@/components/ui/button";
import { describeCriterionRule, roundTo, SELLER_COMPETITION_METRIC_KEYS, SELLER_COMPETITION_METRICS } from "@/lib/seller-competitions/metrics";
import { cn } from "@/lib/utils";
import type { TSellerCompetitionMetricEnum } from "@/schemas/enums";
import type { TUseInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { Check, Plus, Trash2 } from "lucide-react";
import { COMPETITION_TONES, METRIC_VISUALS } from "../competition-visuals";
import { InlineNumber } from "./InlineNumber";
import { ScoreSimulator } from "./ScoreSimulator";

/** O que cada métrica mede, curto o bastante para um cartão do catálogo. A descrição longa fica no cartão aberto. */
const METRIC_SHORT_DESCRIPTIONS: Record<TSellerCompetitionMetricEnum, string> = {
	VALOR_VENDIDO: "Quanto o vendedor vendeu",
	QUANTIDADE_VENDAS: "Quantas vendas fez",
	TICKET_MEDIO: "O valor médio por venda",
	NOVOS_CLIENTES: "Clientes de primeira compra",
	VENDAS_IDENTIFICADAS: "Vendas com cliente cadastrado",
	ATINGIMENTO_META: "Percentual da meta individual",
};

type CriteriaFieldsProps = {
	criteria: TUseInternalSellerCompetitionState["state"]["criteria"];
	addCriterion: TUseInternalSellerCompetitionState["addCriterion"];
	updateCriterion: TUseInternalSellerCompetitionState["updateCriterion"];
	removeCriterion: TUseInternalSellerCompetitionState["removeCriterion"];
	editable?: boolean;
};

/**
 * Como se pontua. O catálogo de métricas fica à vista, cada uma um cartão que liga e desliga; a
 * ligada abre a regra escrita como frase, com o número editável dentro dela. Valor vendido se edita
 * como "R$ por ponto" — é como o gestor pensa ("1 ponto a cada R$ 10"); 0,1 ponto por real é a
 * mesma regra escrita de um jeito que ninguém lê.
 */
export function CriteriaFields({ criteria, addCriterion, updateCriterion, removeCriterion, editable = true }: CriteriaFieldsProps) {
	const activeIndex = (metric: TSellerCompetitionMetricEnum) => criteria.findIndex((criterion) => criterion.metrica === metric);

	return (
		<div className="flex w-full flex-col gap-4">
			<div className="flex flex-col gap-1.5">
				<span className="text-sm font-medium tracking-tight text-foreground/80">O que vale ponto</span>
				<div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
					{SELLER_COMPETITION_METRIC_KEYS.map((metric) => {
						const visual = METRIC_VISUALS[metric];
						const tone = COMPETITION_TONES[visual.tone];
						const Icon = visual.icon;
						const index = activeIndex(metric);
						const active = index >= 0;
						const isOnlyOne = active && criteria.length === 1;
						return (
							<button
								key={metric}
								type="button"
								aria-pressed={active}
								disabled={!editable || isOnlyOne}
								title={isOnlyOne ? "A competição precisa de ao menos um critério." : undefined}
								onClick={() => (active ? removeCriterion(index) : addCriterion(metric))}
								className={cn(
									"relative flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-[border-color,background-color] disabled:cursor-not-allowed",
									active ? cn(tone.selected, "shadow-xs") : "border-border bg-card hover:border-primary/30",
									!editable && "opacity-70",
								)}
							>
								<span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", tone.iconBox)}>
									<Icon className="size-[18px]" aria-hidden />
								</span>
								<span className="flex min-w-0 flex-1 flex-col">
									<span className="text-sm font-semibold leading-tight">{SELLER_COMPETITION_METRICS[metric].label}</span>
									<span className="truncate text-xs text-muted-foreground">{METRIC_SHORT_DESCRIPTIONS[metric]}</span>
								</span>
								<span
									className={cn(
										"flex size-5 shrink-0 items-center justify-center rounded-full border",
										active ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground",
									)}
								>
									{active ? <Check className="size-3" aria-hidden /> : <Plus className="size-3" aria-hidden />}
								</span>
							</button>
						);
					})}
				</div>
			</div>

			<div className="flex flex-col gap-2">
				{criteria.map((criterion, index) => {
					const definition = SELLER_COMPETITION_METRICS[criterion.metrica];
					const visual = METRIC_VISUALS[criterion.metrica];
					const tone = COMPETITION_TONES[visual.tone];
					const Icon = visual.icon;
					const editsReaisPerPoint = criterion.metrica === "VALOR_VENDIDO";
					return (
						<div key={criterion.metrica} className="flex w-full flex-col gap-3 rounded-xl border border-border bg-card p-3.5 shadow-2xs">
							<div className="flex w-full items-start gap-3">
								<span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", tone.iconBox)}>
									<Icon className="size-4" aria-hidden />
								</span>
								<div className="flex min-w-0 flex-1 flex-col">
									<span className="text-sm font-bold">{definition.label}</span>
									<span className="text-xs leading-snug text-muted-foreground">{definition.descricao}</span>
								</div>
								{editable && criteria.length > 1 ? (
									<Button variant="ghost-destructive" size="icon-sm" aria-label={`Remover ${definition.label}`} onClick={() => removeCriterion(index)}>
										<Trash2 />
									</Button>
								) : null}
							</div>
							<div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm">
								{editsReaisPerPoint ? (
									<>
										<span>1 ponto a cada</span>
										<InlineNumber
											label="Reais vendidos por ponto"
											prefix="R$"
											placeholder="10"
											editable={editable}
											value={criterion.pontosPorUnidade > 0 ? roundTo(1 / criterion.pontosPorUnidade, 2) : null}
											onChange={(value) => updateCriterion(index, { pontosPorUnidade: value > 0 ? 1 / value : 0 })}
										/>
										<span>vendidos</span>
									</>
								) : (
									<>
										<InlineNumber
											label={`Pontos por ${definition.unidadePontos}`}
											placeholder="5"
											editable={editable}
											value={criterion.pontosPorUnidade}
											onChange={(value) => updateCriterion(index, { pontosPorUnidade: value })}
										/>
										<span>
											{criterion.pontosPorUnidade === 1 ? "ponto" : "pontos"} por {definition.unidadePontos}
										</span>
									</>
								)}
							</div>
							{definition.parametros.valorMinimoVenda ? (
								<div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm text-muted-foreground">
									<span>Só contam vendas a partir de</span>
									<InlineNumber
										label="Valor mínimo da venda"
										prefix="R$"
										placeholder="Qualquer"
										editable={editable}
										value={criterion.parametros?.valorMinimoVenda ?? null}
										onChange={(value) => updateCriterion(index, { parametros: { ...criterion.parametros, valorMinimoVenda: value || null } })}
									/>
								</div>
							) : null}
							{definition.parametros.minimoVendas ? (
								<div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm text-muted-foreground">
									<span>Vale a partir de</span>
									<InlineNumber
										label="Mínimo de vendas no período"
										placeholder="10"
										editable={editable}
										value={criterion.parametros?.minimoVendas ?? null}
										onChange={(value) => updateCriterion(index, { parametros: { ...criterion.parametros, minimoVendas: value ? Math.round(value) : null } })}
									/>
									<span>vendas no período</span>
								</div>
							) : null}
							{criterion.pontosPorUnidade <= 0 ? (
								<span className="text-xs font-medium text-destructive">Informe quantos pontos o critério vale.</span>
							) : (
								<span className={cn("text-xs font-semibold", tone.text)}>{describeCriterionRule(criterion)}</span>
							)}
						</div>
					);
				})}
			</div>

			<ScoreSimulator criteria={criteria} />
		</div>
	);
}
