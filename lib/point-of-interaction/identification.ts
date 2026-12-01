import { formatToPhone } from "@/lib/formatting";
import { isValidCNPJ, isValidCPF } from "@/lib/validation";
import type { TPoiIdentificationKeyEnum } from "@/schemas/enums";
import type { TOrganizationPoiConfig } from "@/schemas/organizations";

/**
 * Como o cliente se identifica no ponto de interação: por telefone (o padrão de sempre) ou por
 * CPF/CNPJ, quando a organização prefere. A chave é uma escolha da organização, nunca deduzida do
 * que foi digitado: telefone celular e CPF têm os mesmos 11 dígitos.
 *
 * Telas e rotas leem tudo daqui — tamanho, completude, máscara e textos — para que o totem, o
 * celular e o lançamento pelo painel não decidam cada um à sua maneira.
 */

/** Toda organização que nunca configurou nada identifica por telefone, sem backfill. */
export const DEFAULT_POI_IDENTIFICATION_KEY: TPoiIdentificationKeyEnum = "TELEFONE";

export function resolvePoiIdentificationKey(poiConfiguracao: TOrganizationPoiConfig | null | undefined): TPoiIdentificationKeyEnum {
	return poiConfiguracao?.identificacao?.chave ?? DEFAULT_POI_IDENTIFICATION_KEY;
}

const MAX_IDENTIFIER_DIGITS: Record<TPoiIdentificationKeyEnum, number> = {
	TELEFONE: 11,
	// CNPJ. Um CPF termina em 11 e já é aceito ali.
	CPF_CNPJ: 14,
};

export function getPoiIdentifierMaxDigits(key: TPoiIdentificationKeyEnum): number {
	return MAX_IDENTIFIER_DIGITS[key];
}

/** Só dígitos, cortados no tamanho máximo da chave. */
export function sanitizePoiIdentifierDigits(key: TPoiIdentificationKeyEnum, value: string): string {
	return value.replace(/\D/g, "").slice(0, MAX_IDENTIFIER_DIGITS[key]);
}

export type TPoiIdentifierStatus = "INCOMPLETE" | "COMPLETE" | "INVALID";

/**
 * Telefone: completo com 11 dígitos, como sempre foi (o DDD não é validado aqui).
 *
 * Documento: completo quando os dígitos verificadores batem — 11 para CPF, 14 para CNPJ. Um CPF
 * digitado errado nem chega ao banco. Com 11 dígitos que não formam um CPF, o status é INVALID,
 * mas o teclado continua aberto: pode ser o começo de um CNPJ.
 */
export function resolvePoiIdentifierStatus(key: TPoiIdentificationKeyEnum, digits: string): TPoiIdentifierStatus {
	if (key === "TELEFONE") return digits.length === 11 ? "COMPLETE" : "INCOMPLETE";
	if (digits.length === 11) return isValidCPF(digits) ? "COMPLETE" : "INVALID";
	if (digits.length === 14) return isValidCNPJ(digits) ? "COMPLETE" : "INVALID";
	return "INCOMPLETE";
}

export function isPoiIdentifierComplete(key: TPoiIdentificationKeyEnum, digits: string): boolean {
	return resolvePoiIdentifierStatus(key, digits) === "COMPLETE";
}

/** Mensagem para um identificador que não fecha, ou `null`. */
export function getPoiIdentifierError(key: TPoiIdentificationKeyEnum, digits: string): string | null {
	if (resolvePoiIdentifierStatus(key, digits) !== "INVALID") return null;
	if (digits.length === 11) return "CPF inválido. Confira os números ou, se for CNPJ, continue digitando.";
	return "CNPJ inválido. Confira os números.";
}

/** Aplica a máscara enquanto o cliente digita: CPF até 11 dígitos, CNPJ a partir do 12º. */
export function formatPoiIdentifier(key: TPoiIdentificationKeyEnum, digits: string): string {
	if (key === "TELEFONE") return formatToPhone(digits);
	return digits.length <= 11 ? applyProgressiveMask(digits, "000.000.000-00") : applyProgressiveMask(digits, "00.000.000/0000-00");
}

/** Chave do campo pronto "CPF/CNPJ" (lib/custom-fields/native-catalog.ts). */
const DOCUMENT_NATIVE_FIELD_KEY = "cpf-cnpj";

/**
 * Tira do assistente de cadastro o campo que repete o identificador. Identificando por CPF/CNPJ, o
 * documento já foi digitado e validado antes do cadastro: perguntá-lo de novo abriria a chance de o
 * cliente digitar outro número no meio do caminho.
 */
export function omitPoiIdentifierRegistrationFields<TField extends { chaveNativa: string | null }>(
	key: TPoiIdentificationKeyEnum,
	campos: TField[],
): TField[] {
	if (key !== "CPF_CNPJ") return campos;
	return campos.filter((campo) => campo.chaveNativa !== DOCUMENT_NATIVE_FIELD_KEY);
}

function applyProgressiveMask(digits: string, mask: string): string {
	let result = "";
	let digitIndex = 0;
	for (const character of mask) {
		if (digitIndex >= digits.length) break;
		if (character === "0") {
			result += digits[digitIndex];
			digitIndex += 1;
		} else {
			result += character;
		}
	}
	return result;
}

type TPoiIdentificationCopy = {
	/** Rótulo curto do campo. */
	label: string;
	/** Título do mostrador do teclado no totem. */
	displayTitle: string;
	placeholder: string;
	/** "seu telefone" — completa frases como "é só informar ___". */
	ownNoun: string;
	prompt: string;
	checking: string;
	registering: string;
	retryQuestion: string;
	retryAction: string;
	switchAction: string;
	incompleteHint: string;
	notFoundHint: string;
	incompleteBlockReason: string;
};

export const POI_IDENTIFICATION_COPY: Record<TPoiIdentificationKeyEnum, TPoiIdentificationCopy> = {
	TELEFONE: {
		label: "TELEFONE",
		displayTitle: "Número de Telefone",
		placeholder: "(00) 00000-0000",
		ownNoun: "seu telefone",
		prompt: "Digite seu número de telefone para começar",
		checking: "Verificando o número",
		registering: "Cadastrando o telefone",
		retryQuestion: "Outro número de telefone?",
		retryAction: "TENTAR OUTRO NÚMERO",
		switchAction: "NÃO É VOCÊ? TROCAR NÚMERO",
		incompleteHint: "O saldo aparece assim que o número estiver completo.",
		notFoundHint: "Nenhum cadastro com este telefone.",
		incompleteBlockReason: "Informe o telefone completo do cliente.",
	},
	CPF_CNPJ: {
		label: "CPF/CNPJ",
		displayTitle: "CPF ou CNPJ",
		placeholder: "000.000.000-00",
		ownNoun: "seu CPF",
		prompt: "Digite seu CPF para começar",
		checking: "Verificando o documento",
		registering: "Cadastrando o documento",
		retryQuestion: "Outro CPF ou CNPJ?",
		retryAction: "TENTAR OUTRO DOCUMENTO",
		switchAction: "NÃO É VOCÊ? TROCAR DOCUMENTO",
		incompleteHint: "O saldo aparece assim que o CPF ou CNPJ estiver completo.",
		notFoundHint: "Nenhum cadastro com este CPF/CNPJ.",
		incompleteBlockReason: "Informe um CPF ou CNPJ válido do cliente.",
	},
};
