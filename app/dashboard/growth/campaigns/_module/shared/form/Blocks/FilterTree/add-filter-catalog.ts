import type { TCampaignClientMetricEnum } from "@/schemas/enums";
import { Building2, Crown, FolderPlus, ListChecks, type LucideIcon, MapPin, MapPinned, Shuffle, Tag } from "lucide-react";
import { CLIENT_METRIC_LABELS, PURCHASE_METRICS } from "../FilterEditors/client-metric-labels";
import type { TConditionTone } from "../FilterEditors/ConditionDetails";

export type TAddFilterAction =
	| { kind: "location"; focusLevel: "estados" | "cidades" | "bairros" }
	| { kind: "clientMetric"; metric: TCampaignClientMetricEnum }
	| { kind: "topBuyers" }
	| { kind: "customField" }
	| { kind: "tag" }
	| { kind: "audienceSlice" }
	| { kind: "group" };

type TAddFilterOption = { key: string; label: string; description: string; icon: LucideIcon; tone: TConditionTone; action: TAddFilterAction };
type TAddFilterCategory = { key: string; label: string; options: TAddFilterOption[] };

const METRIC_DESCRIPTIONS: Record<TCampaignClientMetricEnum, string> = {
	TOTAL_PEDIDOS: "Quantas vezes comprou",
	TICKET_MEDIO: "Quanto gasta por pedido",
	VALOR_TOTAL: "Quanto já gastou na loja",
	DIAS_DESDE_ULTIMA_COMPRA: "Há quanto tempo não volta",
	DIAS_DESDE_PRIMEIRA_COMPRA: "Há quanto tempo é cliente",
	SALDO_CASHBACK: "Saldo disponível para usar",
};

const metricOption = (metric: TCampaignClientMetricEnum, tone: TConditionTone): TAddFilterOption => ({
	key: metric,
	label: CLIENT_METRIC_LABELS[metric].shortLabel,
	description: METRIC_DESCRIPTIONS[metric],
	icon: CLIENT_METRIC_LABELS[metric].icon,
	tone,
	action: { kind: "clientMetric", metric },
});

/**
 * O menu de "adicionar filtro", por pergunta que a loja faz sobre o cliente. Cada métrica de compra
 * é uma entrada própria (abre o editor já nela), em vez de um "Métrica do cliente" genérico que
 * esconde o que há dentro.
 */
export const ADD_FILTER_CATEGORIES: TAddFilterCategory[] = [
	{
		key: "compra",
		label: "COMO COMPRA",
		options: [
			...PURCHASE_METRICS.map((metric) => metricOption(metric, "compra")),
			{
				key: "top-buyers",
				label: "Top compradores de produto",
				description: "Quem mais comprou um produto",
				icon: Crown,
				tone: "compra",
				action: { kind: "topBuyers" },
			},
		],
	},
	{ key: "clube", label: "CLUBE", options: [metricOption("SALDO_CASHBACK", "clube")] },
	{
		key: "cadastro",
		label: "CADASTRO",
		options: [
			{ key: "tag", label: "Tag", description: "Clientes marcados com uma tag", icon: Tag, tone: "neutro", action: { kind: "tag" } },
			{
				key: "custom-field",
				label: "Campo personalizado",
				description: "Respostas de pesquisa ou do cadastro",
				icon: ListChecks,
				tone: "neutro",
				action: { kind: "customField" },
			},
		],
	},
	{
		key: "localizacao",
		label: "ONDE MORA",
		options: [
			{
				key: "estado",
				label: "Estado",
				description: "UF do endereço",
				icon: MapPinned,
				tone: "neutro",
				action: { kind: "location", focusLevel: "estados" },
			},
			{
				key: "cidade",
				label: "Cidade",
				description: "Cidade do endereço",
				icon: Building2,
				tone: "neutro",
				action: { kind: "location", focusLevel: "cidades" },
			},
			{
				key: "bairro",
				label: "Bairro",
				description: "Bairro do endereço",
				icon: MapPin,
				tone: "neutro",
				action: { kind: "location", focusLevel: "bairros" },
			},
		],
	},
	{
		key: "estrutura",
		label: "COMBINAR E DIVIDIR",
		options: [
			{
				key: "group",
				label: "Grupo de filtros",
				description: "Combine filtros com QUALQUER UM ou exclua com EXCETO",
				icon: FolderPlus,
				tone: "neutro",
				action: { kind: "group" },
			},
			{
				key: "audience-slice",
				label: "Fatia da base",
				description: "Divida a base em ondas sem repetir cliente",
				icon: Shuffle,
				tone: "neutro",
				action: { kind: "audienceSlice" },
			},
		],
	},
];
