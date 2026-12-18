import { formatToCPForCNPJ } from "@/lib/formatting";
import { isValidCpfCnpj } from "@/lib/validation";
import type { TCustomFieldValueInput } from "@/schemas/custom-fields";
import type { DBTransaction } from "@/services/drizzle";
import { clientCustomFieldValues, clients, customFields } from "@/services/drizzle/schema";
import { and, eq, inArray } from "drizzle-orm";
import createHttpError from "http-errors";
import { type TNativeCustomFieldWriteThrough, resolveNativeCustomField } from "./native-catalog";
import { parseCustomFieldValue } from "./parse-value";

type SaveClientCustomFieldValuesParams = {
	trx: DBTransaction;
	organizacaoId: string;
	clienteId: string;
	valores: TCustomFieldValueInput[];
};

/**
 * Ponto de escrita único dos campos personalizados de um cliente. Toda superfície (assistente de
 * cadastro do ponto de interação, edição no CRM, importações) passa por aqui, para que a
 * validação e o write-through existam em um lugar só.
 *
 * Rejeita: campo inexistente, campo de outra organização, campo inativo, campo de outra entidade,
 * `campoId` repetido no mesmo payload e valor incompatível com o tipo/opções da definição.
 *
 * Campos nativos com `writeThrough` são gravados na coluna real de `clients` EM VEZ DE gerar
 * linha em `client_custom_field_values` — duas cópias do mesmo dado divergiriam.
 */
export async function saveClientCustomFieldValues({ trx, organizacaoId, clienteId, valores }: SaveClientCustomFieldValuesParams) {
	if (valores.length === 0) return { valoresGravados: 0, colunasAtualizadas: [] as TNativeCustomFieldWriteThrough[] };

	const fieldIds = valores.map((entry) => entry.campoId);
	const duplicatedFieldId = fieldIds.find((fieldId, index) => fieldIds.indexOf(fieldId) !== index);
	if (duplicatedFieldId) throw new createHttpError.BadRequest("O mesmo campo personalizado foi informado mais de uma vez.");

	const fieldDefinitions = await trx
		.select()
		.from(customFields)
		.where(and(eq(customFields.organizacaoId, organizacaoId), inArray(customFields.id, fieldIds)));
	const fieldDefinitionsById = new Map(fieldDefinitions.map((field) => [field.id, field]));

	const rowsToUpsert: (typeof clientCustomFieldValues.$inferInsert)[] = [];
	// Tipado por coluna (e não como Record<chave, unknown>) para que o UPDATE continue checado.
	const clientPatch: { dataNascimento?: Date; email?: string; cpfCnpj?: string } = {};

	for (const entry of valores) {
		const field = fieldDefinitionsById.get(entry.campoId);
		if (!field) throw new createHttpError.NotFound("Campo personalizado não encontrado para essa organização.");
		if (!field.ativo) throw new createHttpError.BadRequest(`O campo "${field.titulo}" está inativo e não aceita novos valores.`);
		if (field.entidade !== "CLIENTE") throw new createHttpError.BadRequest(`O campo "${field.titulo}" não pertence à entidade cliente.`);

		const parsedValue = parseCustomFieldValue({ field, valor: entry.valor });
		const nativeField = resolveNativeCustomField(field.chaveNativa);

		if (nativeField?.writeThrough === "dataNascimento") {
			clientPatch.dataNascimento = new Date(parsedValue as string);
			continue;
		}
		if (nativeField?.writeThrough === "email") {
			clientPatch.email = parsedValue as string;
			continue;
		}
		if (nativeField?.writeThrough === "cpfCnpj") {
			// O dígito verificador é checado aqui, e não em `parseValueForField`: a validação vale para
			// o documento, não para o tipo TEXTO. A coluna guarda o valor formatado — é o que o POI já
			// grava pela gaveta do cadastro rápido, e dois formatos na mesma coluna quebrariam a busca.
			const documento = parsedValue as string;
			if (!isValidCpfCnpj(documento)) throw new createHttpError.BadRequest(`CPF/CNPJ inválido para o campo "${field.titulo}".`);
			clientPatch.cpfCnpj = formatToCPForCNPJ(documento);
			continue;
		}

		rowsToUpsert.push({ organizacaoId, clienteId, campoId: field.id, valor: parsedValue });
	}

	// Um upsert por linha: cada campo tem um `valor` próprio, então um único INSERT ... VALUES
	// exigiria `excluded.valor` no SET. Os payloads são de poucos campos — a clareza vence.
	for (const row of rowsToUpsert) {
		await trx
			.insert(clientCustomFieldValues)
			.values(row)
			.onConflictDoUpdate({
				target: [clientCustomFieldValues.clienteId, clientCustomFieldValues.campoId],
				set: { valor: row.valor, dataAtualizacao: new Date() },
			});
	}

	const updatedColumns = Object.keys(clientPatch) as TNativeCustomFieldWriteThrough[];
	if (updatedColumns.length > 0) {
		// `clients` não tem coluna de atualização — só as colunas alvo do write-through mudam.
		await trx
			.update(clients)
			.set(clientPatch)
			.where(and(eq(clients.id, clienteId), eq(clients.organizacaoId, organizacaoId)));
	}

	return { valoresGravados: rowsToUpsert.length, colunasAtualizadas: updatedColumns };
}
