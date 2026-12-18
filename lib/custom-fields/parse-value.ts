import type { TCustomFieldOption, TCustomFieldValue } from "@/schemas/custom-fields";
import type { TCustomFieldTypeEnum } from "@/schemas/enums";
import createHttpError from "http-errors";

/** O que a validação precisa da definição — sem banco, para ser usada (e testada) em qualquer lugar. */
export type TCustomFieldValueDefinition = {
	titulo: string;
	tipo: TCustomFieldTypeEnum;
	opcoes: TCustomFieldOption[] | null;
};

/**
 * Normaliza e valida um valor contra a definição do campo. Devolve o valor no formato canônico
 * que será gravado (jsonb ou coluna real): DATA vira ISO string, NUMERO vira number, escolhas
 * ficam restritas às opções declaradas.
 */
export function parseCustomFieldValue({ field, valor }: { field: TCustomFieldValueDefinition; valor: TCustomFieldValue }): TCustomFieldValue {
	const optionValues = (field.opcoes ?? []).map((option) => option.valor);

	switch (field.tipo) {
		case "ESCOLHA_UNICA": {
			if (typeof valor !== "string") throw new createHttpError.BadRequest(`O campo "${field.titulo}" espera uma única opção.`);
			if (!optionValues.includes(valor)) throw new createHttpError.BadRequest(`Opção inválida para o campo "${field.titulo}".`);
			return valor;
		}
		case "ESCOLHA_MULTIPLA": {
			if (!Array.isArray(valor)) throw new createHttpError.BadRequest(`O campo "${field.titulo}" espera uma lista de opções.`);
			for (const item of valor) {
				if (typeof item !== "string" || !optionValues.includes(item)) {
					throw new createHttpError.BadRequest(`Opção inválida para o campo "${field.titulo}".`);
				}
			}
			// Duplicatas viram ruído em contagens de segmentação; a ordem declarada é a canônica.
			return optionValues.filter((option) => valor.includes(option));
		}
		case "TEXTO": {
			if (typeof valor !== "string") throw new createHttpError.BadRequest(`O campo "${field.titulo}" espera um texto.`);
			const trimmedValue = valor.trim();
			if (!trimmedValue) throw new createHttpError.BadRequest(`O campo "${field.titulo}" não pode ficar vazio.`);
			return trimmedValue;
		}
		case "NUMERO": {
			const numericValue = typeof valor === "number" ? valor : typeof valor === "string" ? Number(valor) : Number.NaN;
			if (!Number.isFinite(numericValue)) throw new createHttpError.BadRequest(`O campo "${field.titulo}" espera um número.`);
			return numericValue;
		}
		case "DATA": {
			if (typeof valor !== "string") throw new createHttpError.BadRequest(`O campo "${field.titulo}" espera uma data.`);
			const parsedDate = new Date(valor);
			if (Number.isNaN(parsedDate.getTime())) throw new createHttpError.BadRequest(`Data inválida para o campo "${field.titulo}".`);
			return parsedDate.toISOString();
		}
		default:
			throw new createHttpError.BadRequest(`Tipo não suportado para o campo "${field.titulo}".`);
	}
}
