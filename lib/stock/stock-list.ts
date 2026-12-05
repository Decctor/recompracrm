import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { maskCost } from "@/lib/permissions/sensitive-data";
import { buildProductFilterConditions, type TGetProductsDefaultInput } from "@/lib/products/list";
import { buildProductSearch, type ProductSearchDatabase } from "@/lib/products/search";
import type { TStockListFilters } from "@/lib/stock/stock-list-filters";
import { productStockLots, productStockTransactions, productVariants, products } from "@/services/drizzle/schema";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, notInArray, or, type SQL, sql } from "drizzle-orm";

export const STOCK_INBOUND_MOVEMENT_TYPES = ["ENTRADA_AQUISICAO", "ENTRADA_DEVOLUCAO", "ENTRADA_PRODUCAO"] as const;
export const STOCK_OUTBOUND_MOVEMENT_TYPES = ["SAIDA", "SAIDA_PRODUCAO", "DESCARTE"] as const;

const DAY_MS = 86_400_000;

type TStockListQueryParams = { input: TGetProductsDefaultInput; stockFilters: TStockListFilters; userOrgId: string; canViewCost: boolean };

/**
 * Recorte e ordem da listagem de estoque, sem buscar nada: os filtros comuns e os próprios do
 * estoque viram `where`, a ordenação da tela vira `orderBy`. A listagem e a exportação da aba
 * Estoque leem o mesmo conjunto, na mesma ordem.
 *
 * Toda consulta que usar `where`, `balanceSql` ou `stockValueSql` precisa do
 * `leftJoin(variantStock, eq(variantStock.produtoId, products.id))`.
 */
export function buildStockListQuery({ input, stockFilters, userOrgId, canViewCost }: TStockListQueryParams, db: ProductSearchDatabase) {
	const now = new Date();

	// Saldo e custo das variantes ativas rastreadas, pré-agregados por produto (um hash join, não um
	// subselect por linha). Variante sem custo próprio usa o custo do produto no valor em estoque.
	const variantStock = db
		.select({
			produtoId: productVariants.produtoId,
			saldo: sql<number>`SUM(COALESCE(${productVariants.quantidade}, 0))`.as("variantes_saldo"),
			valorComCustoProprio: sql<number>`SUM(COALESCE(${productVariants.quantidade}, 0) * ${productVariants.precoCusto})`.as(
				"variantes_valor_custo_proprio",
			),
			saldoSemCustoProprio:
				sql<number>`SUM(CASE WHEN ${productVariants.precoCusto} IS NULL THEN COALESCE(${productVariants.quantidade}, 0) ELSE 0 END)`.as(
					"variantes_saldo_sem_custo",
				),
		})
		.from(productVariants)
		.where(and(eq(productVariants.organizacaoId, userOrgId), eq(productVariants.ativo, true), eq(productVariants.rastreamentoEstoqueAtivo, true)))
		.groupBy(productVariants.produtoId)
		.as("variant_stock");

	const trackedSql = sql`(${products.rastreamentoEstoqueAtivo} = true OR ${variantStock.produtoId} IS NOT NULL)`;
	const ownBalanceSql = sql`(CASE WHEN ${products.rastreamentoEstoqueAtivo} = true THEN COALESCE(${products.quantidade}, 0) ELSE 0 END)`;
	const balanceSql = sql`(CASE WHEN ${trackedSql} THEN ${ownBalanceSql} + COALESCE(${variantStock.saldo}, 0) ELSE NULL END)`;
	const stockValueSql = sql`(CASE WHEN ${trackedSql} THEN ${ownBalanceSql} * COALESCE(${products.precoCusto}, 0) + COALESCE(${variantStock.valorComCustoProprio}, 0) + COALESCE(${variantStock.saldoSemCustoProprio}, 0) * COALESCE(${products.precoCusto}, 0) ELSE NULL END)`;

	// Filtros comuns da listagem de produtos, menos os que dependem do saldo: aqui eles usam o saldo
	// efetivo (variantes incluídas) e só valem para rastreados.
	const conditions: SQL[] = buildProductFilterConditions({ ...input, trackedOnly: false, stockStatus: [] }, userOrgId);

	const tracking = new Set(stockFilters.tracking);
	if (input.trackedOnly) tracking.add("tracked");
	if (tracking.size === 1) conditions.push(tracking.has("tracked") ? trackedSql : sql`NOT ${trackedSql}`);

	if (input.stockStatus.length > 0) {
		const stockStatusConditions: SQL[] = [];
		for (const status of input.stockStatus) {
			if (status === "out") stockStatusConditions.push(sql`${balanceSql} <= 0`);
			else if (status === "low") stockStatusConditions.push(sql`(${balanceSql} > 0 AND ${balanceSql} <= 10)`);
			else if (status === "healthy") stockStatusConditions.push(sql`(${balanceSql} > 10 AND ${balanceSql} <= 50)`);
			else if (status === "overstocked") stockStatusConditions.push(sql`${balanceSql} > 50`);
		}
		if (stockStatusConditions.length > 0) conditions.push(sql`(${sql.join(stockStatusConditions, sql` OR `)})`);
	}

	if (stockFilters.quantityMin != null) conditions.push(sql`${balanceSql} >= ${stockFilters.quantityMin}`);
	if (stockFilters.quantityMax != null) conditions.push(sql`${balanceSql} <= ${stockFilters.quantityMax}`);

	// Faixa de custo revelaria o custo para quem não pode vê-lo: sem a permissão, o filtro não existe.
	if (canViewCost && stockFilters.costMin != null) conditions.push(gte(products.precoCusto, stockFilters.costMin));
	if (canViewCost && stockFilters.costMax != null) conditions.push(lte(products.precoCusto, stockFilters.costMax));

	// Lotes ativos com saldo, por produto (subconsulta não correlacionada: um hash por consulta).
	const lotProductIds = (extra: SQL[]) =>
		db
			.select({ produtoId: productStockLots.produtoId })
			.from(productStockLots)
			.where(
				and(eq(productStockLots.organizacaoId, userOrgId), eq(productStockLots.status, "ATIVO"), gt(productStockLots.quantidadeAtual, 0), ...extra),
			);
	if (stockFilters.lotStatus.length > 0) {
		const in7Days = new Date(now.getTime() + 7 * DAY_MS);
		const in30Days = new Date(now.getTime() + 30 * DAY_MS);
		const lotConditions: SQL[] = [];
		for (const status of stockFilters.lotStatus) {
			if (status === "expired") lotConditions.push(inArray(products.id, lotProductIds([lt(productStockLots.dataValidade, now)])));
			else if (status === "expiring7")
				lotConditions.push(inArray(products.id, lotProductIds([gte(productStockLots.dataValidade, now), lt(productStockLots.dataValidade, in7Days)])));
			else if (status === "expiring30")
				lotConditions.push(inArray(products.id, lotProductIds([gte(productStockLots.dataValidade, now), lt(productStockLots.dataValidade, in30Days)])));
			else if (status === "noActiveLot")
				lotConditions.push(
					sql`(${trackedSql} AND ${notInArray(
						products.id,
						lotProductIds([or(isNull(productStockLots.dataValidade), gte(productStockLots.dataValidade, now)) as SQL]),
					)})`,
				);
		}
		if (lotConditions.length > 0) conditions.push(or(...lotConditions) as SQL);
	}

	// Movimento no período da tela. "Parado" só faz sentido para rastreado: sem livro-razão não há movimento.
	const movementStatus = new Set(stockFilters.movementStatus);
	if (movementStatus.size === 1) {
		const periodConditions: SQL[] = [eq(productStockTransactions.organizacaoId, userOrgId)];
		if (input.statsPeriodAfter) periodConditions.push(gte(productStockTransactions.dataMovimentacao, input.statsPeriodAfter));
		if (input.statsPeriodBefore) periodConditions.push(lte(productStockTransactions.dataMovimentacao, input.statsPeriodBefore));
		const movedProductIds = db
			.select({ produtoId: productStockTransactions.produtoId })
			.from(productStockTransactions)
			.where(and(...periodConditions));
		conditions.push(
			movementStatus.has("moved") ? inArray(products.id, movedProductIds) : sql`(${trackedSql} AND ${notInArray(products.id, movedProductIds)})`,
		);
	}

	// Ordenação. Saldo/custo/valor deixam os não rastreados (NULL) no fim nos dois sentidos.
	const isDesc = input.orderByDirection === "desc";
	const direction = isDesc ? desc : asc;
	const nullsLast = (expression: SQL) => (isDesc ? sql`${expression} DESC NULLS LAST` : sql`${expression} ASC NULLS LAST`);
	const orderByClause = (() => {
		switch (input.orderByField) {
			case "codigo":
				return direction(products.codigo);
			case "grupo":
				return direction(products.grupo);
			case "quantidade":
				return nullsLast(balanceSql);
			case "precoCusto":
				return canViewCost ? nullsLast(sql`${products.precoCusto}`) : asc(products.nome);
			case "valorEstoque":
				return canViewCost ? nullsLast(stockValueSql) : asc(products.nome);
			case "dataInsercao":
				return direction(products.dataInsercao);
			case "dataAtualizacao":
				return direction(products.dataAtualizacao);
			default:
				return direction(products.nome);
		}
	})();

	const where = and(...conditions);
	const orderBy = [...(input.search.length ? [desc(buildProductSearch(input.search, products).relevance)] : []), orderByClause, asc(products.id)];

	return { variantStock, trackedSql, balanceSql, stockValueSql, where, orderBy };
}

/**
 * Visão operacional de estoque (`GET /api/products?mode=stock`): por produto, saldo, preço, custo,
 * movimentação no período e lote ativo prioritário (FEFO), com o resumo do conjunto filtrado.
 *
 * **Saldo efetivo.** O estoque de um produto com variantes vive nas variantes: o saldo do produto
 * fica em zero e cada variante rastreada carrega o seu. O saldo exibido e filtrado é a soma do saldo
 * do produto (quando ele mesmo é rastreado) com o das variantes ativas rastreadas — sem isso, um
 * produto com grade aparecia "sem estoque" com as variantes cheias.
 *
 * **Rastreado** = o produto ou alguma variante ativa com rastreamento. Produto sem rastreamento tem
 * saldo `NULL` aqui: não entra em faixa de saldo, situação nem valor em estoque, e a tela mostra "—".
 */
export async function getProductsStockView({ input, stockFilters, userOrgId, canViewCost }: TStockListQueryParams, db: ProductSearchDatabase) {
	const now = new Date();
	const PAGE_SIZE = input.pageSize ?? DEFAULT_PAGE_SIZE;
	const skip = PAGE_SIZE * (input.page - 1);
	const { variantStock, trackedSql, balanceSql, stockValueSql, where, orderBy } = buildStockListQuery(
		{ input, stockFilters, userOrgId, canViewCost },
		db,
	);

	// 1. Página + resumo do conjunto filtrado inteiro (a contagem sai do resumo: uma ida a menos).
	const [productRows, summaryRows] = await Promise.all([
		db
			.select({
				id: products.id,
				codigo: products.codigo,
				nome: products.nome,
				unidade: products.unidade,
				grupo: products.grupo,
				imagemCapaUrl: products.imagemCapaUrl,
				quantidade: products.quantidade,
				precoVenda: products.precoVenda,
				precoCusto: products.precoCusto,
				rastreamentoEstoqueAtivo: products.rastreamentoEstoqueAtivo,
				rastreado: sql<boolean>`${trackedSql}`,
				saldo: sql<number | null>`${balanceSql}`,
				valorEstoque: sql<number | null>`${stockValueSql}`,
			})
			.from(products)
			.leftJoin(variantStock, eq(variantStock.produtoId, products.id))
			.where(where)
			.orderBy(...orderBy)
			.offset(skip)
			.limit(PAGE_SIZE),
		db
			.select({
				productsMatched: sql<number>`COUNT(*)`,
				totalEmEstoque: sql<number>`COALESCE(SUM(${balanceSql}), 0)`,
				valorImobilizado: sql<number>`COALESCE(SUM(${stockValueSql}), 0)`,
				produtosSemEstoque: sql<number>`COUNT(*) FILTER (WHERE ${balanceSql} <= 0)`,
				produtosComEstoque: sql<number>`COUNT(*) FILTER (WHERE ${balanceSql} > 0)`,
				produtosNaoRastreados: sql<number>`COUNT(*) FILTER (WHERE NOT ${trackedSql})`,
			})
			.from(products)
			.leftJoin(variantStock, eq(variantStock.produtoId, products.id))
			.where(where),
	]);

	const summary = summaryRows[0];
	const productsMatched = Number(summary?.productsMatched ?? 0);
	const productIds = productRows.map((product) => product.id);

	// 2. Movimentação (entradas/saídas) no período, por produto (variantes inclusas). Delta por
	//    transação: sinal por tipo, com AJUSTE derivado da variação de saldo.
	const deltaExpression = sql`CASE
		WHEN ${productStockTransactions.tipo} IN (${sql.join(
			STOCK_INBOUND_MOVEMENT_TYPES.map((type) => sql`${type}`),
			sql`, `,
		)}) THEN ${productStockTransactions.quantidade}
		WHEN ${productStockTransactions.tipo} IN (${sql.join(
			STOCK_OUTBOUND_MOVEMENT_TYPES.map((type) => sql`${type}`),
			sql`, `,
		)}) THEN -${productStockTransactions.quantidade}
		ELSE COALESCE(${productStockTransactions.saldoPosterior} - ${productStockTransactions.saldoAnterior}, 0)
	END`;

	const in7Days = new Date(now.getTime() + 7 * DAY_MS);
	const filteredProductIds = db
		.select({ id: products.id })
		.from(products)
		.leftJoin(variantStock, eq(variantStock.produtoId, products.id))
		.where(where);

	const [movementRows, lotRows, variantRows, expiringResult] = await Promise.all([
		productIds.length > 0
			? db
					.select({
						produtoId: productStockTransactions.produtoId,
						entradas: sql<number>`COALESCE(SUM(CASE WHEN (${deltaExpression}) > 0 THEN (${deltaExpression}) ELSE 0 END), 0)`,
						saidas: sql<number>`COALESCE(SUM(CASE WHEN (${deltaExpression}) < 0 THEN -(${deltaExpression}) ELSE 0 END), 0)`,
					})
					.from(productStockTransactions)
					.where(
						and(
							eq(productStockTransactions.organizacaoId, userOrgId),
							inArray(productStockTransactions.produtoId, productIds),
							...(input.statsPeriodAfter ? [gte(productStockTransactions.dataMovimentacao, input.statsPeriodAfter)] : []),
							...(input.statsPeriodBefore ? [lte(productStockTransactions.dataMovimentacao, input.statsPeriodBefore)] : []),
						),
					)
					.groupBy(productStockTransactions.produtoId)
			: Promise.resolve([]),
		// 3. Lotes ativos (não vencidos, com saldo) da página. Escolhe o prioritário via FEFO.
		productIds.length > 0
			? db
					.select({
						id: productStockLots.id,
						produtoId: productStockLots.produtoId,
						codigoLote: productStockLots.codigoLote,
						quantidadeAtual: productStockLots.quantidadeAtual,
						quantidadeInicial: productStockLots.quantidadeInicial,
						dataValidade: productStockLots.dataValidade,
						dataInsercao: productStockLots.dataInsercao,
					})
					.from(productStockLots)
					.where(
						and(
							eq(productStockLots.organizacaoId, userOrgId),
							inArray(productStockLots.produtoId, productIds),
							eq(productStockLots.status, "ATIVO"),
							gt(productStockLots.quantidadeAtual, 0),
							or(isNull(productStockLots.dataValidade), gte(productStockLots.dataValidade, now)),
						),
					)
			: Promise.resolve([]),
		// 4. Variantes ativas da página: as rastreadas viram saldos no card e no modal de movimentação;
		//    a contagem total decide se o rastreamento pode ser ativado direto da listagem.
		productIds.length > 0
			? db
					.select({
						id: productVariants.id,
						produtoId: productVariants.produtoId,
						nome: productVariants.nome,
						codigo: productVariants.codigo,
						imagemCapaUrl: productVariants.imagemCapaUrl,
						quantidade: productVariants.quantidade,
						precoCusto: productVariants.precoCusto,
						rastreamentoEstoqueAtivo: productVariants.rastreamentoEstoqueAtivo,
					})
					.from(productVariants)
					.where(and(eq(productVariants.organizacaoId, userOrgId), inArray(productVariants.produtoId, productIds), eq(productVariants.ativo, true)))
					.orderBy(asc(productVariants.nome))
			: Promise.resolve([]),
		db
			.select({ count: sql<number>`COUNT(*)` })
			.from(productStockLots)
			.where(
				and(
					eq(productStockLots.organizacaoId, userOrgId),
					eq(productStockLots.status, "ATIVO"),
					gt(productStockLots.quantidadeAtual, 0),
					gte(productStockLots.dataValidade, now),
					lt(productStockLots.dataValidade, in7Days),
					inArray(productStockLots.produtoId, filteredProductIds),
				),
			),
	]);

	const movementByProductId = new Map(
		movementRows.map((row) => [row.produtoId, { entradas: Number(row.entradas) || 0, saidas: Number(row.saidas) || 0 }]),
	);
	const lotsByProductId = new Map<string, typeof lotRows>();
	for (const lot of lotRows) {
		const list = lotsByProductId.get(lot.produtoId) ?? [];
		list.push(lot);
		lotsByProductId.set(lot.produtoId, list);
	}
	const variantsByProductId = new Map<string, typeof variantRows>();
	for (const variant of variantRows) {
		const list = variantsByProductId.get(variant.produtoId) ?? [];
		list.push(variant);
		variantsByProductId.set(variant.produtoId, list);
	}

	const stockProducts = productRows.map((product) => {
		const rastreado = !!product.rastreado;
		const activeLots = (lotsByProductId.get(product.id) ?? []).slice().sort((a, b) => {
			// FEFO: vence primeiro. Sem validade vai para o fim. Desempate por data de inserção (mais antigo primeiro).
			if (a.dataValidade && b.dataValidade) return a.dataValidade.getTime() - b.dataValidade.getTime();
			if (a.dataValidade) return -1;
			if (b.dataValidade) return 1;
			return a.dataInsercao.getTime() - b.dataInsercao.getTime();
		});
		const primaryLot = activeLots[0] ?? null;
		const variants = variantsByProductId.get(product.id) ?? [];

		return {
			id: product.id,
			codigo: product.codigo,
			nome: product.nome,
			unidade: product.unidade,
			grupo: product.grupo,
			imagemCapaUrl: product.imagemCapaUrl,
			// Saldo próprio do produto (o do cadastro); o da tela é `saldo`.
			quantidade: product.quantidade,
			precoVenda: product.precoVenda,
			precoCusto: maskCost(product.precoCusto, canViewCost),
			rastreamentoEstoqueAtivo: product.rastreamentoEstoqueAtivo ?? false,
			rastreado,
			// Null para não rastreado: não há saldo a afirmar.
			saldo: rastreado && product.saldo != null ? Number(product.saldo) : null,
			valorEstoque: maskCost(rastreado && product.valorEstoque != null ? Number(product.valorEstoque) : null, canViewCost),
			variantesAtivasCount: variants.length,
			variantesRastreadas: variants
				.filter((variant) => variant.rastreamentoEstoqueAtivo)
				.map((variant) => ({
					id: variant.id,
					nome: variant.nome,
					codigo: variant.codigo,
					imagemCapaUrl: variant.imagemCapaUrl,
					quantidade: variant.quantidade,
					precoCusto: maskCost(variant.precoCusto, canViewCost),
					rastreamentoEstoqueAtivo: variant.rastreamentoEstoqueAtivo,
				})),
			movimentacao: rastreado ? (movementByProductId.get(product.id) ?? { entradas: 0, saidas: 0 }) : null,
			loteAtivo: primaryLot
				? {
						id: primaryLot.id,
						codigoLote: primaryLot.codigoLote,
						quantidadeAtual: primaryLot.quantidadeAtual,
						quantidadeInicial: primaryLot.quantidadeInicial,
						dataValidade: primaryLot.dataValidade,
						diasAteValidade: primaryLot.dataValidade ? Math.ceil((new Date(primaryLot.dataValidade).getTime() - now.getTime()) / DAY_MS) : null,
					}
				: null,
			lotesAtivosCount: activeLots.length,
		};
	});

	return {
		data: {
			default: undefined,
			byId: undefined,
			stock: {
				products: stockProducts,
				productsMatched,
				totalPages: Math.ceil(productsMatched / PAGE_SIZE),
				resumo: {
					totalEmEstoque: Number(summary?.totalEmEstoque ?? 0),
					// Valor imobilizado é quantidade × custo: some junto com o custo (dadosSensiveis.visualizarCustos).
					valorImobilizado: maskCost(Number(summary?.valorImobilizado ?? 0), canViewCost),
					produtosSemEstoque: Number(summary?.produtosSemEstoque ?? 0),
					produtosComEstoque: Number(summary?.produtosComEstoque ?? 0),
					produtosNaoRastreados: Number(summary?.produtosNaoRastreados ?? 0),
					lotesVencendo7Dias: Number(expiringResult[0]?.count ?? 0),
				},
			},
		},
		message: "Visão de estoque obtida com sucesso.",
	};
}
