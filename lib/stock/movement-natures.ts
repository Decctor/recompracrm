import type {
	TStockLossReasonEnum,
	TStockMovementDirectionEnum,
	TStockMovementNatureEnum,
	TStockMovementOriginEnum,
	TStockMovementTypeEnum,
} from "@/schemas/enums";

/**
 * Natureza da movimentação de estoque: o evento que explica a variação do saldo. É o que o usuário
 * escolhe ("MOTIVO" na tela); o `tipo` gravado é derivado daqui, para os relatórios que já leem o
 * tipo (perdas = DESCARTE, consumo de produção = SAIDA_PRODUCAO) continuarem valendo.
 *
 * Um motivo só existe se algo o trata de forma diferente: custo (bonificação entra a custo zero),
 * perda contábil (perda), demanda da reposição (devolução ao fornecedor não é consumo) ou a pergunta
 * do dono ("quanto eu dou de graça?" = cortesia).
 */
export const STOCK_MOVEMENT_NATURES: Record<
	TStockMovementNatureEnum,
	{ direction: TStockMovementDirectionEnum; tipo: TStockMovementTypeEnum; label: string; description: string }
> = {
	COMPRA: {
		direction: "ENTRADA",
		tipo: "ENTRADA_AQUISICAO",
		label: "Compra sem nota",
		description: "Atacado, mercado. Não gera conta a pagar; compra com nota vai em Compras.",
	},
	BONIFICACAO: {
		direction: "ENTRADA",
		tipo: "ENTRADA_AQUISICAO",
		label: "Bonificação",
		description: "Mercadoria grátis do fornecedor. Entra a custo zero e reduz o custo médio.",
	},
	PRODUCAO: {
		direction: "ENTRADA",
		tipo: "ENTRADA_PRODUCAO",
		label: "Produção",
		description: "Itens produzidos fora do módulo de produção.",
	},
	DEVOLUCAO_CLIENTE: {
		direction: "ENTRADA",
		tipo: "ENTRADA_DEVOLUCAO",
		label: "Devolução de cliente",
		description: "Mercadoria que voltou ao estoque, pelo custo médio.",
	},
	VENDA: {
		direction: "SAIDA",
		tipo: "SAIDA",
		label: "Venda",
		description: "Vendas que não baixam o estoque sozinhas. Não registra receita.",
	},
	USO_CONSUMO: {
		direction: "SAIDA",
		tipo: "SAIDA",
		label: "Uso e consumo",
		description: "Cozinha, limpeza, uso da equipe.",
	},
	CORTESIA: {
		direction: "SAIDA",
		tipo: "SAIDA",
		label: "Cortesia / degustação",
		description: "O que vai de graça para o cliente: brindes e provas.",
	},
	INSUMO_PRODUCAO: {
		direction: "SAIDA",
		tipo: "SAIDA_PRODUCAO",
		label: "Insumo de produção",
		description: "Insumos usados em produção feita fora do app.",
	},
	PERDA: {
		direction: "SAIDA",
		tipo: "DESCARTE",
		label: "Perda",
		description: "Vencimento, avaria, extravio. Gera lançamento de perda.",
	},
	DEVOLUCAO_FORNECEDOR: {
		direction: "SAIDA",
		tipo: "SAIDA",
		label: "Devolução ao fornecedor",
		description: "Mercadoria devolvida. Não conta como consumo na reposição.",
	},
};

/** Ordem de exibição de cada direção: o mais frequente primeiro. */
export const STOCK_MOVEMENT_NATURES_BY_DIRECTION: Record<TStockMovementDirectionEnum, TStockMovementNatureEnum[]> = {
	ENTRADA: ["COMPRA", "BONIFICACAO", "PRODUCAO", "DEVOLUCAO_CLIENTE"],
	SAIDA: ["VENDA", "USO_CONSUMO", "CORTESIA", "PERDA", "INSUMO_PRODUCAO", "DEVOLUCAO_FORNECEDOR"],
};

export const STOCK_LOSS_REASONS_LABELS: Record<TStockLossReasonEnum, string> = {
	VENCIMENTO: "Vencimento",
	AVARIA: "Avaria",
	TEMPERATURA: "Temperatura",
	EXTRAVIO: "Extravio",
	OUTRO: "Outro",
};

export function getStockMovementNatureDirection(natureza: TStockMovementNatureEnum) {
	return STOCK_MOVEMENT_NATURES[natureza].direction;
}

export function getStockMovementTypeForNature(natureza: TStockMovementNatureEnum) {
	return STOCK_MOVEMENT_NATURES[natureza].tipo;
}

/** A movimentação grava `quantidade` sempre positiva; o sinal aplicado ao saldo vem da natureza. */
export function getStockMovementSignedQuantity({ natureza, quantity }: { natureza: TStockMovementNatureEnum; quantity: number }) {
	return getStockMovementNatureDirection(natureza) === "ENTRADA" ? Math.abs(quantity) : -Math.abs(quantity);
}

/**
 * Natureza dos lançamentos que não a recebem de quem lança (processos do app). Mesma regra do
 * backfill da migração 0176. AJUSTE não tem natureza.
 */
export function inferStockMovementNature({
	tipo,
	origem,
	compraId,
	vendaId,
}: {
	tipo: TStockMovementTypeEnum;
	origem: TStockMovementOriginEnum;
	compraId?: string | null;
	vendaId?: string | null;
}): TStockMovementNatureEnum | null {
	switch (tipo) {
		case "DESCARTE":
			return "PERDA";
		case "ENTRADA_PRODUCAO":
			return "PRODUCAO";
		case "SAIDA_PRODUCAO":
			return "INSUMO_PRODUCAO";
		case "ENTRADA_AQUISICAO":
			return "COMPRA";
		case "ENTRADA_DEVOLUCAO":
			return "DEVOLUCAO_CLIENTE";
		case "SAIDA":
			if (compraId) return "DEVOLUCAO_FORNECEDOR";
			if (vendaId) return "VENDA";
			return origem === "MANUAL" ? "USO_CONSUMO" : null;
		default:
			return null;
	}
}

// ---------------------------------------------------------------------------------------------
// Lançamento retroativo
// ---------------------------------------------------------------------------------------------

/** Até quantos dias para trás uma movimentação pode ser lançada. */
export const STOCK_MOVEMENT_MAX_BACKDATE_DAYS = 31;
const DAY_MS = 86_400_000;
// Folga para o relógio do aparelho adiantado em relação ao servidor.
const FUTURE_TOLERANCE_MS = 5 * 60_000;

/**
 * Por que a data não serve, ou `null`. O limite por item vem da último AJUSTE (recontagem, edição do
 * saldo no cadastro, início do rastreamento): o AJUSTE fixa o saldo absoluto, então um evento
 * anterior a ele não teria efeito real e distorceria o saldo calculado na data.
 */
export function getStockMovementDateIssue({ date, now, lastAdjustmentAt }: { date: Date; now: Date; lastAdjustmentAt?: Date | null }): string | null {
	if (date.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) return "A data da movimentação não pode estar no futuro.";
	if (date.getTime() < now.getTime() - STOCK_MOVEMENT_MAX_BACKDATE_DAYS * DAY_MS)
		return `A movimentação pode ser lançada até ${STOCK_MOVEMENT_MAX_BACKDATE_DAYS} dias para trás.`;
	if (lastAdjustmentAt && date.getTime() < lastAdjustmentAt.getTime()) return "A data é anterior à última recontagem do item.";
	return null;
}

/**
 * Saldo numa data: o saldo atual menos o efeito de tudo o que aconteceu depois dela. Cada efeito é
 * `saldoPosterior - saldoAnterior` da movimentação, que vale mesmo para as lançadas fora de ordem.
 */
export function resolveBalanceAtDate({ currentBalance, laterDeltas }: { currentBalance: number; laterDeltas: number[] }) {
	const later = laterDeltas.reduce((total, delta) => total + delta, 0);
	return roundQuantity(currentBalance - later);
}

/** Modo "Sobrou": quanto saiu, dado o saldo na data e o que sobrou. Negativo quando a sobra passa do saldo. */
export function resolveOutflowFromRemaining({ balanceAtDate, remaining }: { balanceAtDate: number; remaining: number }) {
	return roundQuantity(balanceAtDate - remaining);
}

export function roundQuantity(value: number) {
	return Math.round(value * 1000) / 1000;
}
