import type { TCustomFieldOption, TCustomFieldValue, TCustomFieldValueInput } from "@/schemas/custom-fields";
import type { TCustomFieldEntityEnum, TCustomFieldTypeEnum } from "@/schemas/enums";
import type { TShopOrderFieldPlacement } from "@/schemas/shop";
import createHttpError from "http-errors";
import { resolveNativeCustomField } from "./native-catalog";
import { type TOrderField, formatOrderFieldValueTitle, isBlankOrderFieldAnswer } from "./order-fields-shared";
import { parseCustomFieldValue } from "./parse-value";

export {
	formatOrderFieldValueTitle,
	isBlankOrderFieldAnswer,
	selectOrderFieldsForModality,
	type TOrderField,
	type TOrderFieldModality,
} from "./order-fields-shared";

/**
 * Perguntas do pedido: campos personalizados de VENDA colocados numa superfície de checkout.
 *
 * Três peças, cada uma no seu lugar (a mesma separação dos campos do cliente):
 * — definição (`custom_fields`, entidade VENDA): título, tipo, opções;
 * — colocação (`TShopOrderFieldPlacement`): obrigatoriedade e modalidades, por superfície;
 * — resposta (`sale_custom_field_values`): o valor e o retrato do que foi perguntado e respondido.
 *
 * Este módulo é puro: quem lê do banco passa as definições, quem grava recebe as linhas prontas.
 */

export type TOrderFieldDefinition = {
	id: string;
	entidade: TCustomFieldEntityEnum;
	chaveNativa: string | null;
	titulo: string;
	descricao: string | null;
	tipo: TCustomFieldTypeEnum;
	opcoes: TCustomFieldOption[] | null;
	ativo: boolean;
};

/**
 * Junta colocações e definições na ordem da colocação. Uma colocação cujo campo foi desativado,
 * não existe mais ou não é de VENDA sai calada: a configuração da loja é um jsonb sem FK, e uma
 * pergunta que sumiu não pode travar o checkout.
 */
export function buildOrderFields({
	placements,
	definitions,
}: {
	placements: TShopOrderFieldPlacement[];
	definitions: TOrderFieldDefinition[];
}): TOrderField[] {
	const definitionsById = new Map(definitions.map((definition) => [definition.id, definition]));
	return placements.flatMap((placement) => {
		const definition = definitionsById.get(placement.campoId);
		if (!definition || !definition.ativo || definition.entidade !== "VENDA") return [];
		return [
			{
				campoId: definition.id,
				chaveNativa: definition.chaveNativa,
				titulo: definition.titulo,
				descricao: definition.descricao,
				tipo: definition.tipo,
				opcoes: definition.opcoes ?? [],
				obrigatorio: placement.obrigatorio,
				modalidades: placement.modalidades,
			},
		];
	});
}

export type TOrderFieldAnswerRow = {
	campoId: string;
	valor: TCustomFieldValue;
	campoTitulo: string;
	valorTitulo: string;
};

/**
 * Valida as respostas contra as perguntas da modalidade e devolve as linhas a gravar, com o
 * retrato. Recusa: pergunta obrigatória sem resposta, campo repetido e valor fora do tipo/opções.
 * Resposta a uma pergunta que não vale para este pedido (outra modalidade, retirada da loja
 * depois que o carrinho foi montado) é ignorada — o navegador pode estar com a configuração velha.
 */
export function resolveOrderFieldAnswers({ fields, answers }: { fields: TOrderField[]; answers: TCustomFieldValueInput[] }): TOrderFieldAnswerRow[] {
	const answeredIds = answers.map((answer) => answer.campoId);
	if (answeredIds.some((campoId, index) => answeredIds.indexOf(campoId) !== index)) {
		throw new createHttpError.BadRequest("A mesma pergunta do pedido foi respondida mais de uma vez.");
	}
	const answersById = new Map(answers.map((answer) => [answer.campoId, answer.valor]));

	return fields.flatMap((field) => {
		const valor = answersById.get(field.campoId);
		if (isBlankOrderFieldAnswer(valor)) {
			if (field.obrigatorio) throw new createHttpError.BadRequest(`Responda "${field.titulo}" para enviar o pedido.`);
			return [];
		}
		const parsedValue = parseCustomFieldValue({ field, valor: valor as TCustomFieldValue });
		return [
			{
				campoId: field.campoId,
				valor: parsedValue,
				campoTitulo: field.titulo,
				valorTitulo: formatOrderFieldValueTitle({ field, valor: parsedValue }),
			},
		];
	});
}

/**
 * Uma resposta em uma linha, para superfícies apertadas (ticket de preparo, mensagem): o rótulo
 * curto do catálogo nativo quando existe ("SEM DESCARTÁVEIS"), senão "Pergunta: resposta".
 */
export function summarizeOrderFieldAnswer({
	campoTitulo,
	valorTitulo,
	valor,
	chaveNativa,
}: {
	campoTitulo: string;
	valorTitulo: string;
	valor: TCustomFieldValue;
	chaveNativa?: string | null;
}) {
	const resumo = typeof valor === "string" ? resolveNativeCustomField(chaveNativa)?.resumos?.[valor] : undefined;
	if (resumo) return resumo;
	return `${campoTitulo.trim().replace(/[?:]\s*$/, "")}: ${valorTitulo}`;
}
