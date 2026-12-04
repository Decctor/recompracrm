import { formatDecimalPlaces, formatToMoney } from "@/lib/formatting";
import type { TCampaignClientMetricFilterConfig } from "@/schemas/campaigns";
import type { TCampaignClientMetricEnum } from "@/schemas/enums";
import { CalendarPlus, Coins, History, type LucideIcon, Receipt, ShoppingBag, Wallet } from "lucide-react";

type TClientMetricPreset = { label: string; minimo: number | null; maximo: number | null };

type TClientMetricLabel = {
	label: string;
	/** Nome curto para o menu de adicionar filtro. */
	shortLabel: string;
	description: string;
	icon: LucideIcon;
	/** Só inteiros (pedidos, dias). */
	integer: boolean;
	/** Adorno do campo: "R$" antes, "dias"/"pedidos" depois. */
	inputPrefix?: string;
	inputSuffix?: string;
	format: (value: number) => string;
	/** Unidade escrita depois do último número da faixa ("entre 45 e 90 dias"). */
	unit?: { singular: string; plural: string };
	/** Frase do resumo, recebe a faixa já escrita ("2 pedidos ou mais", "entre 45 e 90 dias"). */
	sentence: (range: string) => string;
	/** Faixas comuns, para não precisar digitar. */
	presets: TClientMetricPreset[];
};

const formatCount = (value: number) => formatDecimalPlaces(value, 0, 0);
const formatBalance = (value: number) => formatDecimalPlaces(value, 0, 2);

export const CLIENT_METRIC_LABELS: Record<TCampaignClientMetricEnum, TClientMetricLabel> = {
	TOTAL_PEDIDOS: {
		label: "Nº DE PEDIDOS",
		shortLabel: "Nº de pedidos",
		description: "Compras do cliente desde sempre. Máximo 0 = quem nunca comprou.",
		icon: ShoppingBag,
		integer: true,
		inputSuffix: "pedidos",
		format: formatCount,
		unit: { singular: "pedido", plural: "pedidos" },
		sentence: (range) => range,
		presets: [
			{ label: "Nunca comprou", minimo: null, maximo: 0 },
			{ label: "Comprou uma vez", minimo: 1, maximo: 1 },
			{ label: "3 ou mais pedidos", minimo: 3, maximo: null },
		],
	},
	VALOR_TOTAL: {
		label: "VALOR TOTAL GASTO",
		shortLabel: "Valor total gasto",
		description: "Soma das compras do cliente desde sempre.",
		icon: Wallet,
		integer: false,
		inputPrefix: "R$",
		format: (value) => formatToMoney(value),
		sentence: (range) => `gasto total ${range}`,
		presets: [],
	},
	TICKET_MEDIO: {
		label: "TICKET MÉDIO",
		shortLabel: "Ticket médio",
		description: "Valor total dividido pelo nº de pedidos. Quem nunca comprou não entra.",
		icon: Receipt,
		integer: false,
		inputPrefix: "R$",
		format: (value) => formatToMoney(value),
		sentence: (range) => `ticket médio ${range}`,
		presets: [],
	},
	DIAS_DESDE_ULTIMA_COMPRA: {
		label: "DIAS DESDE A ÚLTIMA COMPRA",
		shortLabel: "Última compra",
		description: "Ex.: mínimo 45 e máximo 90 = sumiu há um mês e meio a três meses. Quem nunca comprou não entra.",
		icon: History,
		integer: true,
		inputSuffix: "dias",
		format: formatCount,
		unit: { singular: "dia", plural: "dias" },
		sentence: (range) => `última compra há ${range}`,
		presets: [
			{ label: "Comprou nos últimos 30 dias", minimo: null, maximo: 30 },
			{ label: "Sumido há 60 dias ou mais", minimo: 60, maximo: null },
			{ label: "Sumido há 90 dias ou mais", minimo: 90, maximo: null },
		],
	},
	DIAS_DESDE_PRIMEIRA_COMPRA: {
		label: "DIAS DESDE A PRIMEIRA COMPRA",
		shortLabel: "Primeira compra",
		description: "Ex.: máximo 30 = clientes novos do último mês. Quem nunca comprou não entra.",
		icon: CalendarPlus,
		integer: true,
		inputSuffix: "dias",
		format: formatCount,
		unit: { singular: "dia", plural: "dias" },
		sentence: (range) => `primeira compra há ${range}`,
		presets: [
			{ label: "Novos nos últimos 30 dias", minimo: null, maximo: 30 },
			{ label: "Clientes há 1 ano ou mais", minimo: 365, maximo: null },
		],
	},
	SALDO_CASHBACK: {
		label: "SALDO NO CLUBE",
		shortLabel: "Saldo no clube",
		description: "Saldo disponível no programa de cashback, na unidade do programa (R$ ou pontos). Quem não está no clube não entra.",
		icon: Coins,
		integer: false,
		format: formatBalance,
		sentence: (range) => `saldo no clube ${range}`,
		presets: [{ label: "Com saldo para usar", minimo: 0.01, maximo: null }],
	},
};

export const CLIENT_METRIC_ORDER: TCampaignClientMetricEnum[] = [
	"TOTAL_PEDIDOS",
	"TICKET_MEDIO",
	"VALOR_TOTAL",
	"DIAS_DESDE_ULTIMA_COMPRA",
	"DIAS_DESDE_PRIMEIRA_COMPRA",
	"SALDO_CASHBACK",
];

/** Métricas de comportamento de compra; o saldo do clube fica na categoria própria (fidelidade). */
export const PURCHASE_METRICS: TCampaignClientMetricEnum[] = CLIENT_METRIC_ORDER.filter((metric) => metric !== "SALDO_CASHBACK");

export function describeClientMetricFilter({ metrica, minimo, maximo }: TCampaignClientMetricFilterConfig) {
	const labels = CLIENT_METRIC_LABELS[metrica];
	const unit = (value: number) => (labels.unit ? ` ${value === 1 ? labels.unit.singular : labels.unit.plural}` : "");
	const hasMin = typeof minimo === "number";
	const hasMax = typeof maximo === "number";
	if (metrica === "TOTAL_PEDIDOS" && !hasMin && maximo === 0) return "nenhum pedido (nunca comprou)";
	const range =
		hasMin && hasMax
			? minimo === maximo
				? `exatamente ${labels.format(minimo)}${unit(minimo)}`
				: `entre ${labels.format(minimo)} e ${labels.format(maximo)}${unit(maximo)}`
			: hasMin
				? `${labels.format(minimo)}${unit(minimo)} ou mais`
				: hasMax
					? `até ${labels.format(maximo as number)}${unit(maximo as number)}`
					: "qualquer valor";
	return labels.sentence(range);
}
