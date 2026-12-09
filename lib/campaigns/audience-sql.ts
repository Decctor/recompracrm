import { cashbackProgramBalances, clientCustomFieldValues, clients, clientTagReferences, productClientReferences } from "@/services/drizzle/schema";
import type {
	TCampaignAudienceSliceFilterConfig,
	TCampaignClientMetricFilterConfig,
	TCampaignFilterCondition,
	TCampaignFilterTreeNode,
	TCampaignFilters,
	TCampaignFiltersTree,
} from "@/schemas/campaigns";
import { and, eq, gt, inArray, lte, not, or, sql, type SQL } from "drizzle-orm";

/**
 * Árvore de filtros de campanha → um predicado SQL sobre `clients`.
 *
 * A audiência inteira sai de UMA consulta (`select id from clients where org and … and <predicado>`):
 * E/OU/NÃO são os do próprio Postgres, e o que mora fora de `clients` (produto, campo
 * personalizado, tag, saldo do clube) entra como subconsulta correlacionada. O resolvedor anterior
 * fazia uma consulta por condição, baixava os ids de cada uma e cruzava os conjuntos em memória.
 *
 * Toda folha é booleana de dois valores (`coalesce(…, false)` ou EXISTS): um NULL dentro de um NÃO
 * excluiria o cliente dos dois lados, e o resolvedor de conjuntos sempre tratou "não satisfaz"
 * como "está no complemento". Ex.: cliente sem estado cadastrado está em NÃO(estado = MG).
 *
 * Puro: não consulta o banco. O tipo dos campos personalizados citados vem de fora
 * (`collectCustomFieldIds` + uma leitura), porque decide o SQL sobre o jsonb.
 */

export type TCampaignAudienceSqlContext = {
	organizationId: string;
	/** Tipo de cada campo personalizado citado na árvore, por id. Ausente = campo apagado/de outra organização. */
	customFieldTypes: Map<string, string>;
	/** Momento de referência das métricas em dias; injetável para testes. */
	now?: Date;
};

type TNode = TCampaignFilters | TCampaignFiltersTree | TCampaignFilterTreeNode;

const TRUE = sql`true`;
const FALSE = sql`false`;
const DAY_MS = 24 * 60 * 60 * 1000;

function twoValued(condition: SQL) {
	return sql`coalesce(${condition}, false)`;
}

export function collectCustomFieldIds(node: TNode): string[] {
	const ids = new Set<string>();
	const walk = (current: TNode) => {
		if (current.tipo === "CONDICAO") {
			if (current.condicao.tipo === "CAMPO_PERSONALIZADO") ids.add(current.condicao.configuracao.campoId);
			return;
		}
		for (const child of current.itens as TCampaignFilterTreeNode[]) walk(child);
	};
	walk(node);
	return Array.from(ids);
}

export function buildCampaignFilterCondition(node: TNode, context: TCampaignAudienceSqlContext): SQL {
	if (node.tipo === "CONDICAO") return buildConditionSql(node.condicao, context);

	const items = node.itens as TCampaignFilterTreeNode[];
	if (items.length === 0) return TRUE;

	if (node.operador === "NOT") {
		const [child] = items;
		return child ? sql`(not ${buildCampaignFilterCondition(child, context)})` : TRUE;
	}

	const parts = items.map((child) => buildCampaignFilterCondition(child, context));
	return (node.operador === "OR" ? or(...parts) : and(...parts)) ?? TRUE;
}

function buildConditionSql(condition: TCampaignFilterCondition, context: TCampaignAudienceSqlContext): SQL {
	switch (condition.tipo) {
		case "LOCALIZAÇÃO": {
			const { estados, cidades, bairros } = condition.configuracao;
			const parts: SQL[] = [];
			if (estados?.length) parts.push(inArray(clients.localizacaoEstado, estados));
			if (cidades?.length) parts.push(inArray(clients.localizacaoCidade, cidades));
			if (bairros?.length) parts.push(inArray(clients.localizacaoBairro, bairros));
			if (parts.length === 0) return TRUE;
			return twoValued(and(...parts) as SQL);
		}
		case "TOP_COMPRADORES_PRODUTO": {
			const { produtoId, janela, top } = condition.configuracao;
			return sql`exists (select 1 from ${productClientReferences} where ${and(
				eq(productClientReferences.clienteId, clients.id),
				eq(productClientReferences.organizacaoId, context.organizationId),
				eq(productClientReferences.produtoId, produtoId),
				eq(productClientReferences.janela, janela),
				gt(productClientReferences.rankingValor, 0),
				lte(productClientReferences.rankingValor, top),
			)})`;
		}
		case "CAMPO_PERSONALIZADO":
			return buildCustomFieldSql(condition.configuracao, context);
		case "METRICA_CLIENTE":
			return buildClientMetricSql(condition.configuracao, context);
		case "FATIA":
			return buildAudienceSliceSql(condition.configuracao);
		case "TAG": {
			const tagIds = condition.configuracao.tagIds.filter(Boolean);
			if (tagIds.length === 0) return FALSE;
			return sql`exists (select 1 from ${clientTagReferences} where ${and(
				eq(clientTagReferences.clienteId, clients.id),
				eq(clientTagReferences.organizacaoId, context.organizationId),
				inArray(clientTagReferences.clienteTagId, tagIds),
			)})`;
		}
	}
}

/**
 * Nome da divisão como entra no sorteio: sem espaços nas pontas e sem diferença de caixa, para que
 * "Reinauguração" e "reinauguração " digitados em campanhas diferentes caiam na mesma divisão.
 */
export function normalizeAudienceSliceSeed(semente: string) {
	return semente.trim().toLowerCase();
}

/**
 * Posição do cliente na divisão, de 0 a 99: os 28 primeiros bits do md5 de `id:semente`, módulo 100.
 * md5 e não `hashtext`, que o Postgres não promete manter entre versões — uma atualização no meio
 * das ondas reembaralharia a base. Depende só do id, então não muda com compra, cadastro ou
 * segmento: a mesma pessoa fica na mesma onda de quarta a sexta, e faixas que não se cruzam nunca
 * dividem cliente. Espelho em JS: `audienceSliceBucket` (audience-sql.test.ts).
 */
export function buildAudienceSliceSql(configuracao: TCampaignAudienceSliceFilterConfig): SQL {
	const inicio = Math.max(0, Math.min(100, Math.floor(configuracao.inicio)));
	const fim = Math.max(0, Math.min(100, Math.floor(configuracao.fim)));
	if (fim <= inicio) return FALSE;
	if (inicio === 0 && fim === 100) return TRUE;
	const seed = normalizeAudienceSliceSeed(configuracao.semente);
	const bucket = sql`(('x' || substr(md5(${clients.id} || ':' || ${seed}::text), 1, 7))::bit(28)::int % 100)`;
	return sql`(${bucket} >= ${inicio} and ${bucket} < ${fim})`;
}

/**
 * Mesma semântica de sempre (docs/dev-planning/survey-campaigns-plan.md §9.1): PREENCHIDO = existe
 * linha; NAO_PREENCHIDO = não existe; IGUAL/DIFERENTE só alcançam quem tem linha. Campo apagado:
 * ninguém satisfaz, e NAO_PREENCHIDO vale para todos.
 */
function buildCustomFieldSql(
	configuracao: Extract<TCampaignFilterCondition, { tipo: "CAMPO_PERSONALIZADO" }>["configuracao"],
	context: TCampaignAudienceSqlContext,
): SQL {
	const fieldType = context.customFieldTypes.get(configuracao.campoId);
	if (!fieldType) return configuracao.operador === "NAO_PREENCHIDO" ? TRUE : FALSE;

	const rowOfClient = and(
		eq(clientCustomFieldValues.clienteId, clients.id),
		eq(clientCustomFieldValues.organizacaoId, context.organizationId),
		eq(clientCustomFieldValues.campoId, configuracao.campoId),
	) as SQL;
	const existsRow = (extra?: SQL) => sql`exists (select 1 from ${clientCustomFieldValues} where ${extra ? and(rowOfClient, extra) : rowOfClient})`;

	if (configuracao.operador === "PREENCHIDO") return existsRow();
	if (configuracao.operador === "NAO_PREENCHIDO") return sql`(not ${existsRow()})`;

	const valores = configuracao.valores.map((valor) => valor.trim()).filter(Boolean);
	if (valores.length === 0) return FALSE;
	const matchesValues =
		fieldType === "ESCOLHA_MULTIPLA"
			? sql`${clientCustomFieldValues.valor} ?| ${valores}::text[]`
			: sql`(${clientCustomFieldValues.valor} #>> '{}') in (${sql.join(
					valores.map((valor) => sql`${valor}`),
					sql`, `,
				)})`;
	return existsRow(configuracao.operador === "IGUAL" ? matchesValues : sql`not (${matchesValues})`);
}

/**
 * Faixa inclusiva sobre uma métrica. Pedidos e valor total contam zero para quem nunca comprou (é
 * dado, não ausência); ticket médio, datas e saldo ficam nulos e não satisfazem faixa nenhuma.
 *
 * "Dias desde" é a idade inteira (piso) do evento: d ≥ N ⇔ data ≤ agora − N dias, e
 * d ≤ M ⇔ data > agora − (M + 1) dias. Comparar a coluna com uma constante, em vez de calcular a
 * idade de cada linha, deixa o índice de (org, data) utilizável.
 */
export function buildClientMetricSql(configuracao: TCampaignClientMetricFilterConfig, context: TCampaignAudienceSqlContext): SQL {
	const minimo = typeof configuracao.minimo === "number" ? configuracao.minimo : null;
	const maximo = typeof configuracao.maximo === "number" ? configuracao.maximo : null;
	if (minimo === null && maximo === null) return TRUE;

	if (configuracao.metrica === "DIAS_DESDE_ULTIMA_COMPRA" || configuracao.metrica === "DIAS_DESDE_PRIMEIRA_COMPRA") {
		const column = configuracao.metrica === "DIAS_DESDE_ULTIMA_COMPRA" ? clients.ultimaCompraData : clients.primeiraCompraData;
		const now = (context.now ?? new Date()).getTime();
		const parts: SQL[] = [];
		if (minimo !== null) parts.push(lte(column, new Date(now - Math.ceil(minimo) * DAY_MS)));
		if (maximo !== null) parts.push(gt(column, new Date(now - (Math.floor(maximo) + 1) * DAY_MS)));
		return twoValued(and(...parts) as SQL);
	}

	if (configuracao.metrica === "SALDO_CASHBACK") {
		// Semi-join, não subconsulta por cliente: uma passada agregada pelos saldos da organização
		// (índice org+cliente+programa) em vez de uma busca por cliente — na maior base (17,7 mil
		// clientes) o servidor caiu de 133 ms para 52 ms (bench:campaign-audience). Soma dos programas
		// (na prática um só); sem linha = fora do clube.
		const balance = roundToCents(sql`sum(${cashbackProgramBalances.saldoValorDisponivel})`);
		const having: SQL[] = [];
		if (minimo !== null) having.push(sql`${balance} >= ${minimo}`);
		if (maximo !== null) having.push(sql`${balance} <= ${maximo}`);
		return sql`${clients.id} in (select ${cashbackProgramBalances.clienteId} from ${cashbackProgramBalances} where ${eq(
			cashbackProgramBalances.organizacaoId,
			context.organizationId,
		)} group by ${cashbackProgramBalances.clienteId} having ${and(...having)})`;
	}

	const value = clientMetricExpression(configuracao.metrica);
	const parts: SQL[] = [];
	if (minimo !== null) parts.push(sql`${value} >= ${minimo}`);
	if (maximo !== null) parts.push(sql`${value} <= ${maximo}`);
	return twoValued(and(...parts) as SQL);
}

/**
 * Valores em dinheiro (e saldo) comparam arredondados em centavos, como a tela os mostra. As colunas
 * são double precision acumuladas venda a venda: um saldo exibido como R$ 10,00 estava gravado como
 * 9.999999999999998 e ficava de fora de "saldo ≥ 10".
 */
function roundToCents(value: SQL) {
	return sql`round((${value})::numeric, 2)`;
}

function clientMetricExpression(metrica: "TOTAL_PEDIDOS" | "VALOR_TOTAL" | "TICKET_MEDIO"): SQL {
	switch (metrica) {
		case "TOTAL_PEDIDOS":
			return sql`coalesce(${clients.metadataTotalCompras}, 0)`;
		case "VALOR_TOTAL":
			return roundToCents(sql`coalesce(${clients.metadataValorTotalCompras}, 0)`);
		case "TICKET_MEDIO":
			return roundToCents(sql`${clients.metadataValorTotalCompras} / nullif(${clients.metadataTotalCompras}, 0)`);
	}
}
