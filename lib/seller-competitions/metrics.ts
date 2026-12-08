import type { TSellerCompetitionMetricEnum } from "@/schemas/enums";
import type { TSellerCompetitionCriterion } from "@/schemas/seller-competitions";

/**
 * Catálogo de métricas das competições. Métrica é código, não tabela (como os formatos dos kits
 * visuais): uma função de fatos que já existem — vendas confirmadas com vendedor, a primeira compra
 * do cliente, a meta individual — para (vendedor, período). A competição guarda só a chave, os
 * pontos por unidade e os parâmetros.
 *
 * As consultas ficam em `metrics-query.ts` (servidor). Este arquivo é puro: rótulos, unidades,
 * parâmetros aceitos e o rateio de metas, usados também pela tela.
 */

export type TMetricUnit = "MOEDA" | "CONTAGEM" | "PERCENTUAL";

export type TMetricDefinition = {
	label: string;
	/** O que a métrica mede, como o vendedor entende. */
	descricao: string;
	unidade: TMetricUnit;
	/** Unidade no singular para a frase "N pts por …". */
	unidadePontos: string;
	/** Parâmetros que fazem sentido para a métrica — a tela mostra só esses. */
	parametros: { valorMinimoVenda: boolean; minimoVendas: boolean };
	/** Pontuação sugerida ao adicionar o critério. */
	pontosPorUnidadePadrao: number;
};

export const SELLER_COMPETITION_METRICS: Record<TSellerCompetitionMetricEnum, TMetricDefinition> = {
	VALOR_VENDIDO: {
		label: "Valor vendido",
		descricao: "Soma das vendas confirmadas no período.",
		unidade: "MOEDA",
		unidadePontos: "real vendido",
		parametros: { valorMinimoVenda: false, minimoVendas: false },
		pontosPorUnidadePadrao: 0.1,
	},
	QUANTIDADE_VENDAS: {
		label: "Quantidade de vendas",
		descricao: "Vendas confirmadas no período. Use um valor mínimo para que uma venda não vire três.",
		unidade: "CONTAGEM",
		unidadePontos: "venda",
		parametros: { valorMinimoVenda: true, minimoVendas: false },
		pontosPorUnidadePadrao: 5,
	},
	TICKET_MEDIO: {
		label: "Ticket médio",
		descricao: "Valor médio por venda. Só conta a partir de um número mínimo de vendas, para uma venda grande isolada não vencer.",
		unidade: "MOEDA",
		unidadePontos: "real de ticket médio",
		parametros: { valorMinimoVenda: false, minimoVendas: true },
		pontosPorUnidadePadrao: 1,
	},
	NOVOS_CLIENTES: {
		label: "Novos clientes",
		descricao: "Clientes cuja primeira compra foi feita com o vendedor no período.",
		unidade: "CONTAGEM",
		unidadePontos: "cliente novo",
		parametros: { valorMinimoVenda: true, minimoVendas: false },
		pontosPorUnidadePadrao: 20,
	},
	VENDAS_IDENTIFICADAS: {
		label: "Vendas identificadas",
		descricao: "Vendas com o cliente cadastrado. É o que faz o cashback, as campanhas e a análise de clientes funcionarem.",
		unidade: "CONTAGEM",
		unidadePontos: "venda identificada",
		parametros: { valorMinimoVenda: true, minimoVendas: false },
		pontosPorUnidadePadrao: 5,
	},
	ATINGIMENTO_META: {
		label: "Atingimento da meta",
		descricao: "Percentual da meta individual de valor, rateada pelos dias do período. Deixa justo quem trabalha meio período.",
		unidade: "PERCENTUAL",
		unidadePontos: "ponto percentual da meta",
		parametros: { valorMinimoVenda: false, minimoVendas: false },
		pontosPorUnidadePadrao: 1,
	},
};

export const SELLER_COMPETITION_METRIC_KEYS = Object.keys(SELLER_COMPETITION_METRICS) as TSellerCompetitionMetricEnum[];

/** Valores das métricas de um vendedor no período. `null` = sem dado (ex.: sem meta cadastrada). */
export type TSellerMetricValues = Partial<Record<TSellerCompetitionMetricEnum, number | null>>;

/** Agregados crus que a consulta devolve por vendedor; os valores das métricas saem daqui. */
export type TSellerRawAggregates = {
	valorVendido: number;
	quantidadeVendas: number;
	quantidadeVendasAcimaMinimo: number;
	vendasIdentificadas: number;
	novosClientes: number;
	/** Meta individual de valor rateada ao período; `null` sem meta. */
	metaValor: number | null;
};

export function resolveMetricValues({
	criteria,
	aggregates,
}: {
	criteria: Pick<TSellerCompetitionCriterion, "metrica" | "parametros">[];
	aggregates: TSellerRawAggregates;
}): TSellerMetricValues {
	const values: TSellerMetricValues = {};
	for (const criterion of criteria) {
		switch (criterion.metrica) {
			case "VALOR_VENDIDO":
				values.VALOR_VENDIDO = roundTo(aggregates.valorVendido, 2);
				break;
			case "QUANTIDADE_VENDAS":
				values.QUANTIDADE_VENDAS = aggregates.quantidadeVendasAcimaMinimo;
				break;
			case "TICKET_MEDIO": {
				const minimum = criterion.parametros?.minimoVendas ?? 0;
				values.TICKET_MEDIO =
					aggregates.quantidadeVendas > 0 && aggregates.quantidadeVendas >= minimum
						? roundTo(aggregates.valorVendido / aggregates.quantidadeVendas, 2)
						: null;
				break;
			}
			case "NOVOS_CLIENTES":
				values.NOVOS_CLIENTES = aggregates.novosClientes;
				break;
			case "VENDAS_IDENTIFICADAS":
				values.VENDAS_IDENTIFICADAS = aggregates.vendasIdentificadas;
				break;
			case "ATINGIMENTO_META":
				values.ATINGIMENTO_META =
					aggregates.metaValor && aggregates.metaValor > 0 ? roundTo((aggregates.valorVendido / aggregates.metaValor) * 100, 1) : null;
				break;
		}
	}
	return values;
}

export type TGoalSlice = { vendedorId: string; objetivoValor: number; dataInicio: Date; dataFim: Date };

/**
 * Meta individual de valor rateada ao período, por vendedor. Uma meta cobre `[dataInicio, dataFim]`
 * (o fim é 23:59:59.999 do último dia, convenção de `goals`); conta a fração de dias dela que cai
 * dentro do período da competição. Somam-se as metas que se sobrepõem.
 */
export function prorateGoalsToPeriod({ goals, period }: { goals: TGoalSlice[]; period: { inicio: Date; fim: Date } }): Map<string, number> {
	const DAY_MS = 86_400_000;
	const targets = new Map<string, number>();
	for (const goal of goals) {
		const goalStart = goal.dataInicio.getTime();
		// Fim inclusivo da meta → exclusivo, para comparar com o período `[inicio, fim)`.
		const goalEnd = goal.dataFim.getTime() + 1;
		const goalDays = Math.max(1, Math.round((goalEnd - goalStart) / DAY_MS));
		const overlapStart = Math.max(goalStart, period.inicio.getTime());
		const overlapEnd = Math.min(goalEnd, period.fim.getTime());
		if (overlapEnd <= overlapStart) continue;
		const overlapDays = Math.round((overlapEnd - overlapStart) / DAY_MS);
		if (overlapDays <= 0) continue;
		const prorated = (goal.objetivoValor * Math.min(overlapDays, goalDays)) / goalDays;
		targets.set(goal.vendedorId, (targets.get(goal.vendedorId) ?? 0) + prorated);
	}
	return targets;
}

export function roundTo(value: number, decimals: number) {
	const factor = 10 ** decimals;
	return Math.round(value * factor) / factor;
}

const MONEY_FORMATTER = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const COUNT_FORMATTER = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const PERCENT_FORMATTER = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const POINTS_FORMATTER = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export function formatMetricValue(metric: TSellerCompetitionMetricEnum, value: number | null | undefined): string {
	if (value === null || value === undefined) return "—";
	switch (SELLER_COMPETITION_METRICS[metric].unidade) {
		case "MOEDA":
			return MONEY_FORMATTER.format(value);
		case "PERCENTUAL":
			return `${PERCENT_FORMATTER.format(value)}%`;
		default:
			return COUNT_FORMATTER.format(value);
	}
}

export function formatPoints(points: number): string {
	return `${POINTS_FORMATTER.format(points)} pts`;
}

/** "1 pt a cada R$ 10" — a regra em linguagem de vendedor. */
export function describeCriterionRule(criterion: Pick<TSellerCompetitionCriterion, "metrica" | "pontosPorUnidade">): string {
	const definition = SELLER_COMPETITION_METRICS[criterion.metrica];
	const points = criterion.pontosPorUnidade;
	if (definition.unidade === "MOEDA" && points < 1) {
		const reaisPerPoint = roundTo(1 / points, 2);
		// Espaço comum depois do "R$": a frase vai para o WhatsApp e o Intl usa espaço não separável.
		return `1 pt a cada R$ ${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(reaisPerPoint)}${criterion.metrica === "TICKET_MEDIO" ? " de ticket médio" : ""}`;
	}
	return `${POINTS_FORMATTER.format(points)} ${points === 1 ? "pt" : "pts"} por ${definition.unidadePontos}`;
}
