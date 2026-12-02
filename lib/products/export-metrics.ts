import type { TProductExportLots, TProductExportReplenishment, TProductExportStock } from "@/lib/products/export-fields";
import { resolveAverageBalance, resolveCoverageDays, resolveTurnover, type TConsumption } from "@/lib/stock/analytics/consumption";
import { resolveReorderPoint } from "@/lib/stock/analytics/replenishment";

/**
 * Contas da exportação de produtos que não dependem do banco: saldo e valor em estoque por item,
 * reposição a partir dos agregados do livro-razão e resumo de lotes. O nível de produto soma os
 * itens dele, com as mesmas regras da listagem e dos relatórios de estoque.
 */

const DAY_MS = 86_400_000;

/** Chave de um item de estoque: o produto sem variante ou uma variante dele. */
export function skuKey(produtoId: string, produtoVarianteId: string | null | undefined) {
	return `${produtoId}:${produtoVarianteId ?? ""}`;
}

type TStockItem = {
	quantidade: number | null;
	precoVenda: number | null;
	precoCusto?: number | null;
	rastreamentoEstoqueAtivo: boolean | null;
	ativo: boolean | null;
};

type TStockProduct = TStockItem & { variantes: (TStockItem & { id: string })[] };

type TStockLine = { saldo: number; custoUnitario: number | null; precoVenda: number | null };

function sumStockLines(lines: TStockLine[], canViewCosts: boolean): TProductExportStock {
	const saldo = lines.reduce((sum, line) => sum + line.saldo, 0);
	// Sem custo (ou preço) num item com saldo, o valor não pode ser afirmado: fica vazio, nunca subcontado.
	const costUnknown = lines.some((line) => line.saldo !== 0 && line.custoUnitario == null);
	const priceUnknown = lines.some((line) => line.saldo !== 0 && line.precoVenda == null);
	return {
		saldo,
		valorEstoqueCusto: canViewCosts && !costUnknown ? lines.reduce((sum, line) => sum + line.saldo * (line.custoUnitario ?? 0), 0) : null,
		valorEstoqueVenda: priceUnknown ? null : lines.reduce((sum, line) => sum + line.saldo * (line.precoVenda ?? 0), 0),
	};
}

const UNTRACKED: TProductExportStock = { saldo: null, valorEstoqueCusto: null, valorEstoqueVenda: null };

/**
 * Saldo efetivo do produto (o próprio, quando rastreado, mais o das variantes ativas rastreadas) e
 * o de cada variante. Sem rastreamento, tudo `null`: não há saldo a afirmar.
 */
export function resolveProductExportStock(product: TStockProduct, canViewCosts: boolean) {
	const productCost = product.precoCusto ?? null;
	const trackedVariants = product.variantes.filter((variant) => variant.ativo !== false && variant.rastreamentoEstoqueAtivo);
	const variantLine = (variant: TStockItem): TStockLine => ({
		saldo: variant.quantidade ?? 0,
		custoUnitario: variant.precoCusto ?? productCost,
		precoVenda: variant.precoVenda,
	});

	const productLines: TStockLine[] = [
		...(product.rastreamentoEstoqueAtivo ? [{ saldo: product.quantidade ?? 0, custoUnitario: productCost, precoVenda: product.precoVenda }] : []),
		...trackedVariants.map(variantLine),
	];
	const variants = new Map<string, TProductExportStock>();
	for (const variant of product.variantes) {
		variants.set(variant.id, variant.rastreamentoEstoqueAtivo ? sumStockLines([variantLine(variant)], canViewCosts) : UNTRACKED);
	}
	return { product: productLines.length > 0 ? sumStockLines(productLines, canViewCosts) : UNTRACKED, variants };
}

export type TReplenishmentInput = {
	saldo: number;
	consumption: TConsumption;
	/** `Σ δ·índiceDoDia` das movimentações desde o início do período (ver `resolveAverageBalance`). */
	weightedDeltaSum: number;
	/** Saídas de consumo desde o início do período. */
	outflow: number;
	/** Dias do início do período até hoje. */
	dayCount: number;
	leadTime: { prazoDias: number; origem: "COMPRAS" | "PADRAO" };
	lastEntry: number | null;
	lastOutflow: number | null;
	insertedAt: number;
	now: number;
};

/** Cobertura, giro, ponto de pedido e dias parado de um item rastreado. */
export function resolveExportReplenishment(input: TReplenishmentInput): TProductExportReplenishment {
	const averageBalance = resolveAverageBalance({ finalBalance: input.saldo, weightedDeltaSum: input.weightedDeltaSum, dayCount: input.dayCount });
	const reorder = resolveReorderPoint({
		dailyConsumption: input.consumption.consumoMedioDia,
		dailyStdDev: input.consumption.desvioPadrao,
		leadTimeDays: input.leadTime.prazoDias,
		balance: input.saldo,
	});
	return {
		consumoMedioDia: input.consumption.consumoMedioDia,
		coberturaDias: resolveCoverageDays(input.saldo, input.consumption.consumoMedioDia),
		giro: resolveTurnover(input.outflow, averageBalance),
		prazoReposicaoDias: input.leadTime.prazoDias,
		prazoReposicaoOrigem: input.leadTime.origem,
		estoqueSeguranca: reorder.estoqueSeguranca,
		pontoPedido: reorder.pontoPedido,
		sugestao: reorder.sugestao,
		abaixoPontoPedido: reorder.abaixoPontoPedido,
		dataUltimaEntrada: input.lastEntry != null ? new Date(input.lastEntry) : null,
		dataUltimaSaida: input.lastOutflow != null ? new Date(input.lastOutflow) : null,
		diasSemSaida: Math.max(0, Math.floor((input.now - (input.lastOutflow ?? input.insertedAt)) / DAY_MS)),
	};
}

export type TLotSummaryRow = {
	lotesAtivos: number;
	proximaValidade: number | null;
	quantidadeVencendo30Dias: number;
	quantidadeVencida: number;
};

/** Resumo de lotes de um item ou da soma dos itens de um produto. */
export function summarizeExportLots(rows: TLotSummaryRow[], now: number): TProductExportLots {
	const next = rows.reduce<number | null>((min, row) => (row.proximaValidade != null && (min == null || row.proximaValidade < min) ? row.proximaValidade : min), null);
	return {
		lotesAtivos: rows.reduce((sum, row) => sum + row.lotesAtivos, 0),
		proximaValidade: next != null ? new Date(next) : null,
		diasAteValidade: next != null ? Math.ceil((next - now) / DAY_MS) : null,
		quantidadeVencendo30Dias: rows.reduce((sum, row) => sum + row.quantidadeVencendo30Dias, 0),
		quantidadeVencida: rows.reduce((sum, row) => sum + row.quantidadeVencida, 0),
	};
}
