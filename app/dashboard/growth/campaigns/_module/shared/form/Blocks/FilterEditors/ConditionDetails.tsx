"use client";

import { useClientTags } from "@/lib/queries/clients";
import { useCustomFieldById } from "@/lib/queries/custom-fields";
import { useProductById } from "@/lib/queries/products";
import type { TCampaignFilterCondition } from "@/schemas/campaigns";
import { Building2, Crown, ListChecks, type LucideIcon, MapPin, MapPinned, Shuffle, Tag } from "lucide-react";
import { describeAudienceSlice } from "./AudienceSliceEditor";
import { CLIENT_METRIC_LABELS, describeClientMetricFilter } from "./client-metric-labels";
import { CUSTOM_FIELD_FILTER_OPERATOR_LABELS } from "./CustomFieldEditor";

/**
 * Tom da placa do ícone. Cor carrega significado, nunca categoria decorativa:
 * - `compra`: comportamento de compra, no azul informativo da marca;
 * - `clube`: saldo do programa de fidelidade, no ouro comercial (DESIGN.md: ouro = momento de fidelidade);
 * - `neutro`: dado de cadastro (onde mora, campo personalizado, tag), sem tom.
 */
export type TConditionTone = "compra" | "clube" | "neutro";

export const CONDITION_TONE_CLASSES: Record<TConditionTone, string> = {
	compra: "bg-info-surface text-info-surface-foreground",
	clube: "bg-warning-surface text-warning-surface-foreground",
	neutro: "bg-muted text-foreground/80",
};

export type TConditionVisual = { icon: LucideIcon; title: string; tone: TConditionTone };

export function getConditionVisual(condicao: TCampaignFilterCondition): TConditionVisual {
	switch (condicao.tipo) {
		case "LOCALIZAÇÃO": {
			const { bairros, cidades } = condicao.configuracao;
			if (bairros?.length) return { icon: MapPin, title: "BAIRRO", tone: "neutro" };
			if (cidades?.length) return { icon: Building2, title: "CIDADE", tone: "neutro" };
			return { icon: MapPinned, title: "ESTADO", tone: "neutro" };
		}
		case "TOP_COMPRADORES_PRODUTO":
			return { icon: Crown, title: "TOP COMPRADORES DE PRODUTO", tone: "compra" };
		case "CAMPO_PERSONALIZADO":
			return { icon: ListChecks, title: "CAMPO PERSONALIZADO", tone: "neutro" };
		case "TAG":
			return { icon: Tag, title: "TAG", tone: "neutro" };
		case "FATIA":
			return { icon: Shuffle, title: "FATIA DA BASE", tone: "neutro" };
		case "METRICA_CLIENTE": {
			const labels = CLIENT_METRIC_LABELS[condicao.configuracao.metrica];
			return { icon: labels.icon, title: labels.label, tone: condicao.configuracao.metrica === "SALDO_CASHBACK" ? "clube" : "compra" };
		}
	}
}

/** A frase da condição, em português corrido, sem o título (o cartão já o mostra). */
export function ConditionDetails({ condicao }: { condicao: TCampaignFilterCondition }) {
	switch (condicao.tipo) {
		case "METRICA_CLIENTE":
			return <span>Clientes com {describeClientMetricFilter(condicao.configuracao)}</span>;
		case "TAG":
			return <TagDetails condicao={condicao} />;
		case "FATIA":
			return <span>Clientes de {describeAudienceSlice(condicao.configuracao)}</span>;
		case "LOCALIZAÇÃO":
			return <LocationDetails condicao={condicao} />;
		case "CAMPO_PERSONALIZADO":
			return <CustomFieldDetails condicao={condicao} />;
		case "TOP_COMPRADORES_PRODUTO":
			return <TopBuyersDetails condicao={condicao} />;
	}
}

function TagDetails({ condicao }: { condicao: Extract<TCampaignFilterCondition, { tipo: "TAG" }> }) {
	const { data: tags, isLoading } = useClientTags();
	if (isLoading) return <span className="text-muted-foreground">Carregando tags...</span>;
	const tagById = new Map((tags ?? []).map((tag) => [tag.id, tag]));
	const { tagIds } = condicao.configuracao;
	return (
		<span className="flex flex-wrap items-center gap-1.5">
			<span>{tagIds.length > 1 ? "Com qualquer uma das tags" : "Com a tag"}</span>
			{tagIds.map((tagId) => {
				const tag = tagById.get(tagId);
				if (!tag) {
					return (
						<span key={tagId} className="text-micro rounded-full border border-dashed border-border px-2 py-0.5 text-muted-foreground">
							tag removida
						</span>
					);
				}
				return (
					<span key={tagId} className="text-micro rounded-full px-2 py-0.5" style={{ backgroundColor: tag.cor, color: tag.corForeground }}>
						{tag.titulo}
					</span>
				);
			})}
		</span>
	);
}

function LocationDetails({ condicao }: { condicao: Extract<TCampaignFilterCondition, { tipo: "LOCALIZAÇÃO" }> }) {
	const { estados, cidades, bairros } = condicao.configuracao;
	const parts = [
		bairros?.length ? `${bairros.length > 1 ? "nos bairros" : "no bairro"} ${bairros.join(", ")}` : null,
		cidades?.length ? `${cidades.length > 1 ? "nas cidades" : "na cidade"} ${cidades.join(", ")}` : null,
		estados?.length ? `${estados.length > 1 ? "nos estados" : "no estado"} ${estados.join(", ")}` : null,
	].filter(Boolean);
	if (parts.length === 0) return <span className="text-muted-foreground">Qualquer localização</span>;
	return <span>Moram {parts.join(", ")}</span>;
}

function CustomFieldDetails({ condicao }: { condicao: Extract<TCampaignFilterCondition, { tipo: "CAMPO_PERSONALIZADO" }> }) {
	const { campoId, operador, valores } = condicao.configuracao;
	const { data: field, isLoading } = useCustomFieldById({ fieldId: campoId });
	const titlesByValue = new Map((field?.opcoes ?? []).map((option) => [option.valor, option.titulo]));
	const usesValues = operador === "IGUAL" || operador === "DIFERENTE";
	return (
		<span>
			<strong>{isLoading ? "carregando..." : (field?.titulo ?? "campo não encontrado")}</strong>{" "}
			<span className="text-muted-foreground">{CUSTOM_FIELD_FILTER_OPERATOR_LABELS[operador].toLowerCase()}</span>
			{usesValues ? <> {valores.map((valor) => titlesByValue.get(valor) ?? valor).join(", ")}</> : null}
		</span>
	);
}

const TOP_BUYERS_WINDOW_LABELS = { GERAL: "desde sempre", "30_DIAS": "nos últimos 30 dias", "90_DIAS": "nos últimos 90 dias" } as const;

function TopBuyersDetails({ condicao }: { condicao: Extract<TCampaignFilterCondition, { tipo: "TOP_COMPRADORES_PRODUTO" }> }) {
	const { produtoId, janela, top } = condicao.configuracao;
	const { data: product, isLoading } = useProductById({ id: produtoId });
	return (
		<span>
			Os {top} que mais compraram <strong>{isLoading ? "carregando..." : (product?.descricao ?? "produto não encontrado")}</strong>{" "}
			<span className="text-muted-foreground">{TOP_BUYERS_WINDOW_LABELS[janela as keyof typeof TOP_BUYERS_WINDOW_LABELS] ?? ""}</span>
		</span>
	);
}
