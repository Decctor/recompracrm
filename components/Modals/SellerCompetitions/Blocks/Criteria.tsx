import NumberInput from "@/components/Inputs/NumberInput";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { Button } from "@/components/ui/button";
import { describeCriterionRule, roundTo, SELLER_COMPETITION_METRIC_KEYS, SELLER_COMPETITION_METRICS } from "@/lib/seller-competitions/metrics";
import type { TUseInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { ListChecks, Plus, Trash2 } from "lucide-react";

type SellerCompetitionCriteriaBlockProps = {
	criteria: TUseInternalSellerCompetitionState["state"]["criteria"];
	addCriterion: TUseInternalSellerCompetitionState["addCriterion"];
	updateCriterion: TUseInternalSellerCompetitionState["updateCriterion"];
	removeCriterion: TUseInternalSellerCompetitionState["removeCriterion"];
};

/**
 * Como se pontua: cada critério é uma métrica com pontos por unidade, e a pontuação é a soma. Valor
 * vendido se edita como "R$ por ponto" — é como o gestor pensa ("1 ponto a cada R$ 10"), e 0,1
 * ponto por real é a mesma regra escrita de um jeito que ninguém lê.
 */
export default function SellerCompetitionCriteriaBlock({ criteria, addCriterion, updateCriterion, removeCriterion }: SellerCompetitionCriteriaBlockProps) {
	const availableMetrics = SELLER_COMPETITION_METRIC_KEYS.filter((metric) => !criteria.some((criterion) => criterion.metrica === metric));
	return (
		<ResponsiveMenuSection title="COMO PONTUAR" icon={<ListChecks className="h-4 min-h-4 w-4 min-w-4" />}>
			<p className="text-xs text-muted-foreground">
				A pontuação de cada vendedor é a soma dos critérios. Contam as vendas confirmadas com o vendedor atribuído.
			</p>
			{criteria.map((criterion, index) => {
				const definition = SELLER_COMPETITION_METRICS[criterion.metrica];
				const editsReaisPerPoint = criterion.metrica === "VALOR_VENDIDO";
				return (
					<div key={criterion.metrica} className="flex w-full flex-col gap-2 rounded-lg border border-border p-3">
						<div className="flex w-full items-start justify-between gap-2">
							<div className="flex min-w-0 flex-col">
								<span className="text-sm font-bold">{definition.label}</span>
								<span className="text-xs text-muted-foreground">{definition.descricao}</span>
							</div>
							<Button
								variant="ghost-destructive"
								size="icon-sm"
								aria-label={`Remover ${definition.label}`}
								disabled={criteria.length === 1}
								onClick={() => removeCriterion(index)}
							>
								<Trash2 />
							</Button>
						</div>
						<div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
							{editsReaisPerPoint ? (
								<NumberInput
									label="R$ VENDIDOS POR PONTO"
									placeholder="Ex.: 10"
									value={criterion.pontosPorUnidade > 0 ? roundTo(1 / criterion.pontosPorUnidade, 2) : null}
									handleChange={(value) => updateCriterion(index, { pontosPorUnidade: value > 0 ? 1 / value : 0 })}
								/>
							) : (
								<NumberInput
									label={`PONTOS POR ${definition.unidadePontos.toUpperCase()}`}
									placeholder="Ex.: 5"
									value={criterion.pontosPorUnidade}
									handleChange={(value) => updateCriterion(index, { pontosPorUnidade: value })}
								/>
							)}
							{definition.parametros.valorMinimoVenda ? (
								<NumberInput
									label="VENDA MÍNIMA (R$)"
									placeholder="Sem mínimo"
									value={criterion.parametros?.valorMinimoVenda ?? null}
									handleChange={(value) => updateCriterion(index, { parametros: { ...criterion.parametros, valorMinimoVenda: value || null } })}
								/>
							) : null}
							{definition.parametros.minimoVendas ? (
								<NumberInput
									label="MÍNIMO DE VENDAS NO PERÍODO"
									placeholder="Ex.: 10"
									value={criterion.parametros?.minimoVendas ?? null}
									handleChange={(value) => updateCriterion(index, { parametros: { ...criterion.parametros, minimoVendas: value ? Math.round(value) : null } })}
								/>
							) : null}
						</div>
						{criterion.pontosPorUnidade > 0 ? <span className="text-xs font-medium text-primary">{describeCriterionRule(criterion)}</span> : null}
					</div>
				);
			})}
			{availableMetrics.length > 0 ? (
				<div className="flex w-full flex-wrap gap-2">
					{availableMetrics.map((metric) => (
						<Button key={metric} variant="outline" size="xs" onClick={() => addCriterion(metric)}>
							<Plus />
							{SELLER_COMPETITION_METRICS[metric].label.toUpperCase()}
						</Button>
					))}
				</div>
			) : null}
		</ResponsiveMenuSection>
	);
}
