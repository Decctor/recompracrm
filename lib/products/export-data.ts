import { localDayKey } from "@/lib/operation-timezone";
import type {
	TProductExportEntry,
	TProductExportFiscalProfile,
	TProductExportPermissions,
	TProductExportSalesStats,
	TProductExportVariant,
} from "@/lib/products/export-fields";
import { resolveProductExportSources } from "@/lib/products/export-fields";
import {
	resolveExportReplenishment,
	resolveProductExportStock,
	skuKey,
	summarizeExportLots,
	type TLotSummaryRow,
} from "@/lib/products/export-metrics";
import { buildProductSalesStatsConditions, queryProductsList, type TGetProductsDefaultInput } from "@/lib/products/list";
import { getProductSalesLines } from "@/lib/products/product-sales-lines";
import { withProductSearch } from "@/lib/products/search";
import { CONSUMPTION_WINDOW_DAYS, resolveConsumption, type TConsumptionLine } from "@/lib/stock/analytics/consumption";
import { listLocalDayKeys, getTrailingPeriod } from "@/lib/stock/analytics/periods";
import { CONSUMPTION_CONDITION, DELTA, epochMs, getAbcRanking, getLeadTimeByProduct, inList, naiveUtc } from "@/lib/stock/analytics/queries";
import { buildStockListQuery, STOCK_INBOUND_MOVEMENT_TYPES, STOCK_OUTBOUND_MOVEMENT_TYPES } from "@/lib/stock/stock-list";
import type { TStockListFilters } from "@/lib/stock/stock-list-filters";
import type { TProductExportScopeEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import { productFiscalProfiles, productStockLots, productStockTransactions, products, sales, suppliers } from "@/services/drizzle/schema";
import { and, eq, inArray, max, min, sql } from "drizzle-orm";

/** Produtos por página da exportação (cada página é uma requisição). */
export const PRODUCT_EXPORT_PAGE_SIZE = 200;

const DAY_MS = 86_400_000;

const EMPTY_SALES_STATS: TProductExportSalesStats = {
	vendasValorTotal: 0,
	vendasQtdeTotal: 0,
	vendasCustoTotal: 0,
	dataPrimeiraVenda: null,
	dataUltimaVenda: null,
};

type TProductExportPageParams = {
	scope: TProductExportScopeEnum;
	input: TGetProductsDefaultInput;
	stockFilters: TStockListFilters;
	/** Já normalizados contra as permissões. */
	fieldKeys: string[];
	organizationId: string;
	permissions: TProductExportPermissions;
};

/**
 * Uma página da exportação de produtos. O recorte e a ordem são os da aba de origem (a listagem de
 * produtos ou a de estoque); depois do cadastro, só as partes que os campos escolhidos pedem são
 * calculadas, todas por item de estoque (produto sem variante ou variante) e somadas no produto.
 */
export async function getProductExportPage({ scope, input, stockFilters, fieldKeys, organizationId, permissions }: TProductExportPageParams) {
	const sources = resolveProductExportSources(fieldKeys);
	const now = new Date();

	const page =
		scope === "ESTOQUE"
			? await selectStockPage({ input, stockFilters, organizationId, permissions })
			: await selectProductsPage({ input, organizationId, permissions });
	const ids = page.ids;
	if (ids.length === 0)
		return {
			products: [] as TProductExportEntry[],
			totalMatched: page.totalMatched,
			totalPages: Math.ceil(page.totalMatched / PRODUCT_EXPORT_PAGE_SIZE),
		};

	const hydrated = await db.query.products.findMany({
		where: and(eq(products.organizacaoId, organizationId), inArray(products.id, ids)),
		columns: {
			id: true,
			codigo: true,
			nome: true,
			codigoBarras: true,
			descricao: true,
			grupo: true,
			tipo: true,
			unidade: true,
			ativo: true,
			vendavel: true,
			precoVenda: true,
			precoCusto: true,
			quantidade: true,
			rastreamentoEstoqueAtivo: true,
			ncm: true,
			fornecedorPrincipalId: true,
			dataInsercao: true,
			dataAtualizacao: true,
			dataUltimaSincronizacao: true,
		},
		with: {
			variantes: {
				where: (fields, { eq }) => eq(fields.organizacaoId, organizationId),
				orderBy: (fields, { asc }) => [asc(fields.nome), asc(fields.id)],
				columns: {
					id: true,
					nome: true,
					codigo: true,
					codigoBarras: true,
					precoVenda: true,
					precoCusto: true,
					quantidade: true,
					ativo: true,
					rastreamentoEstoqueAtivo: true,
				},
			},
		},
	});

	// Saldo é do cadastro (sem consulta extra) e alimenta a reposição mesmo quando não é exportado.
	const stockByProductId = new Map(hydrated.map((product) => [product.id, resolveProductExportStock(product, permissions.custos)]));

	const period = {
		after: input.statsPeriodAfter ?? getTrailingPeriod(CONSUMPTION_WINDOW_DAYS, now).after,
		before: input.statsPeriodBefore ?? now,
	};
	const [salesStats, abcByProductId, movement, replenishment, lots, fiscalProfiles, supplierNames] = await Promise.all([
		// Na aba Produtos o produto já vem com as estatísticas da listagem: por item, só se há variantes.
		sources.has("VENDAS") && (scope === "ESTOQUE" || hydrated.some((product) => product.variantes.length > 0))
			? getSkuSalesStats({ input, organizationId, productIds: ids, canViewCosts: permissions.custos })
			: null,
		sources.has("VENDAS") && scope === "ESTOQUE"
			? getAbcRanking({
					organizationId,
					after: input.statsPeriodAfter ?? new Date(0),
					before: input.statsPeriodBefore ?? now,
					metric: "FATURAMENTO",
				}).then((ranking) => new Map([...ranking.byProductId].map(([produtoId, item]) => [produtoId, item.classe])))
			: null,
		(sources.has("MOVIMENTACAO") || sources.has("REPOSICAO")) && permissions.estoque
			? getSkuMovement({ organizationId, productIds: ids, after: period.after, before: period.before, now })
			: null,
		sources.has("REPOSICAO") && permissions.estoque ? getSkuReplenishmentInputs({ organizationId, productIds: ids, now }) : null,
		sources.has("LOTES") && permissions.estoque ? getSkuLots({ organizationId, productIds: ids, now }) : null,
		sources.has("FISCAL") && permissions.fiscal ? getFiscalProfiles({ organizationId, productIds: ids }) : null,
		sources.has("FORNECEDOR") && permissions.fornecedores
			? getSupplierNames(hydrated.map((product) => product.fornecedorPrincipalId).filter((id): id is string => !!id))
			: null,
	]);

	const byId = new Map(hydrated.map((product) => [product.id, product]));
	const entries = ids.flatMap((id): TProductExportEntry[] => {
		const product = byId.get(id);
		if (!product) return [];
		const stock = stockByProductId.get(id)!;
		const insertedAt = product.dataInsercao.getTime();
		const productSku = { produtoId: id, produtoVarianteId: undefined };

		const replenishmentOf = (key: { produtoId: string; produtoVarianteId?: string }, saldo: number | null) => {
			if (!replenishment || !movement) return undefined;
			if (saldo == null) return null;
			const lookup = key.produtoVarianteId ? skuKey(key.produtoId, key.produtoVarianteId) : null;
			const moved = lookup ? movement.bySku.get(lookup) : movement.byProduct.get(key.produtoId);
			const times = lookup ? replenishment.timesBySku.get(lookup) : replenishment.timesByProduct.get(key.produtoId);
			return resolveExportReplenishment({
				saldo,
				consumption:
					(lookup ? replenishment.consumptionBySku.get(lookup) : replenishment.consumptionByProduct.get(key.produtoId)) ?? replenishment.emptyConsumption,
				weightedDeltaSum: moved?.variacaoPonderada ?? 0,
				outflow: moved?.consumo ?? 0,
				dayCount: movement.giroDayCount,
				leadTime: replenishment.leadTimes.get(key.produtoId),
				lastEntry: times?.ultimaEntrada ?? null,
				lastOutflow: times?.ultimaSaida ?? null,
				insertedAt,
				now: now.getTime(),
			});
		};
		const movementOf = (key: { produtoId: string; produtoVarianteId?: string }, tracked: boolean) => {
			if (!movement || !sources.has("MOVIMENTACAO")) return undefined;
			if (!tracked) return null;
			const moved = key.produtoVarianteId ? movement.bySku.get(skuKey(key.produtoId, key.produtoVarianteId)) : movement.byProduct.get(key.produtoId);
			return { entradas: moved?.entradas ?? 0, saidas: moved?.saidas ?? 0 };
		};
		const lotsOf = (key: { produtoId: string; produtoVarianteId?: string }, tracked: boolean) => {
			if (!lots) return undefined;
			if (!tracked) return null;
			const rows = key.produtoVarianteId
				? (lots.bySku.get(skuKey(key.produtoId, key.produtoVarianteId)) ?? [])
				: (lots.byProduct.get(key.produtoId) ?? []);
			return summarizeExportLots(rows, now.getTime());
		};
		const salesOf = (key: { produtoId: string; produtoVarianteId?: string }): TProductExportSalesStats | undefined => {
			if (!sources.has("VENDAS")) return undefined;
			if (key.produtoVarianteId) return salesStats?.bySku.get(skuKey(key.produtoId, key.produtoVarianteId)) ?? EMPTY_SALES_STATS;
			// Na aba Produtos, o produto usa as estatísticas da própria listagem (com a curva ABC do conjunto filtrado).
			const listed = page.stats?.get(key.produtoId);
			if (listed) return listed;
			return { ...(salesStats?.byProduct.get(key.produtoId) ?? EMPTY_SALES_STATS), curvaABC: abcByProductId?.get(key.produtoId) ?? null };
		};
		const baseProfile = fiscalProfiles?.get(skuKey(id, null)) ?? null;

		const variantes = product.variantes.map((variant): TProductExportVariant => {
			const key = { produtoId: id, produtoVarianteId: variant.id };
			const variantStock = stock.variants.get(variant.id)!;
			const tracked = variantStock.saldo != null;
			return {
				id: variant.id,
				nome: variant.nome,
				codigo: variant.codigo,
				codigoBarras: variant.codigoBarras,
				precoVenda: variant.precoVenda,
				...(permissions.custos ? { precoCusto: variant.precoCusto } : {}),
				quantidade: variant.quantidade,
				ativo: variant.ativo,
				rastreamentoEstoqueAtivo: variant.rastreamentoEstoqueAtivo,
				...optional("estatisticas", salesOf(key)),
				...(sources.has("ESTOQUE") ? { estoque: variantStock } : {}),
				...optional("movimentacao", movementOf(key, tracked)),
				...optional("reposicao", replenishmentOf(key, variantStock.saldo)),
				...optional("lotes", lotsOf(key, tracked)),
				...(fiscalProfiles ? { perfilFiscal: fiscalProfiles.get(skuKey(id, variant.id)) ?? baseProfile } : {}),
			};
		});

		const tracked = stock.product.saldo != null;
		return [
			{
				id,
				codigo: product.codigo,
				nome: product.nome,
				codigoBarras: product.codigoBarras,
				descricao: product.descricao,
				grupo: product.grupo,
				tipo: product.tipo,
				unidade: product.unidade,
				ativo: product.ativo,
				vendavel: product.vendavel,
				precoVenda: product.precoVenda,
				...(permissions.custos ? { precoCusto: product.precoCusto } : {}),
				quantidade: product.quantidade,
				rastreamentoEstoqueAtivo: product.rastreamentoEstoqueAtivo,
				...(fiscalProfiles ? { ncm: product.ncm, perfilFiscal: baseProfile } : {}),
				...(supplierNames
					? {
							fornecedorPrincipal: product.fornecedorPrincipalId
								? { id: product.fornecedorPrincipalId, nome: supplierNames.get(product.fornecedorPrincipalId) ?? null }
								: null,
						}
					: {}),
				dataInsercao: product.dataInsercao,
				dataAtualizacao: product.dataAtualizacao,
				dataUltimaSincronizacao: product.dataUltimaSincronizacao,
				...optional("estatisticas", salesOf(productSku)),
				...(sources.has("ESTOQUE") ? { estoque: stock.product } : {}),
				...optional("movimentacao", movementOf(productSku, tracked)),
				...optional("reposicao", replenishmentOf(productSku, stock.product.saldo)),
				...optional("lotes", lotsOf(productSku, tracked)),
				variantes,
			},
		];
	});

	return { products: entries, totalMatched: page.totalMatched, totalPages: Math.ceil(page.totalMatched / PRODUCT_EXPORT_PAGE_SIZE) };
}

/** Parte não pedida não vira chave (nem `undefined`): a planilha distingue "não pedido" de "não se aplica". */
function optional<TKey extends string, TValue>(key: TKey, value: TValue | undefined) {
	return (value === undefined ? {} : { [key]: value }) as { [K in TKey]?: TValue };
}

// ---------------------------------------------------------------------------------------------
// Recorte da página
// ---------------------------------------------------------------------------------------------

async function selectProductsPage({
	input,
	organizationId,
	permissions,
}: {
	input: TGetProductsDefaultInput;
	organizationId: string;
	permissions: TProductExportPermissions;
}) {
	const result = await withProductSearch(db, input.search, (database) =>
		queryProductsList({ input, userOrgId: organizationId, pageSize: PRODUCT_EXPORT_PAGE_SIZE, canViewCosts: permissions.custos }, database),
	);
	const listed = result.data.default;
	return {
		ids: listed.products.map((product) => product.id),
		totalMatched: listed.productsMatched,
		stats: new Map<string, TProductExportSalesStats>(
			listed.products.map((product) => [product.id, { ...product.estatisticas, curvaABC: product.estatisticas.curvaABC as "A" | "B" | "C" }]),
		),
	};
}

async function selectStockPage({
	input,
	stockFilters,
	organizationId,
	permissions,
}: {
	input: TGetProductsDefaultInput;
	stockFilters: TStockListFilters;
	organizationId: string;
	permissions: TProductExportPermissions;
}) {
	return withProductSearch(db, input.search, async (database) => {
		const query = buildStockListQuery({ input, stockFilters, userOrgId: organizationId, canViewCost: permissions.custos }, database);
		const skip = PRODUCT_EXPORT_PAGE_SIZE * (input.page - 1);
		const rows = await database
			.select({ id: products.id, total: sql<number>`count(*) over ()` })
			.from(products)
			.leftJoin(query.variantStock, eq(query.variantStock.produtoId, products.id))
			.where(query.where)
			.orderBy(...query.orderBy)
			.offset(skip)
			.limit(PRODUCT_EXPORT_PAGE_SIZE);
		let totalMatched = rows.length > 0 ? Number(rows[0].total) : 0;
		// Página além do fim não traz o total na janela: só nesse caso conta à parte.
		if (rows.length === 0 && skip > 0) {
			const [counted] = await database
				.select({ count: sql<number>`count(*)` })
				.from(products)
				.leftJoin(query.variantStock, eq(query.variantStock.produtoId, products.id))
				.where(query.where);
			totalMatched = Number(counted?.count ?? 0);
		}
		return { ids: rows.map((row) => row.id), totalMatched, stats: null };
	});
}

// ---------------------------------------------------------------------------------------------
// Vendas por item
// ---------------------------------------------------------------------------------------------

async function getSkuSalesStats({
	input,
	organizationId,
	productIds,
	canViewCosts,
}: {
	input: TGetProductsDefaultInput;
	organizationId: string;
	productIds: string[];
	canViewCosts: boolean;
}) {
	const conditions = buildProductSalesStatsConditions(input, organizationId);
	const lines = getProductSalesLines({ organizationId, salesScope: input.statsPeriodAfter ? and(...conditions) : undefined });
	const rows = await db
		.select({
			produtoId: lines.produtoId,
			produtoVarianteId: lines.produtoVarianteId,
			valor: sql<number>`sum(${lines.valorVendaTotalLiquido})`,
			quantidade: sql<number>`sum(${lines.quantidade})`,
			custo: sql<number>`sum(${lines.valorCustoTotal})`,
			primeiraVenda: min(sales.dataVenda),
			ultimaVenda: max(sales.dataVenda),
		})
		.from(lines)
		.innerJoin(sales, and(eq(sales.id, lines.vendaId), ...conditions))
		.where(and(eq(lines.organizacaoId, organizationId), inArray(lines.produtoId, productIds)))
		.groupBy(lines.produtoId, lines.produtoVarianteId);

	type TAccumulator = { valor: number; quantidade: number; custo: number; primeira: Date | null; ultima: Date | null };
	const add = (target: TAccumulator, row: (typeof rows)[number]) => {
		target.valor += Number(row.valor) || 0;
		target.quantidade += Number(row.quantidade) || 0;
		target.custo += Number(row.custo) || 0;
		if (row.primeiraVenda && (!target.primeira || row.primeiraVenda < target.primeira)) target.primeira = row.primeiraVenda;
		if (row.ultimaVenda && (!target.ultima || row.ultimaVenda > target.ultima)) target.ultima = row.ultimaVenda;
	};
	const empty = (): TAccumulator => ({ valor: 0, quantidade: 0, custo: 0, primeira: null, ultima: null });
	const bySku = new Map<string, TAccumulator>();
	const byProduct = new Map<string, TAccumulator>();
	for (const row of rows) {
		const sku = skuKey(row.produtoId, row.produtoVarianteId);
		add(bySku.get(sku) ?? bySku.set(sku, empty()).get(sku)!, row);
		add(byProduct.get(row.produtoId) ?? byProduct.set(row.produtoId, empty()).get(row.produtoId)!, row);
	}
	// O custo das vendas segue o custo do cadastro: some para quem não o vê.
	const toStats = (value: TAccumulator): TProductExportSalesStats => ({
		vendasValorTotal: value.valor,
		vendasQtdeTotal: value.quantidade,
		vendasCustoTotal: canViewCosts ? value.custo : null,
		dataPrimeiraVenda: value.primeira,
		dataUltimaVenda: value.ultima,
	});
	return {
		bySku: new Map([...bySku].map(([key, value]) => [key, toStats(value)])),
		byProduct: new Map([...byProduct].map(([key, value]) => [key, toStats(value)])),
	};
}

// ---------------------------------------------------------------------------------------------
// Livro-razão por item
// ---------------------------------------------------------------------------------------------

type TSkuRow = { produtoId: string; produtoVarianteId: string | null };

function groupBySkuAndProduct<TRow extends TSkuRow>(rows: TRow[]) {
	const bySku = new Map<string, TRow[]>();
	const byProduct = new Map<string, TRow[]>();
	for (const row of rows) {
		const sku = skuKey(row.produtoId, row.produtoVarianteId);
		bySku.set(sku, [...(bySku.get(sku) ?? []), row]);
		byProduct.set(row.produtoId, [...(byProduct.get(row.produtoId) ?? []), row]);
	}
	return { bySku, byProduct };
}

/**
 * Entradas e saídas no período da tela (mesma regra dos cards da aba Estoque: sinal pelo tipo, o
 * ajuste pela variação de saldo) e, do início do período até hoje, `Σ δ·dia` e o consumo, para o giro.
 */
async function getSkuMovement({
	organizationId,
	productIds,
	after,
	before,
	now,
}: {
	organizationId: string;
	productIds: string[];
	after: Date;
	before: Date;
	now: Date;
}) {
	const days = listLocalDayKeys(after, now);
	const cardDelta = sql`(case
		when t.tipo in (${inList([...STOCK_INBOUND_MOVEMENT_TYPES])}) then t.quantidade
		when t.tipo in (${inList([...STOCK_OUTBOUND_MOVEMENT_TYPES])}) then -t.quantidade
		else coalesce(t.saldo_posterior - t.saldo_anterior, 0)
	end)`;
	type TMovementRow = TSkuRow & { entradas: number; saidas: number; variacaoPonderada: number; consumo: number };
	const rows = await db.execute<TMovementRow>(sql`
		select
			t.produto_id as "produtoId",
			t.produto_variante_id as "produtoVarianteId",
			coalesce(sum(greatest(${cardDelta}, 0)) filter (where t.data_movimentacao <= ${naiveUtc(before)}), 0)::float8 as "entradas",
			coalesce(sum(greatest(-${cardDelta}, 0)) filter (where t.data_movimentacao <= ${naiveUtc(before)}), 0)::float8 as "saidas",
			coalesce(sum(${DELTA} * (${localDayKey(sql`t.data_movimentacao`)}::date - ${days[0]}::date)), 0)::float8 as "variacaoPonderada",
			coalesce(sum(case when ${CONSUMPTION_CONDITION} then t.quantidade else 0 end), 0)::float8 as "consumo"
		from ${productStockTransactions} t
		where t.organizacao_id = ${organizationId}
			and t.produto_id in (${inList(productIds)})
			and t.data_movimentacao >= ${naiveUtc(after)}
		group by 1, 2
	`);
	const sum = (list: TMovementRow[]) => ({
		entradas: list.reduce((total, row) => total + row.entradas, 0),
		saidas: list.reduce((total, row) => total + row.saidas, 0),
		variacaoPonderada: list.reduce((total, row) => total + row.variacaoPonderada, 0),
		consumo: list.reduce((total, row) => total + row.consumo, 0),
	});
	const grouped = groupBySkuAndProduct([...rows]);
	return {
		giroDayCount: days.length,
		bySku: new Map([...grouped.bySku].map(([key, list]) => [key, sum(list)])),
		byProduct: new Map([...grouped.byProduct].map(([key, list]) => [key, sum(list)])),
	};
}

/** Consumo dos últimos 30 dias, prazo de reposição e datas da última entrada e saída. */
async function getSkuReplenishmentInputs({ organizationId, productIds, now }: { organizationId: string; productIds: string[]; now: Date }) {
	const window = getTrailingPeriod(CONSUMPTION_WINDOW_DAYS, now);
	const days = listLocalDayKeys(window.after, window.before).slice(-CONSUMPTION_WINDOW_DAYS);
	const [consumptionRows, timeRows, leadTimes] = await Promise.all([
		// Uma linha por item de venda (as baixas FEFO do mesmo item somadas) ou baixa avulsa.
		db.execute<TSkuRow & { dia: string; quantidade: number }>(sql`
			select
				t.produto_id as "produtoId",
				t.produto_variante_id as "produtoVarianteId",
				min(${localDayKey(sql`t.data_movimentacao`)}) as "dia",
				sum(t.quantidade)::float8 as "quantidade"
			from ${productStockTransactions} t
			where t.organizacao_id = ${organizationId}
				and t.produto_id in (${inList(productIds)})
				and ${CONSUMPTION_CONDITION}
				and t.data_movimentacao > ${naiveUtc(window.after)}
				and t.data_movimentacao <= ${naiveUtc(window.before)}
			group by t.produto_id, t.produto_variante_id, coalesce(t.venda_item_id, t.id)
		`),
		db.execute<TSkuRow & { ultimaSaida: number | null; ultimaEntrada: number | null }>(sql`
			select
				t.produto_id as "produtoId",
				t.produto_variante_id as "produtoVarianteId",
				${epochMs(sql`max(t.data_movimentacao) filter (where ${CONSUMPTION_CONDITION})`)} as "ultimaSaida",
				${epochMs(sql`max(t.data_movimentacao) filter (where t.tipo in (${inList([...STOCK_INBOUND_MOVEMENT_TYPES])}))`)} as "ultimaEntrada"
			from ${productStockTransactions} t
			where t.organizacao_id = ${organizationId}
				and t.produto_id in (${inList(productIds)})
			group by 1, 2
		`),
		getLeadTimeByProduct({ organizationId, productIds }),
	]);

	const consumptionOf = (list: { dia: string; quantidade: number }[]) =>
		resolveConsumption({ lines: list.map((row): TConsumptionLine => ({ dia: row.dia, quantidade: row.quantidade })), days });
	const consumption = groupBySkuAndProduct([...consumptionRows]);
	const latest = (list: { ultimaSaida: number | null; ultimaEntrada: number | null }[]) => ({
		ultimaSaida: list.reduce<number | null>(
			(value, row) => (row.ultimaSaida != null && (value == null || row.ultimaSaida > value) ? row.ultimaSaida : value),
			null,
		),
		ultimaEntrada: list.reduce<number | null>(
			(value, row) => (row.ultimaEntrada != null && (value == null || row.ultimaEntrada > value) ? row.ultimaEntrada : value),
			null,
		),
	});
	const times = groupBySkuAndProduct([...timeRows]);
	return {
		consumptionBySku: new Map([...consumption.bySku].map(([key, list]) => [key, consumptionOf(list)])),
		consumptionByProduct: new Map([...consumption.byProduct].map(([key, list]) => [key, consumptionOf(list)])),
		emptyConsumption: resolveConsumption({ lines: [], days }),
		timesBySku: new Map([...times.bySku].map(([key, list]) => [key, latest(list)])),
		timesByProduct: new Map([...times.byProduct].map(([key, list]) => [key, latest(list)])),
		leadTimes,
	};
}

/** Lotes ativos com saldo: quantos ainda valem, a próxima validade, o que vence em 30 dias e o vencido. */
async function getSkuLots({ organizationId, productIds, now }: { organizationId: string; productIds: string[]; now: Date }) {
	const in30Days = new Date(now.getTime() + 30 * DAY_MS);
	const rows = await db.execute<TSkuRow & TLotSummaryRow>(sql`
		select
			l.produto_id as "produtoId",
			l.produto_variante_id as "produtoVarianteId",
			(count(*) filter (where l.data_validade is null or l.data_validade >= ${naiveUtc(now)}))::int as "lotesAtivos",
			${epochMs(sql`min(l.data_validade) filter (where l.data_validade >= ${naiveUtc(now)})`)} as "proximaValidade",
			coalesce(sum(l.quantidade_atual) filter (where l.data_validade >= ${naiveUtc(now)} and l.data_validade < ${naiveUtc(in30Days)}), 0)::float8 as "quantidadeVencendo30Dias",
			coalesce(sum(l.quantidade_atual) filter (where l.data_validade < ${naiveUtc(now)}), 0)::float8 as "quantidadeVencida"
		from ${productStockLots} l
		where l.organizacao_id = ${organizationId}
			and l.produto_id in (${inList(productIds)})
			and l.status = 'ATIVO'
			and l.quantidade_atual > 0
		group by 1, 2
	`);
	return groupBySkuAndProduct([...rows]);
}

// ---------------------------------------------------------------------------------------------
// Fiscal e fornecedor
// ---------------------------------------------------------------------------------------------

async function getFiscalProfiles({ organizationId, productIds }: { organizationId: string; productIds: string[] }) {
	const profiles = await db.query.productFiscalProfiles.findMany({
		where: and(
			eq(productFiscalProfiles.organizacaoId, organizationId),
			eq(productFiscalProfiles.ativo, true),
			inArray(productFiscalProfiles.produtoId, productIds),
		),
		columns: {
			produtoId: true,
			produtoVarianteId: true,
			ncm: true,
			exTipi: true,
			cest: true,
			cfopPadrao: true,
			origemMercadoria: true,
			unidadeComercial: true,
			codigoBeneficioFiscal: true,
		},
		with: { grupoTributario: { columns: { nome: true } } },
	});
	// Um perfil ativo por produto/variante (índice único).
	return new Map(
		profiles.map((profile): [string, TProductExportFiscalProfile] => [
			skuKey(profile.produtoId, profile.produtoVarianteId),
			{
				ncm: profile.ncm,
				exTipi: profile.exTipi,
				cest: profile.cest,
				cfopPadrao: profile.cfopPadrao,
				origemMercadoria: profile.origemMercadoria,
				unidadeComercial: profile.unidadeComercial,
				codigoBeneficioFiscal: profile.codigoBeneficioFiscal,
				grupoTributario: profile.grupoTributario?.nome ?? null,
			},
		]),
	);
}

async function getSupplierNames(ids: string[]) {
	const unique = [...new Set(ids)];
	if (unique.length === 0) return new Map<string, string>();
	const rows = await db.select({ id: suppliers.id, nome: suppliers.nome }).from(suppliers).where(inArray(suppliers.id, unique));
	return new Map(rows.map((row) => [row.id, row.nome]));
}
