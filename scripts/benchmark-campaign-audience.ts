import "dotenv/config";
import { buildCampaignAudienceWhere, previewCampaignAudience, resolveCampaignAudienceClientIds } from "@/lib/campaigns/filters";
import { type DBTransaction, connection, db } from "@/services/drizzle";
import {
	audiences,
	campaigns,
	cashbackProgramBalances,
	clientCustomFieldValues,
	clients,
	clientTagReferences,
	customFields,
	organizations,
	productClientReferences,
} from "@/services/drizzle/schema";
import {
	CampaignFiltersSchema,
	type TCampaignClientMetricFilterConfig,
	type TCampaignFilterCondition,
	type TCampaignFilters,
	type TCampaignFiltersTree,
	type TCampaignFilterTreeNode,
} from "@/schemas/campaigns";
import { and, count, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { LegacyUnsupportedConditionError, resolveLegacyCampaignAudienceClientIds, type TLegacyAudienceStats } from "./lib/legacy-campaign-audience";

/**
 * Mede a resolução de audiência de campanhas contra o banco real: o resolvedor anterior (uma
 * consulta por condição, ids cruzados em memória — scripts/lib/legacy-campaign-audience.ts) contra o
 * SQL único (lib/campaigns/audience-sql.ts), e confere que os dois devolvem os mesmos clientes.
 *
 * Árvores medidas, por organização:
 *   - as campanhas e públicos reais que têm segmentação ou filtro;
 *   - árvores sintéticas montadas com os dados da própria organização (cidade mais comum, produto
 *     mais comprado, tag mais usada, percentis de valor e ticket...), cobrindo as condições antigas,
 *     as métricas novas, NÃO e combinações.
 *
 * Para cada árvore e cada caminho de uso:
 *   completa   expansão de disparo / públicos da Meta: todos os ids da audiência
 *   prévia     contagem por segmento RFM (o novo não baixa ids; o antigo baixava e reenviava)
 *   1 cliente  gatilho de venda (`restrictToClientIds` com o cliente da venda)
 * tempo de parede (mediana/p95 de N execuções), tempo de servidor do SQL novo (EXPLAIN ANALYZE) e
 * linhas trazidas do banco por cada versão.
 *
 * Conferência: uma referência independente avalia a árvore em memória sobre um retrato da
 * organização (métricas, saldos, tags; as folhas antigas vêm do resolvedor antigo, uma a uma).
 * O SQL novo tem de bater com ela na audiência completa, na prévia e numa amostra restrita
 * (metade dentro, metade fora). Qualquer divergência termina com código de saída 1.
 *
 * Só leitura: cada execução, das duas versões, roda numa transação `read only` — o Postgres recusa
 * qualquer escrita. (O pooler do Supabase não repassa `default_transaction_read_only`, por isso a
 * transação explícita.) Dentro da transação as consultas paralelas do resolvedor antigo vão
 * enfileiradas na mesma conexão; as linhas trazidas não dependem disso.
 *
 * Uso:
 *   npm run bench:campaign-audience -- [--org <id|slug>]... [--runs 5] [--plans] [--skip-legacy] [--only <texto>]
 *
 *   sem --org       fran-farma, congelatte e temakeria-flow-de-lotus
 *   --skip-legacy   mede só o SQL novo (a conferência segue valendo)
 *   --only          só as árvores cujo nome contém o texto
 *   --plans         imprime o plano de cada consulta nova
 */

const DEFAULT_ORGS = ["fran-farma", "congelatte", "temakeria-flow-de-lotus"];
const DAY_MS = 24 * 60 * 60 * 1000;
const RESTRICTED_SAMPLE = 40;

type TTx = DBTransaction;

function readFlags(name: string) {
	const values: string[] = [];
	process.argv.forEach((arg, index) => {
		const value = process.argv[index + 1];
		if (arg === `--${name}` && value && !value.startsWith("--")) values.push(value);
	});
	return values;
}
const hasFlag = (name: string) => process.argv.includes(`--${name}`);

function percentile(values: number[], p: number) {
	if (values.length === 0) return Number.NaN;
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1))];
}

function readOnly<T>(run: (tx: TTx) => Promise<T>) {
	return db.transaction(run, { accessMode: "read only" });
}

async function timed<T>(runs: number, run: () => Promise<T>) {
	const result = await run(); // aquecimento
	const walls: number[] = [];
	for (let index = 0; index < runs; index++) {
		const startedAt = performance.now();
		await run();
		walls.push(performance.now() - startedAt);
	}
	return { result, median: percentile(walls, 50), p95: percentile(walls, 95) };
}

// ---------------------------------------------------------------- retrato da organização (referência)

type TClientSnapshot = {
	pedidos: number;
	valor: number;
	ultima: Date | null;
	primeira: Date | null;
	rfm: string | null;
	cidade: string | null;
	estado: string | null;
};

type TOrgSnapshot = {
	organizationId: string;
	clients: Map<string, TClientSnapshot>;
	/** Soma do saldo disponível por cliente; ausente = sem linha no clube. */
	balances: Map<string, number>;
	tagsByClient: Map<string, Set<string>>;
};

async function loadSnapshot(organizationId: string): Promise<TOrgSnapshot> {
	return readOnly(async (tx) => {
		const rows = await tx
			.select({
				id: clients.id,
				pedidos: clients.metadataTotalCompras,
				valor: clients.metadataValorTotalCompras,
				ultima: clients.ultimaCompraData,
				primeira: clients.primeiraCompraData,
				rfm: clients.analiseRFMTitulo,
				cidade: clients.localizacaoCidade,
				estado: clients.localizacaoEstado,
			})
			.from(clients)
			.where(eq(clients.organizacaoId, organizationId));
		const balanceRows = await tx
			.select({ clientId: cashbackProgramBalances.clienteId, saldo: sql<number>`sum(${cashbackProgramBalances.saldoValorDisponivel})`.mapWith(Number) })
			.from(cashbackProgramBalances)
			.where(eq(cashbackProgramBalances.organizacaoId, organizationId))
			.groupBy(cashbackProgramBalances.clienteId);
		const tagRows = await tx
			.select({ clientId: clientTagReferences.clienteId, tagId: clientTagReferences.clienteTagId })
			.from(clientTagReferences)
			.where(eq(clientTagReferences.organizacaoId, organizationId));

		const tagsByClient = new Map<string, Set<string>>();
		for (const row of tagRows) {
			const set = tagsByClient.get(row.clientId) ?? new Set<string>();
			set.add(row.tagId);
			tagsByClient.set(row.clientId, set);
		}
		return {
			organizationId,
			clients: new Map(
				rows.map((row) => [
					row.id,
					{
						pedidos: row.pedidos ?? 0,
						valor: row.valor ?? 0,
						ultima: row.ultima,
						primeira: row.primeira,
						rfm: row.rfm,
						cidade: row.cidade,
						estado: row.estado,
					},
				]),
			),
			balances: new Map(balanceRows.map((row) => [row.clientId, row.saldo])),
			tagsByClient,
		};
	});
}

/** Valor da métrica como definido no produto, calculado à parte do SQL. Nulo = sem o dado. */
function referenceMetric(
	snapshot: TOrgSnapshot,
	clientId: string,
	client: TClientSnapshot,
	metrica: TCampaignClientMetricFilterConfig["metrica"],
	now: number,
) {
	switch (metrica) {
		case "TOTAL_PEDIDOS":
			return client.pedidos;
		case "VALOR_TOTAL":
			return cents(client.valor);
		case "TICKET_MEDIO":
			return client.pedidos > 0 ? cents(client.valor / client.pedidos) : null;
		case "DIAS_DESDE_ULTIMA_COMPRA":
			return client.ultima ? Math.floor((now - client.ultima.getTime()) / DAY_MS) : null;
		case "DIAS_DESDE_PRIMEIRA_COMPRA":
			return client.primeira ? Math.floor((now - client.primeira.getTime()) / DAY_MS) : null;
		case "SALDO_CASHBACK": {
			const balance = snapshot.balances.get(clientId);
			return balance === undefined ? null : cents(balance);
		}
	}
}

/** Como a tela mostra: centavos. */
function cents(value: number) {
	return Math.round(value * 100) / 100;
}

type TLeafCache = Map<string, Set<string>>;

async function referenceLeaf(snapshot: TOrgSnapshot, condition: TCampaignFilterCondition, now: number, legacyLeaves: TLeafCache) {
	if (condition.tipo === "METRICA_CLIENTE") {
		const { metrica, minimo, maximo } = condition.configuracao;
		const result = new Set<string>();
		for (const [clientId, client] of snapshot.clients) {
			const value = referenceMetric(snapshot, clientId, client, metrica, now);
			if (value === null) continue;
			if (typeof minimo === "number" && value < minimo) continue;
			if (typeof maximo === "number" && value > maximo) continue;
			result.add(clientId);
		}
		return result;
	}
	if (condition.tipo === "TAG") {
		const wanted = new Set(condition.configuracao.tagIds);
		const result = new Set<string>();
		for (const [clientId, tags] of snapshot.tagsByClient) {
			if (snapshot.clients.has(clientId) && [...tags].some((tag) => wanted.has(tag))) result.add(clientId);
		}
		return result;
	}
	// Folhas antigas: o resolvedor anterior é a referência delas.
	const key = JSON.stringify(condition);
	const cached = legacyLeaves.get(key);
	if (cached) return cached;
	const ids = await readOnly((tx) =>
		resolveLegacyCampaignAudienceClientIds({
			executor: tx,
			organizationId: snapshot.organizationId,
			filters: { tipo: "GRUPO", operador: "AND", itens: [{ tipo: "CONDICAO", condicao: condition }] } as TCampaignFilters,
		}),
	);
	const set = new Set(ids);
	legacyLeaves.set(key, set);
	return set;
}

async function referenceTree(
	snapshot: TOrgSnapshot,
	node: TCampaignFiltersTree | TCampaignFilterTreeNode,
	now: number,
	legacyLeaves: TLeafCache,
): Promise<Set<string>> {
	if (node.tipo === "CONDICAO") return referenceLeaf(snapshot, node.condicao, now, legacyLeaves);
	const universe = new Set(snapshot.clients.keys());
	if (node.itens.length === 0) return universe;
	if (node.operador === "NOT") {
		const child = await referenceTree(snapshot, node.itens[0], now, legacyLeaves);
		return new Set([...universe].filter((id) => !child.has(id)));
	}
	const sets = [];
	for (const child of node.itens) sets.push(await referenceTree(snapshot, child, now, legacyLeaves));
	if (node.operador === "OR") return new Set(sets.flatMap((set) => [...set]));
	return sets.reduce((acc, set) => new Set([...acc].filter((id) => set.has(id))));
}

async function referenceAudience(snapshot: TOrgSnapshot, target: TTarget, now: number, legacyLeaves: TLeafCache) {
	const segmentations = new Set(target.segmentations);
	let ids = [...snapshot.clients.keys()];
	if (segmentations.size > 0) ids = ids.filter((id) => segmentations.has(snapshot.clients.get(id)?.rfm ?? ""));
	if (!target.filters || target.filters.itens.length === 0) return new Set(ids);
	const tree = await referenceTree(snapshot, target.filters as TCampaignFiltersTree, now, legacyLeaves);
	return new Set(ids.filter((id) => tree.has(id)));
}

// ---------------------------------------------------------------- árvores

type TTarget = { name: string; segmentations: string[]; filters: TCampaignFilters | null };

const leaf = (condicao: TCampaignFilterCondition): TCampaignFilterTreeNode => ({ tipo: "CONDICAO", condicao });
const group = (operador: "AND" | "OR" | "NOT", itens: TCampaignFilterTreeNode[]): TCampaignFilterTreeNode => ({ tipo: "GRUPO", operador, itens });
const root = (operador: "AND" | "OR" | "NOT", itens: TCampaignFilterTreeNode[]): TCampaignFilters =>
	CampaignFiltersSchema.parse({ tipo: "GRUPO", operador, itens }) as TCampaignFilters;
const metric = (metrica: TCampaignClientMetricFilterConfig["metrica"], minimo: number | null, maximo: number | null) =>
	leaf({ tipo: "METRICA_CLIENTE", configuracao: { metrica, minimo, maximo } });

const round2 = (value: number) => Math.round(value * 100) / 100;

async function buildSyntheticTargets(snapshot: TOrgSnapshot): Promise<TTarget[]> {
	const organizationId = snapshot.organizationId;
	const buyers = [...snapshot.clients.values()].filter((client) => client.pedidos > 0);
	const values = buyers.map((client) => client.valor);
	const tickets = buyers.map((client) => client.valor / client.pedidos);

	const mostCommon = (pick: (client: TClientSnapshot) => string | null) => {
		const counts = new Map<string, number>();
		for (const client of snapshot.clients.values()) {
			const value = pick(client);
			if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
		}
		return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
	};
	const city = mostCommon((client) => client.cidade);
	const state = mostCommon((client) => client.estado);
	const topSegment = mostCommon((client) => client.rfm);

	const tagCounts = new Map<string, number>();
	for (const tags of snapshot.tagsByClient.values()) for (const tag of tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
	const topTag = [...tagCounts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

	const { topProduct, field } = await readOnly(async (tx) => {
		const [product] = await tx
			.select({ produtoId: productClientReferences.produtoId, qty: count() })
			.from(productClientReferences)
			.where(and(eq(productClientReferences.organizacaoId, organizationId), eq(productClientReferences.janela, "GERAL")))
			.groupBy(productClientReferences.produtoId)
			.orderBy(desc(count()))
			.limit(1);
		const [fieldRow] = await tx
			.select({ campoId: clientCustomFieldValues.campoId, tipo: customFields.tipo, qty: count() })
			.from(clientCustomFieldValues)
			.innerJoin(customFields, eq(customFields.id, clientCustomFieldValues.campoId))
			.where(eq(clientCustomFieldValues.organizacaoId, organizationId))
			.groupBy(clientCustomFieldValues.campoId, customFields.tipo)
			.orderBy(desc(count()))
			.limit(1);
		let fieldValue: string | null = null;
		if (fieldRow) {
			const [valueRow] = await tx
				.select({
					valor: sql<string>`coalesce(${clientCustomFieldValues.valor} ->> 0, ${clientCustomFieldValues.valor} #>> '{}')`,
				})
				.from(clientCustomFieldValues)
				.where(and(eq(clientCustomFieldValues.organizacaoId, organizationId), eq(clientCustomFieldValues.campoId, fieldRow.campoId)))
				.limit(1);
			fieldValue = valueRow?.valor ?? null;
		}
		return { topProduct: product?.produtoId ?? null, field: fieldRow ? { ...fieldRow, valor: fieldValue } : null };
	});

	const targets: TTarget[] = [];
	const add = (name: string, filters: TCampaignFilters | null, segmentations: string[] = []) => targets.push({ name, filters, segmentations });

	// Métricas novas, uma a uma.
	add("pedidos ≥ 2", root("AND", [metric("TOTAL_PEDIDOS", 2, null)]));
	add("pedidos = 1", root("AND", [metric("TOTAL_PEDIDOS", 1, 1)]));
	add("nunca comprou (pedidos ≤ 0)", root("AND", [metric("TOTAL_PEDIDOS", null, 0)]));
	if (values.length > 0) add("valor total ≥ p75", root("AND", [metric("VALOR_TOTAL", round2(percentile(values, 75)), null)]));
	if (tickets.length > 0)
		add("ticket entre p25 e p75", root("AND", [metric("TICKET_MEDIO", round2(percentile(tickets, 25)), round2(percentile(tickets, 75)))]));
	add("última compra há 45–90 dias", root("AND", [metric("DIAS_DESDE_ULTIMA_COMPRA", 45, 90)]));
	add("primeira compra há ≤ 30 dias", root("AND", [metric("DIAS_DESDE_PRIMEIRA_COMPRA", null, 30)]));
	if (snapshot.balances.size > 0) add("saldo cashback ≥ 10", root("AND", [metric("SALDO_CASHBACK", 10, null)]));
	if (topTag) {
		add("com a tag mais usada", root("AND", [leaf({ tipo: "TAG", configuracao: { tagIds: [topTag] } })]));
		add("sem a tag mais usada (NÃO)", root("NOT", [leaf({ tipo: "TAG", configuracao: { tagIds: [topTag] } })]));
	}

	// Condições antigas: comparáveis com o resolvedor anterior.
	if (city) {
		add("cidade mais comum", root("AND", [leaf({ tipo: "LOCALIZAÇÃO", configuracao: { cidades: [city] } })]));
		add("NÃO cidade mais comum", root("NOT", [leaf({ tipo: "LOCALIZAÇÃO", configuracao: { cidades: [city] } })]));
	}
	if (topProduct)
		add(
			"top 100 do produto mais comprado",
			root("AND", [leaf({ tipo: "TOP_COMPRADORES_PRODUTO", configuracao: { produtoId: topProduct, janela: "GERAL", top: 100 } })]),
		);
	if (city && topProduct)
		add(
			"cidade OU top 50 produto",
			root("OR", [
				leaf({ tipo: "LOCALIZAÇÃO", configuracao: { cidades: [city] } }),
				leaf({ tipo: "TOP_COMPRADORES_PRODUTO", configuracao: { produtoId: topProduct, janela: "GERAL", top: 50 } }),
			]),
		);
	if (field?.valor) {
		add(
			"campo personalizado = valor",
			root("AND", [leaf({ tipo: "CAMPO_PERSONALIZADO", configuracao: { campoId: field.campoId, operador: "IGUAL", valores: [field.valor] } })]),
		);
		add(
			"campo personalizado ≠ valor",
			root("AND", [leaf({ tipo: "CAMPO_PERSONALIZADO", configuracao: { campoId: field.campoId, operador: "DIFERENTE", valores: [field.valor] } })]),
		);
		add(
			"campo personalizado não preenchido",
			root("AND", [leaf({ tipo: "CAMPO_PERSONALIZADO", configuracao: { campoId: field.campoId, operador: "NAO_PREENCHIDO", valores: [] } })]),
		);
	}
	if (topSegment) add("segmentação RFM sem filtro", null, [topSegment]);

	// Combinações.
	const ticketMedian = tickets.length > 0 ? round2(percentile(tickets, 50)) : 0;
	add(
		"fiéis de ticket alto (pedidos ≥ 3 E ticket ≥ p50 E não sumiu)",
		root("AND", [
			metric("TOTAL_PEDIDOS", 3, null),
			metric("TICKET_MEDIO", ticketMedian, null),
			group("NOT", [metric("DIAS_DESDE_ULTIMA_COMPRA", 90, null)]),
		]),
	);
	add(
		"complexa (OU de E com NÃO, produto, tag, saldo, local)",
		root("OR", [
			group("AND", [
				...(topProduct ? [leaf({ tipo: "TOP_COMPRADORES_PRODUTO", configuracao: { produtoId: topProduct, janela: "GERAL", top: 200 } })] : []),
				metric("DIAS_DESDE_ULTIMA_COMPRA", 30, null),
			]),
			group("AND", [
				...(topTag ? [leaf({ tipo: "TAG", configuracao: { tagIds: [topTag] } })] : [metric("VALOR_TOTAL", 500, null)]),
				group("NOT", [leaf({ tipo: "LOCALIZAÇÃO", configuracao: { estados: [state ?? "SP"] } })]),
			]),
			metric("SALDO_CASHBACK", 50, null),
		]),
		topSegment ? [topSegment] : [],
	);
	return targets;
}

async function loadRealTargets(organizationId: string): Promise<TTarget[]> {
	return readOnly(async (tx) => {
		const campaignRows = await tx.query.campaigns.findMany({
			where: eq(campaigns.organizacaoId, organizationId),
			columns: { titulo: true, filtros: true },
			with: { segmentacoes: { columns: { segmentacao: true } } },
		});
		const audienceRows = await tx
			.select({ titulo: audiences.nome, filtros: audiences.filtros, segmentacoes: audiences.segmentacoes })
			.from(audiences)
			.where(eq(audiences.organizacaoId, organizationId));
		const targets: TTarget[] = [];
		for (const row of campaignRows) {
			const segmentations = row.segmentacoes.map((item) => item.segmentacao).filter((value): value is string => !!value);
			const hasFilters = !!row.filtros && row.filtros.itens.length > 0;
			if (!hasFilters && segmentations.length === 0) continue;
			targets.push({ name: `campanha: ${row.titulo}`, segmentations, filters: hasFilters ? row.filtros : null });
		}
		for (const row of audienceRows) {
			const hasFilters = !!row.filtros && row.filtros.itens.length > 0;
			if (!hasFilters && row.segmentacoes.length === 0) continue;
			targets.push({ name: `público: ${row.titulo}`, segmentations: row.segmentacoes, filters: hasFilters ? row.filtros : null });
		}
		return targets;
	});
}

// ---------------------------------------------------------------- medição

type TRow = {
	org: string;
	target: string;
	audience: number;
	check: string;
	legacyEqual: string;
	newWall: number;
	newP95: number;
	newServer: number;
	newRows: number;
	legacyWall: number | null;
	legacyRows: number | null;
	legacyQueries: number | null;
	previewNew: number;
	previewLegacy: number | null;
	oneNew: number;
	oneLegacy: number | null;
	mismatches: number;
};

function collectIndexes(node: Record<string, unknown>, into = new Set<string>()) {
	if (typeof node["Index Name"] === "string") into.add(node["Index Name"]);
	for (const child of (node.Plans as Record<string, unknown>[] | undefined) ?? []) collectIndexes(child, into);
	return into;
}

async function explainNew(organizationId: string, target: TTarget, printPlans: boolean) {
	return readOnly(async (tx) => {
		const where = await buildCampaignAudienceWhere({ executor: tx, organizationId, segmentations: target.segmentations, filters: target.filters });
		const query = tx.select({ id: clients.id }).from(clients).where(where).getSQL();
		const rows = (await tx.execute(sql`explain (analyze, buffers, format json) ${query}`)) as unknown as Record<string, unknown>[];
		const [plan] = rows[0]["QUERY PLAN"] as { Plan: Record<string, unknown>; "Execution Time": number; "Planning Time": number }[];
		if (printPlans) console.log(`\n--- ${target.name}\n${JSON.stringify(plan.Plan, null, 1).slice(0, 5000)}`);
		return { serverMs: plan["Execution Time"] + plan["Planning Time"], indexes: [...collectIndexes(plan.Plan)] };
	});
}

function sample<T>(values: T[], size: number) {
	const copy = [...values];
	for (let index = copy.length - 1; index > 0; index -= 1) {
		const swap = Math.floor(Math.random() * (index + 1));
		[copy[index], copy[swap]] = [copy[swap], copy[index]];
	}
	return copy.slice(0, size);
}

function diffCount(expected: Set<string>, actual: Set<string>) {
	let diff = 0;
	for (const id of expected) if (!actual.has(id)) diff++;
	for (const id of actual) if (!expected.has(id)) diff++;
	return diff;
}

async function measureTarget(
	snapshot: TOrgSnapshot,
	orgLabel: string,
	target: TTarget,
	runs: number,
	skipLegacy: boolean,
	printPlans: boolean,
	legacyLeaves: TLeafCache,
) {
	const organizationId = snapshot.organizationId;
	const base = { organizationId, segmentations: target.segmentations, filters: target.filters };

	// Referência e conferência.
	const now = Date.now();
	const reference = await referenceAudience(snapshot, target, now, legacyLeaves);
	const newFull = await timed(runs, () => readOnly((tx) => resolveCampaignAudienceClientIds({ ...base, executor: tx })));
	const newSet = new Set(newFull.result);
	let mismatches = diffCount(reference, newSet);
	const onlyReference = [...reference].filter((id) => !newSet.has(id));
	const onlyNew = [...newSet].filter((id) => !reference.has(id));
	if (onlyReference.length + onlyNew.length > 0) {
		console.warn(
			`  [${target.name}] completa diverge: ${onlyReference.length} só na referência (${onlyReference.slice(0, 5).join(", ")}), ${onlyNew.length} só no SQL (${onlyNew.slice(0, 5).join(", ")})`,
		);
	}

	const previewNew = await timed(runs, () => readOnly((tx) => previewCampaignAudience({ ...base, executor: tx })));
	if (previewNew.result.totalClients !== reference.size) {
		console.warn(`  [${target.name}] prévia diverge: ${previewNew.result.totalClients} no SQL, ${reference.size} na referência`);
		mismatches++;
	}

	const inside = sample([...reference], RESTRICTED_SAMPLE / 2);
	const outside = sample(
		[...snapshot.clients.keys()].filter((id) => !reference.has(id)),
		RESTRICTED_SAMPLE / 2,
	);
	const restriction = [...inside, ...outside];
	if (restriction.length > 0) {
		const restricted = new Set(await readOnly((tx) => resolveCampaignAudienceClientIds({ ...base, executor: tx, restrictToClientIds: restriction })));
		const restrictedDiff = restriction.filter((id) => reference.has(id) !== restricted.has(id));
		if (restrictedDiff.length > 0) console.warn(`  [${target.name}] amostra restrita diverge: ${restrictedDiff.slice(0, 5).join(", ")}`);
		mismatches += restrictedDiff.length;
	}
	const oneClient = inside[0] ?? outside[0];
	const oneNew = oneClient
		? await timed(runs, () => readOnly((tx) => resolveCampaignAudienceClientIds({ ...base, executor: tx, restrictToClientIds: [oneClient] })))
		: null;

	const explain = await explainNew(organizationId, target, printPlans);

	// Resolvedor anterior.
	let legacy: { wall: number; rows: number; queries: number; equal: string; preview: number; one: number | null } | null = null;
	if (!skipLegacy) {
		try {
			const stats: TLegacyAudienceStats = { queries: 0, rowsReturned: 0 };
			const legacyFull = await timed(runs, () => {
				stats.queries = 0;
				stats.rowsReturned = 0;
				return readOnly((tx) => resolveLegacyCampaignAudienceClientIds({ ...base, executor: tx, stats }));
			});
			const legacySet = new Set(legacyFull.result);
			const legacyDiff = diffCount(legacySet, newSet);
			if (legacyDiff > 0) mismatches += legacyDiff;
			// Prévia antiga: ids da audiência reenviados ao banco para agrupar por segmento.
			const legacyPreview = await timed(runs, () =>
				readOnly(async (tx) => {
					const ids = await resolveLegacyCampaignAudienceClientIds({ ...base, executor: tx });
					if (ids.length === 0) return [];
					return tx
						.select({ titulo: clients.analiseRFMTitulo, qty: count() })
						.from(clients)
						.where(and(eq(clients.organizacaoId, organizationId), inArray(clients.id, ids)))
						.groupBy(clients.analiseRFMTitulo);
				}),
			);
			const legacyOne = oneClient
				? await timed(runs, () => readOnly((tx) => resolveLegacyCampaignAudienceClientIds({ ...base, executor: tx, restrictToClientIds: [oneClient] })))
				: null;
			legacy = {
				wall: legacyFull.median,
				rows: stats.rowsReturned,
				queries: stats.queries,
				equal: legacyDiff === 0 ? "sim" : `NÃO (${legacyDiff})`,
				preview: legacyPreview.median,
				one: legacyOne?.median ?? null,
			};
		} catch (error) {
			if (!(error instanceof LegacyUnsupportedConditionError)) throw error;
		}
	}

	const row: TRow = {
		org: orgLabel,
		target: target.name,
		audience: newSet.size,
		check: mismatches === 0 ? "ok" : `DIVERGE (${mismatches})`,
		legacyEqual: legacy?.equal ?? "—",
		newWall: newFull.median,
		newP95: newFull.p95,
		newServer: explain.serverMs,
		newRows: newSet.size,
		legacyWall: legacy?.wall ?? null,
		legacyRows: legacy?.rows ?? null,
		legacyQueries: legacy?.queries ?? null,
		previewNew: previewNew.median,
		previewLegacy: legacy?.preview ?? null,
		oneNew: oneNew?.median ?? Number.NaN,
		oneLegacy: legacy?.one ?? null,
		mismatches,
	};
	return { row, indexes: explain.indexes };
}

// ---------------------------------------------------------------- main

async function resolveOrganization(idOrSlug: string) {
	const organization = await db.query.organizations.findFirst({
		where: or(eq(organizations.id, idOrSlug), eq(organizations.slug, idOrSlug)),
		columns: { id: true, nome: true, slug: true },
	});
	if (!organization) throw new Error(`Organização não encontrada: ${idOrSlug}`);
	return organization;
}

const ms = (value: number | null) => (value === null || Number.isNaN(value) ? "—" : `${value.toFixed(1)}`);

async function main() {
	const runs = Number(readFlags("runs")[0] ?? 5);
	const printPlans = hasFlag("plans");
	const skipLegacy = hasFlag("skip-legacy");
	const only = readFlags("only")[0]?.toLowerCase() ?? null;
	const orgArgs = readFlags("org");

	const rtt: number[] = [];
	for (let index = 0; index < 5; index++) {
		const startedAt = performance.now();
		await connection`select 1`;
		rtt.push(performance.now() - startedAt);
	}
	console.log(
		`Ida e volta ao banco (select 1): ${percentile(rtt, 50).toFixed(1)} ms. Cada execução abre e fecha uma transação só leitura (+2 idas e voltas).`,
	);

	const rows: TRow[] = [];
	for (const idOrSlug of orgArgs.length > 0 ? orgArgs : DEFAULT_ORGS) {
		const organization = await resolveOrganization(idOrSlug);
		const snapshot = await loadSnapshot(organization.id);
		const buyers = [...snapshot.clients.values()].filter((client) => client.pedidos > 0).length;
		console.log(
			`\n=== ${organization.nome} — ${snapshot.clients.size} clientes, ${buyers} com compra, ${snapshot.balances.size} no clube, ${snapshot.tagsByClient.size} com tag`,
		);

		const targets = [...(await loadRealTargets(organization.id)), ...(await buildSyntheticTargets(snapshot))].filter(
			(target) => !only || target.name.toLowerCase().includes(only),
		);
		const legacyLeaves: TLeafCache = new Map();
		const orgRows: TRow[] = [];
		const indexesByTarget = new Map<string, string[]>();
		for (const target of targets) {
			const { row, indexes } = await measureTarget(snapshot, organization.slug ?? organization.id, target, runs, skipLegacy, printPlans, legacyLeaves);
			orgRows.push(row);
			indexesByTarget.set(target.name, indexes);
		}
		rows.push(...orgRows);

		console.table(
			orgRows.map((row) => ({
				árvore: row.target,
				clientes: row.audience,
				confere: row.check,
				"antigo = novo": row.legacyEqual,
				"novo ms": ms(row.newWall),
				"novo p95": ms(row.newP95),
				"novo servidor": ms(row.newServer),
				"antigo ms": ms(row.legacyWall),
				"linhas novo": row.newRows,
				"linhas antigo": row.legacyRows ?? "—",
				"consultas antigo": row.legacyQueries ?? "—",
			})),
		);
		console.table(
			orgRows.map((row) => ({
				árvore: row.target,
				"prévia novo ms": ms(row.previewNew),
				"prévia antigo ms": ms(row.previewLegacy),
				"1 cliente novo ms": ms(row.oneNew),
				"1 cliente antigo ms": ms(row.oneLegacy),
				"índices (novo)": indexesByTarget.get(row.target)?.join(", ") || "(varredura)",
			})),
		);
	}

	console.log("\n=== Resumo (medianas entre árvores; 'antigo' só onde ele resolve a árvore)");
	const comparable = rows.filter((row) => row.legacyWall !== null);
	const summarize = (label: string, values: number[]) => ({
		medida: label,
		mediana: ms(percentile(values, 50)),
		p95: ms(percentile(values, 95)),
		máximo: ms(values.length ? Math.max(...values) : Number.NaN),
	});
	console.table([
		summarize(
			"completa novo (todas)",
			rows.map((row) => row.newWall),
		),
		summarize(
			"servidor novo (todas)",
			rows.map((row) => row.newServer),
		),
		summarize(
			"completa novo (comparáveis)",
			comparable.map((row) => row.newWall),
		),
		summarize(
			"completa antigo (comparáveis)",
			comparable.map((row) => row.legacyWall as number),
		),
		summarize(
			"prévia novo",
			rows.map((row) => row.previewNew),
		),
		summarize(
			"prévia antigo",
			comparable.map((row) => row.previewLegacy as number),
		),
		summarize(
			"1 cliente novo",
			rows.map((row) => row.oneNew).filter((value) => !Number.isNaN(value)),
		),
		summarize(
			"1 cliente antigo",
			comparable.map((row) => row.oneLegacy).filter((value): value is number => value !== null),
		),
	]);
	const legacyRows = comparable.reduce((sum, row) => sum + (row.legacyRows ?? 0), 0);
	const newRows = comparable.reduce((sum, row) => sum + row.newRows, 0);
	console.log(`Linhas trazidas do banco na audiência completa (comparáveis): antigo ${legacyRows}, novo ${newRows}.`);

	const failed = rows.filter((row) => row.mismatches > 0);
	if (failed.length > 0) {
		console.error(`\n${failed.length} árvore(s) DIVERGEM da referência:`);
		for (const row of failed) console.error(`  ${row.org} · ${row.target}: ${row.check}, antigo = novo: ${row.legacyEqual}`);
		process.exitCode = 1;
	} else {
		console.log(`\nTodas as ${rows.length} árvores conferem com a referência (completa, prévia e amostra restrita).`);
	}
}

main()
	.catch((error) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(() => connection.end());
