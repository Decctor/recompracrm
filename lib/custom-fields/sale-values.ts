import type { TShopOrderFieldPlacement } from "@/schemas/shop";
import { type DBTransaction, db } from "@/services/drizzle";
import { customFields, saleCustomFieldValues } from "@/services/drizzle/schema";
import { and, asc, eq, inArray } from "drizzle-orm";
import { type TOrderField, type TOrderFieldAnswerRow, buildOrderFields, summarizeOrderFieldAnswer } from "./order-fields";

/**
 * Leitura e escrita das perguntas do pedido (campos personalizados de VENDA). A regra mora em
 * `./order-fields.ts` (puro, testado); aqui só o acesso ao banco.
 */

/**
 * As perguntas colocadas numa superfície, com as definições vivas. Sem colocação, não consulta:
 * a maioria das lojas não pergunta nada e não deve pagar por isso.
 */
export async function loadOrderFields({
	organizacaoId,
	placements,
}: {
	organizacaoId: string;
	placements: TShopOrderFieldPlacement[];
}): Promise<TOrderField[]> {
	if (placements.length === 0) return [];
	const definitions = await db
		.select({
			id: customFields.id,
			entidade: customFields.entidade,
			chaveNativa: customFields.chaveNativa,
			titulo: customFields.titulo,
			descricao: customFields.descricao,
			tipo: customFields.tipo,
			opcoes: customFields.opcoes,
			ativo: customFields.ativo,
		})
		.from(customFields)
		.where(
			and(
				eq(customFields.organizacaoId, organizacaoId),
				inArray(
					customFields.id,
					placements.map((placement) => placement.campoId),
				),
			),
		);
	return buildOrderFields({ placements, definitions });
}

/**
 * Ponto de escrita único das respostas do pedido. Recebe as linhas já validadas por
 * `resolveOrderFieldAnswers` — a validação acontece antes de qualquer gravação do pedido, para que
 * uma resposta inválida recuse o pedido inteiro em vez de deixar uma venda pela metade.
 */
export async function saveSaleCustomFieldValues({
	trx,
	organizacaoId,
	vendaId,
	rows,
}: {
	trx: DBTransaction;
	organizacaoId: string;
	vendaId: string;
	rows: TOrderFieldAnswerRow[];
}) {
	if (rows.length === 0) return;
	await trx.insert(saleCustomFieldValues).values(
		rows.map((row, ordem) => ({
			organizacaoId,
			vendaId,
			ordem,
			campoId: row.campoId,
			valor: row.valor,
			campoTitulo: row.campoTitulo,
			valorTitulo: row.valorTitulo,
		})),
	);
}

export type TSaleOrderFieldAnswer = {
	campoId: string | null;
	campoTitulo: string;
	valorTitulo: string;
	/** Uma linha só, para ticket e mensagem ("SEM DESCARTÁVEIS" ou "Pergunta: resposta"). */
	resumo: string;
};

/** As respostas de um pedido, na ordem em que foram gravadas (a ordem das perguntas). */
export async function loadSaleOrderFieldAnswers({
	organizacaoId,
	vendaId,
}: {
	organizacaoId: string;
	vendaId: string;
}): Promise<TSaleOrderFieldAnswer[]> {
	const rows = await db
		.select({
			campoId: saleCustomFieldValues.campoId,
			valor: saleCustomFieldValues.valor,
			campoTitulo: saleCustomFieldValues.campoTitulo,
			valorTitulo: saleCustomFieldValues.valorTitulo,
			chaveNativa: customFields.chaveNativa,
		})
		.from(saleCustomFieldValues)
		.leftJoin(customFields, eq(customFields.id, saleCustomFieldValues.campoId))
		.where(and(eq(saleCustomFieldValues.organizacaoId, organizacaoId), eq(saleCustomFieldValues.vendaId, vendaId)))
		.orderBy(asc(saleCustomFieldValues.ordem));
	return rows.map((row) => ({
		campoId: row.campoId,
		campoTitulo: row.campoTitulo,
		valorTitulo: row.valorTitulo,
		resumo: summarizeOrderFieldAnswer(row),
	}));
}

/**
 * O resumo de uma linha das respostas de vários pedidos de uma vez (quadro de preparo). Uma
 * consulta para a lista inteira; pedido sem resposta não aparece no mapa.
 */
export async function loadSaleOrderFieldAnswerSummaries({
	organizacaoId,
	vendaIds,
}: {
	organizacaoId: string;
	vendaIds: string[];
}): Promise<Map<string, string[]>> {
	const summaries = new Map<string, string[]>();
	if (vendaIds.length === 0) return summaries;
	const rows = await db
		.select({
			vendaId: saleCustomFieldValues.vendaId,
			valor: saleCustomFieldValues.valor,
			campoTitulo: saleCustomFieldValues.campoTitulo,
			valorTitulo: saleCustomFieldValues.valorTitulo,
			chaveNativa: customFields.chaveNativa,
		})
		.from(saleCustomFieldValues)
		.leftJoin(customFields, eq(customFields.id, saleCustomFieldValues.campoId))
		.where(and(eq(saleCustomFieldValues.organizacaoId, organizacaoId), inArray(saleCustomFieldValues.vendaId, vendaIds)))
		.orderBy(asc(saleCustomFieldValues.ordem));
	for (const row of rows) {
		const list = summaries.get(row.vendaId) ?? [];
		list.push(summarizeOrderFieldAnswer(row));
		summaries.set(row.vendaId, list);
	}
	return summaries;
}
