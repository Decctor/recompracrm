import { maskCost } from "@/lib/permissions/sensitive-data";
import { buildProductSearch, withProductSearch, type ProductSearchDatabase } from "@/lib/products/search";
import type { TStockMovementDirectionEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import { productStockTransactions, productVariants, products } from "@/services/drizzle/schema";
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { STOCK_MOVEMENT_NATURES_BY_DIRECTION } from "./movement-natures";
import { stockEntityKey, type TStockEntityKey } from "./stock-entity-key";

/**
 * Itens que o fluxo "Nova movimentação" oferece: produtos ativos com saldo rastreado, no próprio
 * produto ou em alguma variante ativa. Cada produto vem com as variantes rastreadas; o saldo e o
 * custo são só para exibição (o servidor relê e trava ao lançar).
 */
// A subconsulta usa alias próprio e colunas escritas à mão: dentro de `db.query.products`, o drizzle
// reescreve toda coluna interpolada com o alias da consulta externa ("products"), inclusive as de
// `productVariants`, e a subconsulta passaria a comparar o produto com ele mesmo.
const TRACKED_PRODUCT_SQL = sql`(${products.rastreamentoEstoqueAtivo} = true OR EXISTS (
	SELECT 1 FROM ${productVariants} tracked_variant
	WHERE tracked_variant.produto_id = ${products.id} AND tracked_variant.ativo = true AND tracked_variant.rastreamento_estoque_ativo = true
))`;

const ITEM_COLUMNS = {
	id: true,
	nome: true,
	codigo: true,
	grupo: true,
	unidade: true,
	imagemCapaUrl: true,
	quantidade: true,
	precoCusto: true,
	rastreamentoEstoqueAtivo: true,
} as const;

const VARIANT_COLUMNS = {
	id: true,
	nome: true,
	codigo: true,
	imagemCapaUrl: true,
	quantidade: true,
	precoCusto: true,
} as const;

async function findItems(
	database: ProductSearchDatabase,
	{ where, orderBy, limit, offset }: { where: SQL; orderBy?: SQL[]; limit?: number; offset?: number },
) {
	return database.query.products.findMany({
		where,
		columns: ITEM_COLUMNS,
		with: {
			variantes: {
				where: (variant, { and, eq }) => and(eq(variant.ativo, true), eq(variant.rastreamentoEstoqueAtivo, true)),
				columns: VARIANT_COLUMNS,
				orderBy: (variant, { asc }) => asc(variant.nome),
			},
		},
		orderBy,
		limit,
		offset,
	});
}

type TRawItem = Awaited<ReturnType<typeof findItems>>[number];

function toMovementItem(item: TRawItem, canViewCost: boolean) {
	return {
		id: item.id,
		nome: item.nome,
		codigo: item.codigo,
		grupo: item.grupo,
		unidade: item.unidade,
		imagemCapaUrl: item.imagemCapaUrl,
		rastreamentoEstoqueAtivo: !!item.rastreamentoEstoqueAtivo,
		quantidade: item.quantidade ?? 0,
		precoCusto: maskCost(item.precoCusto, canViewCost),
		variantes: item.variantes.map((variant) => ({
			id: variant.id,
			nome: variant.nome,
			codigo: variant.codigo,
			imagemCapaUrl: variant.imagemCapaUrl,
			quantidade: variant.quantidade ?? 0,
			precoCusto: maskCost(variant.precoCusto, canViewCost),
		})),
	};
}
export type TStockMovementItem = ReturnType<typeof toMovementItem>;

export async function listStockMovementItems({
	organizationId,
	search,
	group,
	page,
	pageSize,
	canViewCost,
}: {
	organizationId: string;
	search: string[];
	group: string | null;
	page: number;
	pageSize: number;
	canViewCost: boolean;
}) {
	return withProductSearch(db, search, async (database) => {
		const baseConditions: SQL[] = [eq(products.organizacaoId, organizationId), sql`COALESCE(${products.ativo}, true) = true`, TRACKED_PRODUCT_SQL];
		const searchQuery = buildProductSearch(search, products);
		const conditions = [...baseConditions];
		if (searchQuery.condition) conditions.push(searchQuery.condition);
		if (group) conditions.push(eq(products.grupo, group));

		const [totalResult, groupsResult, itemsResult] = await Promise.all([
			database
				.select({ total: count(products.id) })
				.from(products)
				.where(and(...conditions)),
			// Grupos de todos os itens rastreados (sem a busca): os chips não mudam enquanto se digita.
			database
				.selectDistinct({ grupo: products.grupo })
				.from(products)
				.where(and(...baseConditions))
				.orderBy(asc(products.grupo)),
			findItems(database, {
				where: and(...conditions) as SQL,
				orderBy: [...(search.length ? [desc(searchQuery.relevance)] : []), asc(products.nome), asc(products.id)],
				limit: pageSize,
				offset: (page - 1) * pageSize,
			}),
		]);
		const itemsMatched = Number(totalResult[0]?.total ?? 0);
		return {
			items: itemsResult.map((item) => toMovementItem(item, canViewCost)),
			itemsMatched,
			totalPages: Math.max(1, Math.ceil(itemsMatched / pageSize)),
			grupos: groupsResult.map((row) => row.grupo).filter(Boolean),
		};
	});
}

/** Os itens pedidos, na ordem pedida (sugestões e produto vindo da página do produto). */
export async function getStockMovementItemsByIds({
	organizationId,
	ids,
	canViewCost,
}: {
	organizationId: string;
	ids: string[];
	canViewCost: boolean;
}) {
	if (ids.length === 0) return [];
	const rows = await findItems(db, {
		where: and(eq(products.organizacaoId, organizationId), inArray(products.id, ids), TRACKED_PRODUCT_SQL) as SQL,
	});
	const byId = new Map(rows.map((row) => [row.id, row]));
	return ids.flatMap((id) => {
		const row = byId.get(id);
		return row ? [toMovementItem(row, canViewCost)] : [];
	});
}

const FREQUENT_WINDOW_DAYS = 30;
const FREQUENT_LIMIT = 24;

/**
 * Atalhos da etapa de itens, por direção: os produtos mais lançados à mão nos últimos 30 dias e a
 * última movimentação feita pelo fluxo (os itens dela, para "Repetir última").
 */
export async function getStockMovementSuggestions({
	organizationId,
	direction,
	canViewCost,
}: {
	organizationId: string;
	direction: TStockMovementDirectionEnum;
	canViewCost: boolean;
}) {
	const natures = STOCK_MOVEMENT_NATURES_BY_DIRECTION[direction];
	const since = new Date(Date.now() - FREQUENT_WINDOW_DAYS * 86_400_000);
	const manualInDirection = and(
		eq(productStockTransactions.organizacaoId, organizationId),
		eq(productStockTransactions.origem, "MANUAL"),
		inArray(productStockTransactions.natureza, natures),
	);

	const [frequentRows, lastGroupRows, natureRows] = await Promise.all([
		db
			.select({
				produtoId: productStockTransactions.produtoId,
				total: sql<number>`count(distinct coalesce(${productStockTransactions.grupoId}, ${productStockTransactions.id}))`,
			})
			.from(productStockTransactions)
			.where(and(manualInDirection, gte(productStockTransactions.dataInsercao, since)))
			.groupBy(productStockTransactions.produtoId)
			.orderBy(desc(sql`2`))
			.limit(FREQUENT_LIMIT),
		db
			.select({
				grupoId: productStockTransactions.grupoId,
				ultima: sql<number>`(extract(epoch from max(${productStockTransactions.dataInsercao})) * 1000)::float8`,
			})
			.from(productStockTransactions)
			.where(and(manualInDirection, isNotNull(productStockTransactions.grupoId)))
			.groupBy(productStockTransactions.grupoId)
			.orderBy(desc(sql`2`))
			.limit(1),
		// Motivo mais usado no período: vira o motivo geral pré-selecionado da etapa de quantidades.
		db
			.select({
				natureza: productStockTransactions.natureza,
				total: sql<number>`count(distinct coalesce(${productStockTransactions.grupoId}, ${productStockTransactions.id}))`,
			})
			.from(productStockTransactions)
			.where(and(manualInDirection, gte(productStockTransactions.dataInsercao, since)))
			.groupBy(productStockTransactions.natureza)
			.orderBy(desc(sql`2`))
			.limit(1),
	]);

	const lastGroupId = lastGroupRows[0]?.grupoId ?? null;
	const lastGroupLines = lastGroupId
		? await db
				.selectDistinct({
					produtoId: productStockTransactions.produtoId,
					produtoVarianteId: productStockTransactions.produtoVarianteId,
					natureza: productStockTransactions.natureza,
					dataMovimentacao: productStockTransactions.dataMovimentacao,
				})
				.from(productStockTransactions)
				.where(and(eq(productStockTransactions.organizacaoId, organizationId), eq(productStockTransactions.grupoId, lastGroupId)))
		: [];

	const frequentIds = frequentRows.map((row) => row.produtoId);
	const lastIds = [...new Set(lastGroupLines.map((line) => line.produtoId))];
	const items = await getStockMovementItemsByIds({ organizationId, ids: [...new Set([...frequentIds, ...lastIds])], canViewCost });
	const itemsById = new Map(items.map((item) => [item.id, item]));

	return {
		naturezaFrequente: natureRows[0]?.natureza ?? null,
		frequentes: frequentIds.flatMap((id) => {
			const item = itemsById.get(id);
			return item ? [item] : [];
		}),
		ultima:
			lastGroupId && lastGroupLines.length > 0
				? {
						grupoId: lastGroupId,
						dataMovimentacao: lastGroupLines[0].dataMovimentacao,
						itens: dedupeEntities(lastGroupLines).flatMap((line) => {
							const item = itemsById.get(line.produtoId);
							if (!item) return [];
							if (line.produtoVarianteId && !item.variantes.some((variant) => variant.id === line.produtoVarianteId)) return [];
							return [{ item, produtoVarianteId: line.produtoVarianteId, natureza: line.natureza }];
						}),
					}
				: null,
	};
}

// As linhas por lote do mesmo item viram um item só.
function dedupeEntities<T extends { produtoId: string; produtoVarianteId: string | null }>(lines: T[]) {
	const seen = new Set<string>();
	return lines.filter((line) => {
		const key = `${line.produtoId}:${line.produtoVarianteId ?? ""}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

// ---------------------------------------------------------------------------------------------
// Contexto por item (etapa de quantidades)
// ---------------------------------------------------------------------------------------------

const SALE_DEDUCTION_WINDOW_DAYS = 30;

/**
 * O que a etapa de quantidades precisa saber de cada item escolhido: saldo atual e na data, a
 * última recontagem (limite do retroativo), se o PDV já baixa o item (aviso de baixa em dobro) e
 * os lotes ativos, em ordem FEFO.
 */
export async function getStockMovementItemsContext({
	organizationId,
	entities,
	movementDate,
	canViewCost,
}: {
	organizationId: string;
	entities: TStockEntityKey[];
	movementDate: Date | null;
	canViewCost: boolean;
}) {
	if (entities.length === 0) return [];
	const productIds = [...new Set(entities.map((entity) => entity.productId))];
	const variantIds = entities.flatMap((entity) => (entity.productVariantId ? [entity.productVariantId] : []));
	const saleWindowStart = new Date(Date.now() - SALE_DEDUCTION_WINDOW_DAYS * 86_400_000);
	const entityKeySql = sql<string>`${productStockTransactions.produtoId} || ':' || coalesce(${productStockTransactions.produtoVarianteId}, '')`;
	const txInProducts = and(eq(productStockTransactions.organizacaoId, organizationId), inArray(productStockTransactions.produtoId, productIds));

	const [productRows, variantRows, adjustmentRows, saleRows, laterRows, lotRows] = await Promise.all([
		db.query.products.findMany({
			where: (fields, { and, eq, inArray }) => and(eq(fields.organizacaoId, organizationId), inArray(fields.id, productIds)),
			columns: { id: true, quantidade: true, precoCusto: true, unidade: true, rastreamentoEstoqueAtivo: true },
		}),
		variantIds.length
			? db.query.productVariants.findMany({
					where: (fields, { and, eq, inArray }) => and(eq(fields.organizacaoId, organizationId), inArray(fields.id, variantIds)),
					columns: { id: true, produtoId: true, quantidade: true, precoCusto: true, rastreamentoEstoqueAtivo: true },
				})
			: Promise.resolve([]),
		db
			// Epoch em ms: a coluna é timestamp sem fuso (UTC ingênuo), e a string crua seria lida no fuso local.
			.select({ key: entityKeySql, data: sql<number>`(extract(epoch from max(${productStockTransactions.dataMovimentacao})) * 1000)::float8` })
			.from(productStockTransactions)
			.where(and(txInProducts, eq(productStockTransactions.tipo, "AJUSTE")))
			.groupBy(entityKeySql),
		db
			.select({ key: entityKeySql })
			.from(productStockTransactions)
			.where(
				and(
					txInProducts,
					eq(productStockTransactions.tipo, "SAIDA"),
					isNotNull(productStockTransactions.vendaId),
					gte(productStockTransactions.dataMovimentacao, saleWindowStart),
				),
			)
			.groupBy(entityKeySql),
		movementDate
			? db
					.select({
						key: entityKeySql,
						delta: sql<number>`sum(coalesce(${productStockTransactions.saldoPosterior}, 0) - coalesce(${productStockTransactions.saldoAnterior}, 0))::float8`,
					})
					.from(productStockTransactions)
					.where(and(txInProducts, gt(productStockTransactions.dataMovimentacao, movementDate)))
					.groupBy(entityKeySql)
			: Promise.resolve([]),
		db.query.productStockLots.findMany({
			where: (fields, { and, eq, gt, inArray }) =>
				and(eq(fields.organizacaoId, organizationId), inArray(fields.produtoId, productIds), eq(fields.status, "ATIVO"), gt(fields.quantidadeAtual, 0)),
			columns: { id: true, produtoId: true, produtoVarianteId: true, codigoLote: true, quantidadeAtual: true, dataValidade: true },
			orderBy: (fields, { asc }) => [sql`${fields.dataValidade} ASC NULLS LAST`, asc(fields.dataInsercao)],
		}),
	]);

	const productsById = new Map(productRows.map((row) => [row.id, row]));
	const variantsById = new Map(variantRows.map((row) => [row.id, row]));
	const adjustmentsByKey = new Map(adjustmentRows.map((row) => [row.key, row.data != null ? new Date(Number(row.data)) : null]));
	const saleKeys = new Set(saleRows.map((row) => row.key));
	const laterByKey = new Map(laterRows.map((row) => [row.key, Number(row.delta ?? 0)]));

	return entities.flatMap((entity) => {
		const product = productsById.get(entity.productId);
		if (!product) return [];
		const variant = entity.productVariantId ? variantsById.get(entity.productVariantId) : null;
		if (entity.productVariantId && (!variant || variant.produtoId !== entity.productId)) return [];
		const key = stockEntityKey(entity);
		const saldoAtual = (variant ? variant.quantidade : product.quantidade) ?? 0;
		const saldoNaData = movementDate ? Math.round((saldoAtual - (laterByKey.get(key) ?? 0)) * 1000) / 1000 : saldoAtual;
		return [
			{
				productId: entity.productId,
				productVariantId: entity.productVariantId,
				rastreamentoEstoqueAtivo: !!(variant ? variant.rastreamentoEstoqueAtivo : product.rastreamentoEstoqueAtivo),
				unidade: product.unidade,
				saldoAtual,
				saldoNaData,
				precoCusto: maskCost((variant ? variant.precoCusto : product.precoCusto) ?? null, canViewCost),
				ultimaRecontagem: adjustmentsByKey.get(key) ?? null,
				baixaPorVenda: saleKeys.has(key),
				lotes: lotRows
					.filter((lot) => lot.produtoId === entity.productId && (lot.produtoVarianteId ?? null) === (entity.productVariantId ?? null))
					.map((lot) => ({ id: lot.id, codigoLote: lot.codigoLote, quantidadeAtual: lot.quantidadeAtual, dataValidade: lot.dataValidade })),
			},
		];
	});
}
export type TStockMovementItemContext = Awaited<ReturnType<typeof getStockMovementItemsContext>>[number];
