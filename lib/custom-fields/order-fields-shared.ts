import type { TCustomFieldOption, TCustomFieldValue } from "@/schemas/custom-fields";
import type { TCustomFieldTypeEnum } from "@/schemas/enums";
import type { TShopOrderFieldPlacement } from "@/schemas/shop";

// A parte das perguntas do pedido que o checkout (navegador) também usa: sem dependência de
// servidor. A validação e o retrato ficam em ./order-fields.ts.

export type TOrderFieldModality = TShopOrderFieldPlacement["modalidades"][number];

/** Uma pergunta pronta para a tela: a definição com a política da colocação. */
export type TOrderField = {
	campoId: string;
	chaveNativa: string | null;
	titulo: string;
	descricao: string | null;
	tipo: TCustomFieldTypeEnum;
	opcoes: TCustomFieldOption[];
	obrigatorio: boolean;
	modalidades: TOrderFieldModality[];
};

/** As perguntas que valem para a modalidade escolhida (descartáveis só na entrega, por exemplo). */
export function selectOrderFieldsForModality<T extends Pick<TOrderField, "modalidades">>(fields: T[], modalidade: TOrderFieldModality): T[] {
	return fields.filter((field) => field.modalidades.includes(modalidade));
}

/** Resposta em branco: string vazia, lista vazia ou ausente. Em pergunta opcional, não é gravada. */
export function isBlankOrderFieldAnswer(valor: TCustomFieldValue | null | undefined) {
	if (valor === null || valor === undefined) return true;
	if (typeof valor === "string") return valor.trim().length === 0;
	if (Array.isArray(valor)) return valor.length === 0;
	return false;
}

function formatDateValue(iso: string) {
	// DATA é gravada como ISO a partir de "aaaa-mm-dd" (meia-noite UTC): formatar em UTC devolve o
	// dia que a pessoa escolheu, e não o anterior em fuso negativo.
	return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

/** O texto legível de um valor já validado: o título da opção, não o código gravado. */
export function formatOrderFieldValueTitle({ field, valor }: { field: Pick<TOrderField, "tipo" | "opcoes">; valor: TCustomFieldValue }) {
	const optionTitle = (optionValue: string) => field.opcoes.find((option) => option.valor === optionValue)?.titulo ?? optionValue;
	switch (field.tipo) {
		case "ESCOLHA_UNICA":
			return optionTitle(String(valor));
		case "ESCOLHA_MULTIPLA":
			return (Array.isArray(valor) ? valor : [String(valor)]).map(optionTitle).join(", ");
		case "NUMERO":
			return typeof valor === "number" ? valor.toLocaleString("pt-BR") : String(valor);
		case "DATA":
			return formatDateValue(String(valor));
		default:
			return String(valor);
	}
}
