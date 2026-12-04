import { type DBTransaction, db } from "@/services/drizzle";
import { clientCustomFieldValues, clients, customFields, productClientReferences } from "@/services/drizzle/schema";
import type { TCampaignFilterCondition, TCampaignFilterTreeNode, TCampaignFilters } from "@/schemas/campaigns";
import { and, eq, gt, inArray, lte, sql } from "drizzle-orm";

/**
 * O resolvedor de audiência ANTERIOR ao SQL único (lib/campaigns/audience-sql.ts), mantido só como
 * referência do benchmark (scripts/benchmark-campaign-audience.ts): uma consulta por condição, os
 * ids de cada uma baixados e cruzados em memória. Não use em código de produto. Só conhece as
 * condições que existiam antes (localização, top compradores, campo personalizado); uma árvore com
 * as condições novas é recusada com `LegacyUnsupportedConditionError`.
 */

type TExecutor = typeof db | DBTransaction;

type TContext = {
	executor: TExecutor;
	organizationId: string;
	restrictToClientIds: string[] | null;
	allOrganizationClientIdsPromise?: Promise<string[]>;
	stats: TLegacyAudienceStats;
};

/** Quanto o resolvedor antigo trouxe do banco: o custo que o SQL único elimina. */
export type TLegacyAudienceStats = { queries: number; rowsReturned: number };

function track<T extends unknown[]>(context: Pick<TContext, "stats">, rows: T) {
	context.stats.queries += 1;
	context.stats.rowsReturned += rows.length;
	return rows;
}

export class LegacyUnsupportedConditionError extends Error {}

function clientIdRestriction(context: TContext) {
	return context.restrictToClientIds ? [inArray(clients.id, context.restrictToClientIds)] : [];
}

function intersectSets(left: Set<string>, right: Set<string>) {
	return new Set(Array.from(left).filter((value) => right.has(value)));
}

function unionSets(sets: Set<string>[]) {
	const result = new Set<string>();
	for (const set of sets) for (const value of set) result.add(value);
	return result;
}

async function getAllOrganizationClientIds(context: TContext) {
	if (!context.allOrganizationClientIdsPromise) {
		context.allOrganizationClientIdsPromise = context.executor
			.select({ id: clients.id })
			.from(clients)
			.where(and(eq(clients.organizacaoId, context.organizationId), ...clientIdRestriction(context)))
			.then((rows) => track(context, rows).map((row) => row.id));
	}
	return context.allOrganizationClientIdsPromise;
}

async function resolveCustomFieldCondition(
	configuracao: Extract<TCampaignFilterCondition, { tipo: "CAMPO_PERSONALIZADO" }>["configuracao"],
	context: TContext,
) {
	const field = await context.executor.query.customFields.findFirst({
		where: and(eq(customFields.id, configuracao.campoId), eq(customFields.organizacaoId, context.organizationId)),
		columns: { id: true, tipo: true },
	});
	context.stats.queries += 1;
	if (!field) {
		return configuracao.operador === "NAO_PREENCHIDO" ? new Set(await getAllOrganizationClientIds(context)) : new Set<string>();
	}

	const baseConditions = [
		eq(clientCustomFieldValues.organizacaoId, context.organizationId),
		eq(clientCustomFieldValues.campoId, field.id),
		...(context.restrictToClientIds ? [inArray(clientCustomFieldValues.clienteId, context.restrictToClientIds)] : []),
	];

	if (configuracao.operador === "PREENCHIDO" || configuracao.operador === "NAO_PREENCHIDO") {
		const rows = await context.executor
			.select({ clientId: clientCustomFieldValues.clienteId })
			.from(clientCustomFieldValues)
			.where(and(...baseConditions));
		track(context, rows);
		const filled = new Set(rows.map((row) => row.clientId));
		if (configuracao.operador === "PREENCHIDO") return filled;
		const universe = new Set(await getAllOrganizationClientIds(context));
		for (const clientId of filled) universe.delete(clientId);
		return universe;
	}

	const valores = configuracao.valores.map((valor) => valor.trim()).filter(Boolean);
	if (valores.length === 0) return new Set<string>();
	const matchesValues =
		field.tipo === "ESCOLHA_MULTIPLA"
			? sql`${clientCustomFieldValues.valor} ?| ${valores}::text[]`
			: sql`(${clientCustomFieldValues.valor} #>> '{}') IN (${sql.join(
					valores.map((valor) => sql`${valor}`),
					sql`, `,
				)})`;

	const rows = await context.executor
		.select({ clientId: clientCustomFieldValues.clienteId })
		.from(clientCustomFieldValues)
		.where(and(...baseConditions, configuracao.operador === "IGUAL" ? matchesValues : sql`NOT (${matchesValues})`));
	return new Set(track(context, rows).map((row) => row.clientId));
}

async function resolveCondition(condition: TCampaignFilterCondition, context: TContext): Promise<Set<string>> {
	if (condition.tipo === "LOCALIZAÇÃO") {
		const conditions = [eq(clients.organizacaoId, context.organizationId), ...clientIdRestriction(context)];
		if (condition.configuracao.estados?.length) conditions.push(inArray(clients.localizacaoEstado, condition.configuracao.estados));
		if (condition.configuracao.cidades?.length) conditions.push(inArray(clients.localizacaoCidade, condition.configuracao.cidades));
		if (condition.configuracao.bairros?.length) conditions.push(inArray(clients.localizacaoBairro, condition.configuracao.bairros));
		const rows = await context.executor
			.select({ id: clients.id })
			.from(clients)
			.where(and(...conditions));
		return new Set(track(context, rows).map((row) => row.id));
	}

	if (condition.tipo === "CAMPO_PERSONALIZADO") return resolveCustomFieldCondition(condition.configuracao, context);

	if (condition.tipo !== "TOP_COMPRADORES_PRODUTO") throw new LegacyUnsupportedConditionError(condition.tipo);

	const rows = await context.executor
		.select({ clientId: productClientReferences.clienteId })
		.from(productClientReferences)
		.where(
			and(
				eq(productClientReferences.organizacaoId, context.organizationId),
				eq(productClientReferences.produtoId, condition.configuracao.produtoId),
				eq(productClientReferences.janela, condition.configuracao.janela),
				gt(productClientReferences.rankingValor, 0),
				lte(productClientReferences.rankingValor, condition.configuracao.top),
				...(context.restrictToClientIds ? [inArray(productClientReferences.clienteId, context.restrictToClientIds)] : []),
			),
		);
	return new Set(track(context, rows).map((row) => row.clientId));
}

async function resolveNode(node: TCampaignFilters | TCampaignFilterTreeNode, context: TContext): Promise<Set<string>> {
	if (node.tipo === "CONDICAO") return resolveCondition(node.condicao, context);
	if (node.itens.length === 0) return new Set(await getAllOrganizationClientIds(context));

	if (node.operador === "NOT") {
		const universe = new Set(await getAllOrganizationClientIds(context));
		const [child] = node.itens;
		if (!child) return universe;
		const childSet = await resolveNode(child, context);
		for (const clientId of childSet) universe.delete(clientId);
		return universe;
	}

	const childSets = await Promise.all(node.itens.map((child: TCampaignFilterTreeNode) => resolveNode(child, context)));
	if (node.operador === "OR") return unionSets(childSets);
	let result = childSets[0] ?? new Set<string>();
	for (let index = 1; index < childSets.length; index += 1) result = intersectSets(result, childSets[index] ?? new Set<string>());
	return result;
}

/** Audiência como o resolvedor antigo a calculava (sem o filtro de comunicação pausada). */
export async function resolveLegacyCampaignAudienceClientIds({
	executor = db,
	organizationId,
	segmentations,
	filters,
	restrictToClientIds,
	stats = { queries: 0, rowsReturned: 0 },
}: {
	executor?: TExecutor;
	organizationId: string;
	segmentations?: string[] | null;
	filters?: TCampaignFilters | null;
	restrictToClientIds?: string[] | null;
	stats?: TLegacyAudienceStats;
}) {
	if (restrictToClientIds && restrictToClientIds.length === 0) return [];
	const normalizedSegmentations = Array.from(new Set((segmentations ?? []).map((value) => value?.trim()).filter((value): value is string => !!value)));
	const context: TContext = { executor, organizationId, restrictToClientIds: restrictToClientIds ?? null, stats };

	const [segmentationClientIds, filterClientIds] = await Promise.all([
		normalizedSegmentations.length > 0
			? context.executor
					.select({ id: clients.id })
					.from(clients)
					.where(
						and(eq(clients.organizacaoId, organizationId), inArray(clients.analiseRFMTitulo, normalizedSegmentations), ...clientIdRestriction(context)),
					)
					.then((rows) => track(context, rows).map((row) => row.id))
			: Promise.resolve<string[] | null>(null),
		!filters || filters.itens.length === 0 ? Promise.resolve<Set<string> | null>(null) : resolveNode(filters, context),
	]);

	const baseSet = segmentationClientIds ? new Set(segmentationClientIds) : new Set(await getAllOrganizationClientIds(context));
	if (!filterClientIds) return Array.from(baseSet);
	return Array.from(intersectSets(baseSet, filterClientIds));
}
