import { type DBTransaction, db } from "@/services/drizzle";
import { clients, customFields } from "@/services/drizzle/schema";
import type { TCampaignFilters } from "@/schemas/campaigns";
import { buildCampaignFilterCondition, collectCustomFieldIds } from "@/lib/campaigns/audience-sql";
import { and, count, eq, inArray, isNotNull, sql, type SQL } from "drizzle-orm";

type TCampaignAudienceExecutor = typeof db | DBTransaction;

type TResolveCampaignAudienceClientIdsParams = {
	executor?: TCampaignAudienceExecutor;
	organizationId: string;
	segmentations?: string[] | null;
	filters?: TCampaignFilters | null;
	/**
	 * Restringe a resolução a estes clientes. Quem só precisa saber se UM cliente pertence à
	 * audiência (gatilhos de venda no POI e na ingestão) não deve materializar a organização
	 * inteira — antes, cada venda baixava todos os ids da org uma vez por campanha, e isso era a
	 * maior fonte de egress do banco. A restrição entra no mesmo WHERE do predicado da árvore, então
	 * o resultado é exatamente `audiência completa ∩ restrição`.
	 * Ausente = audiência completa (expansão de disparo, preview, públicos da Meta).
	 */
	restrictToClientIds?: string[] | null;
};

type TCampaignAudiencePreview = {
	totalClients: number;
	bySegment: Record<string, number>;
	clientsWithoutRfm: number;
};

type TCampaignAudienceSource = {
	id: string;
	segmentacoes?: Array<{ segmentacao: string | null }>;
	filtros?: TCampaignFilters | null;
};

function uniqueNonEmptyStrings(values: Array<string | null | undefined>) {
	return Array.from(new Set(values.map((value) => value?.trim()).filter((value): value is string => !!value)));
}

async function mapWithConcurrency<TInput, TOutput>(items: TInput[], concurrency: number, mapper: (item: TInput) => Promise<TOutput>) {
	const results: TOutput[] = [];
	for (let index = 0; index < items.length; index += concurrency) {
		const slice = items.slice(index, index + concurrency);
		results.push(...(await Promise.all(slice.map(mapper))));
	}
	return results;
}

function isEffectivelyEmptyFilters(filters: TCampaignFilters | null | undefined): filters is null | undefined {
	return !filters || filters.itens.length === 0;
}

/**
 * Predicado completo da audiência sobre `clients`: organização, restrição, segmentações RFM e a
 * árvore de filtros compilada (lib/campaigns/audience-sql.ts). A única leitura extra é o tipo dos
 * campos personalizados citados, e só quando a árvore cita algum.
 */
export async function buildCampaignAudienceWhere({
	executor = db,
	organizationId,
	segmentations,
	filters,
	restrictToClientIds,
}: TResolveCampaignAudienceClientIdsParams) {
	const conditions: SQL[] = [eq(clients.organizacaoId, organizationId)];
	if (restrictToClientIds) conditions.push(inArray(clients.id, restrictToClientIds));

	const normalizedSegmentations = uniqueNonEmptyStrings(segmentations ?? []);
	if (normalizedSegmentations.length > 0) conditions.push(inArray(clients.analiseRFMTitulo, normalizedSegmentations));

	if (!isEffectivelyEmptyFilters(filters)) {
		const customFieldIds = collectCustomFieldIds(filters);
		const customFieldRows =
			customFieldIds.length > 0
				? await executor
						.select({ id: customFields.id, tipo: customFields.tipo })
						.from(customFields)
						.where(and(eq(customFields.organizacaoId, organizationId), inArray(customFields.id, customFieldIds)))
				: [];
		conditions.push(
			buildCampaignFilterCondition(filters, {
				organizationId,
				customFieldTypes: new Map(customFieldRows.map((row) => [row.id, row.tipo])),
			}),
		);
	}

	return and(...conditions) as SQL;
}

export async function resolveCampaignAudienceClientIds(params: TResolveCampaignAudienceClientIdsParams) {
	// Restrição vazia = audiência vazia por construção; não vale nenhuma consulta.
	if (params.restrictToClientIds && params.restrictToClientIds.length === 0) return [];
	const executor = params.executor ?? db;
	const where = await buildCampaignAudienceWhere(params);
	const rows = await executor.select({ id: clients.id }).from(clients).where(where);
	return rows.map((row) => row.id);
}

/**
 * Remove clientes com comunicação pausada (`clients.comunicacaoPausadaAte` no futuro) de uma
 * lista de destinatários. A pausa é um opt-out de DISPARO, não de pertencimento a audiência:
 * vale para todo enqueue de campanha (e para a fila da carteira do vendedor), mas não para
 * preview de audiência nem para sincronização de públicos de anúncios.
 */
export async function filterCommunicationPausedClientIds({
	executor = db,
	organizationId,
	clientIds,
}: {
	executor?: TCampaignAudienceExecutor;
	organizationId: string;
	clientIds: string[];
}) {
	if (clientIds.length === 0) return clientIds;

	const pausedRows = await executor
		.select({ id: clients.id })
		.from(clients)
		.where(
			and(
				eq(clients.organizacaoId, organizationId),
				inArray(clients.id, clientIds),
				isNotNull(clients.comunicacaoPausadaAte),
				sql`${clients.comunicacaoPausadaAte} > now()`,
			),
		);
	if (pausedRows.length === 0) return clientIds;

	const pausedIds = new Set(pausedRows.map((row) => row.id));
	return clientIds.filter((clientId) => !pausedIds.has(clientId));
}

export async function resolveCampaignAudienceClientIdsForCampaign({
	executor = db,
	organizationId,
	campaign,
	restrictToClientIds,
}: {
	executor?: TCampaignAudienceExecutor;
	organizationId: string;
	campaign: TCampaignAudienceSource;
	restrictToClientIds?: string[] | null;
}) {
	const clientIds = await resolveCampaignAudienceClientIds({
		executor,
		organizationId,
		segmentations:
			campaign.segmentacoes?.map((segmentation) => segmentation.segmentacao).filter((segmentacao): segmentacao is string => !!segmentacao) ?? [],
		filters: campaign.filtros,
		restrictToClientIds,
	});

	// Enqueue de campanha nunca alcança clientes com comunicação pausada.
	return filterCommunicationPausedClientIds({ executor, organizationId, clientIds });
}

/**
 * Audiências por campanha. Para gatilhos de venda passe `restrictToClientIds` com os clientes da
 * venda/lote: os conjuntos passam a conter só esses clientes, e é só isso que
 * `campaignAudienceIncludesClient` consulta.
 */
export async function resolveCampaignAudiencesByCampaignId({
	executor = db,
	organizationId,
	campaigns,
	concurrency = 5,
	restrictToClientIds,
}: {
	executor?: TCampaignAudienceExecutor;
	organizationId: string;
	campaigns: TCampaignAudienceSource[];
	concurrency?: number;
	restrictToClientIds?: string[] | null;
}) {
	const entries = await mapWithConcurrency(campaigns, concurrency, async (campaign) => {
		const clientIds = await resolveCampaignAudienceClientIdsForCampaign({
			executor,
			organizationId,
			campaign,
			restrictToClientIds,
		});

		return [campaign.id, new Set(clientIds)] as const;
	});

	return new Map(entries);
}

export function campaignAudienceHasClient(audiencesByCampaignId: Map<string, Set<string>>, campaignId: string, clientId: string | null) {
	if (!clientId) return false;
	return audiencesByCampaignId.get(campaignId)?.has(clientId) ?? false;
}

export async function countCampaignAudienceClients(params: TResolveCampaignAudienceClientIdsParams) {
	if (params.restrictToClientIds && params.restrictToClientIds.length === 0) return 0;
	const executor = params.executor ?? db;
	const [row] = await executor
		.select({ qty: count() })
		.from(clients)
		.where(await buildCampaignAudienceWhere(params));
	return Number(row?.qty ?? 0);
}

/** Contagem por segmento direto no banco: a prévia não baixa nenhum id. */
export async function previewCampaignAudience({
	executor = db,
	organizationId,
	segmentations,
	filters,
}: TResolveCampaignAudienceClientIdsParams): Promise<TCampaignAudiencePreview> {
	const grouped = await executor
		.select({
			titulo: clients.analiseRFMTitulo,
			qty: count(),
		})
		.from(clients)
		.where(await buildCampaignAudienceWhere({ executor, organizationId, segmentations, filters }))
		.groupBy(clients.analiseRFMTitulo);

	const bySegment: Record<string, number> = {};
	let totalClients = 0;
	let clientsWithoutRfm = 0;

	for (const row of grouped) {
		const qty = Number(row.qty);
		totalClients += qty;
		if (!row.titulo || row.titulo === "") {
			clientsWithoutRfm += qty;
			continue;
		}

		bySegment[row.titulo] = qty;
	}

	return { totalClients, bySegment, clientsWithoutRfm };
}
