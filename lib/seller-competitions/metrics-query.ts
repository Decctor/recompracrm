import { db, type DBTransaction } from "@/services/drizzle";
import { clients, goals, goalsSellers, sales, sellerCompetitionParticipants, sellers } from "@/services/drizzle/schema";
import type { TSellerCompetitionCriterion } from "@/schemas/seller-competitions";
import type { TSellerCompetitionParticipantScopeEnum } from "@/schemas/enums";
import { and, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { prorateGoalsToPeriod, resolveMetricValues, type TSellerMetricValues, type TSellerRawAggregates } from "./metrics";

/**
 * Consultas das métricas. Base comum a todas: vendas `CONFIRMADA` com `vendedorId` (quem leva o
 * crédito da venda — não `operadorVendedorId`, que é só quem digitou a senha no POI), com
 * `dataVenda` dentro de `[inicio, fim)`.
 */

type TExecutor = typeof db | DBTransaction;

export type TCompetitionParticipant = { vendedorId: string; nome: string; avatarUrl: string | null; telefone: string | null; recebeRankingWhatsapp: boolean };

/** Quem concorre: vendedores ativos — todos, ou os selecionados. Inativado no meio do período sai do ranking ao vivo. */
export async function loadCompetitionParticipants({
	executor = db,
	organizacaoId,
	competicaoId,
	escopoParticipantes,
}: {
	executor?: TExecutor;
	organizacaoId: string;
	competicaoId: string;
	escopoParticipantes: TSellerCompetitionParticipantScopeEnum;
}): Promise<TCompetitionParticipant[]> {
	const columns = {
		vendedorId: sellers.id,
		nome: sellers.nome,
		avatarUrl: sellers.avatarUrl,
		telefone: sellers.telefone,
		recebeRankingWhatsapp: sellers.recebeRankingWhatsapp,
	};
	if (escopoParticipantes === "SELECIONADOS") {
		return executor
			.select(columns)
			.from(sellerCompetitionParticipants)
			.innerJoin(sellers, eq(sellers.id, sellerCompetitionParticipants.vendedorId))
			.where(and(eq(sellerCompetitionParticipants.competicaoId, competicaoId), eq(sellers.organizacaoId, organizacaoId), eq(sellers.ativo, true)));
	}
	return executor
		.select(columns)
		.from(sellers)
		.where(and(eq(sellers.organizacaoId, organizacaoId), eq(sellers.ativo, true)));
}

function minimumSaleValue(criteria: TSellerCompetitionCriterion[], metric: TSellerCompetitionCriterion["metrica"]) {
	return criteria.find((criterion) => criterion.metrica === metric)?.parametros?.valorMinimoVenda ?? 0;
}

/**
 * Valores das métricas por vendedor no período. Uma consulta agregada sobre as vendas (com os
 * filtros de valor mínimo de cada critério como `FILTER`), uma para os clientes novos e, só se a
 * competição usar atingimento de meta, uma para as metas.
 */
export async function computeSellerMetricValues({
	executor = db,
	organizacaoId,
	criteria,
	period,
	sellerIds,
}: {
	executor?: TExecutor;
	organizacaoId: string;
	criteria: TSellerCompetitionCriterion[];
	period: { inicio: Date; fim: Date };
	sellerIds: string[];
}): Promise<Map<string, TSellerMetricValues>> {
	const result = new Map<string, TSellerMetricValues>();
	if (sellerIds.length === 0) return result;

	const minimumForCount = minimumSaleValue(criteria, "QUANTIDADE_VENDAS");
	const minimumForIdentified = minimumSaleValue(criteria, "VENDAS_IDENTIFICADAS");
	const minimumForNewClient = minimumSaleValue(criteria, "NOVOS_CLIENTES");
	const usesNewClients = criteria.some((criterion) => criterion.metrica === "NOVOS_CLIENTES");
	const usesGoal = criteria.some((criterion) => criterion.metrica === "ATINGIMENTO_META");

	const saleScope = and(
		eq(sales.organizacaoId, organizacaoId),
		eq(sales.statusVenda, "CONFIRMADA"),
		isNotNull(sales.vendedorId),
		inArray(sales.vendedorId, sellerIds),
		gte(sales.dataVenda, period.inicio),
		lt(sales.dataVenda, period.fim),
	);

	const [saleRows, newClientRows, goalRows] = await Promise.all([
		executor
			.select({
				vendedorId: sales.vendedorId,
				valorVendido: sql<string>`coalesce(sum(${sales.valorTotal}), 0)`,
				quantidadeVendas: sql<string>`count(*)`,
				quantidadeVendasAcimaMinimo: sql<string>`count(*) filter (where ${sales.valorTotal} >= ${minimumForCount})`,
				vendasIdentificadas: sql<string>`count(*) filter (where ${sales.clienteId} is not null and ${sales.valorTotal} >= ${minimumForIdentified})`,
			})
			.from(sales)
			.where(saleScope)
			.groupBy(sales.vendedorId),
		usesNewClients
			? executor
					.select({ vendedorId: sales.vendedorId, novosClientes: sql<string>`count(distinct ${clients.id})` })
					.from(clients)
					.innerJoin(sales, eq(sales.id, clients.primeiraCompraId))
					.where(
						and(
							eq(clients.organizacaoId, organizacaoId),
							// Janela folgada em primeiraCompraData só para usar o índice (org, primeira_compra_data);
							// quem decide é a data da venda, no escopo abaixo.
							gte(clients.primeiraCompraData, new Date(period.inicio.getTime() - 86_400_000)),
							lt(clients.primeiraCompraData, new Date(period.fim.getTime() + 86_400_000)),
							saleScope,
							gte(sales.valorTotal, minimumForNewClient),
						),
					)
					.groupBy(sales.vendedorId)
			: Promise.resolve([]),
		usesGoal
			? executor
					.select({
						vendedorId: goalsSellers.vendedorId,
						objetivoValor: goalsSellers.objetivoValor,
						dataInicio: goals.dataInicio,
						dataFim: goals.dataFim,
					})
					.from(goalsSellers)
					.innerJoin(goals, eq(goals.id, goalsSellers.metaId))
					.where(
						and(
							eq(goals.organizacaoId, organizacaoId),
							inArray(goalsSellers.vendedorId, sellerIds),
							lt(goals.dataInicio, period.fim),
							gte(goals.dataFim, period.inicio),
						),
					)
			: Promise.resolve([]),
	]);

	const saleBySeller = new Map(saleRows.map((row) => [row.vendedorId as string, row]));
	const newClientsBySeller = new Map(newClientRows.map((row) => [row.vendedorId as string, Number(row.novosClientes)]));
	const goalTargets = prorateGoalsToPeriod({ goals: goalRows, period });

	for (const sellerId of sellerIds) {
		const saleRow = saleBySeller.get(sellerId);
		const aggregates: TSellerRawAggregates = {
			valorVendido: Number(saleRow?.valorVendido ?? 0),
			quantidadeVendas: Number(saleRow?.quantidadeVendas ?? 0),
			quantidadeVendasAcimaMinimo: Number(saleRow?.quantidadeVendasAcimaMinimo ?? 0),
			vendasIdentificadas: Number(saleRow?.vendasIdentificadas ?? 0),
			novosClientes: newClientsBySeller.get(sellerId) ?? 0,
			metaValor: goalTargets.get(sellerId) ?? null,
		};
		result.set(sellerId, resolveMetricValues({ criteria, aggregates }));
	}
	return result;
}

/** Vendas confirmadas do período sem vendedor: o gestor vê quantas ficaram de fora do ranking. */
export async function countUnattributedSales({ organizacaoId, period }: { organizacaoId: string; period: { inicio: Date; fim: Date } }) {
	const [row] = await db
		.select({ total: sql<string>`count(*)` })
		.from(sales)
		.where(
			and(
				eq(sales.organizacaoId, organizacaoId),
				eq(sales.statusVenda, "CONFIRMADA"),
				sql`${sales.vendedorId} is null`,
				gte(sales.dataVenda, period.inicio),
				lt(sales.dataVenda, period.fim),
			),
		);
	return Number(row?.total ?? 0);
}
