import assert from "node:assert/strict";
import test from "node:test";
import {
	formatPoiIdentifier,
	getPoiIdentifierError,
	isPoiIdentifierComplete,
	omitPoiIdentifierRegistrationFields,
	resolvePoiIdentificationKey,
	resolvePoiIdentifierStatus,
	sanitizePoiIdentifierDigits,
} from "./identification";

// Documentos válidos gerados para teste (dígitos verificadores corretos).
const VALID_CPF = "52998224725";
const VALID_CNPJ = "11222333000181";

test("organização sem configuração identifica por telefone", () => {
	assert.equal(resolvePoiIdentificationKey(null), "TELEFONE");
	assert.equal(resolvePoiIdentificationKey({ vendas: { registroAtivo: true } }), "TELEFONE");
	assert.equal(resolvePoiIdentificationKey({ vendas: { registroAtivo: true }, identificacao: { chave: "CPF_CNPJ" } }), "CPF_CNPJ");
});

test("telefone: completo com 11 dígitos, sem validar o número", () => {
	assert.equal(resolvePoiIdentifierStatus("TELEFONE", "3499999999"), "INCOMPLETE");
	assert.equal(resolvePoiIdentifierStatus("TELEFONE", "34999999999"), "COMPLETE");
	assert.equal(getPoiIdentifierError("TELEFONE", "34999999999"), null);
	assert.equal(sanitizePoiIdentifierDigits("TELEFONE", "(34) 99999-99999"), "34999999999");
});

test("documento: CPF válido fecha com 11 dígitos, inválido avisa sem fechar", () => {
	assert.equal(isPoiIdentifierComplete("CPF_CNPJ", VALID_CPF), true);
	assert.equal(resolvePoiIdentifierStatus("CPF_CNPJ", "52998224724"), "INVALID");
	assert.match(getPoiIdentifierError("CPF_CNPJ", "52998224724") ?? "", /continue digitando/);
	assert.equal(resolvePoiIdentifierStatus("CPF_CNPJ", "5299822472"), "INCOMPLETE");
});

test("documento: CNPJ fecha com 14 dígitos válidos", () => {
	assert.equal(isPoiIdentifierComplete("CPF_CNPJ", VALID_CNPJ), true);
	assert.equal(resolvePoiIdentifierStatus("CPF_CNPJ", "11222333000182"), "INVALID");
	assert.equal(resolvePoiIdentifierStatus("CPF_CNPJ", "1122233300018"), "INCOMPLETE");
	assert.equal(sanitizePoiIdentifierDigits("CPF_CNPJ", "11.222.333/0001-8199"), VALID_CNPJ);
});

test("máscara progressiva: CPF até 11 dígitos, CNPJ a partir do 12º", () => {
	assert.equal(formatPoiIdentifier("CPF_CNPJ", ""), "");
	assert.equal(formatPoiIdentifier("CPF_CNPJ", "5299"), "529.9");
	assert.equal(formatPoiIdentifier("CPF_CNPJ", VALID_CPF), "529.982.247-25");
	assert.equal(formatPoiIdentifier("CPF_CNPJ", "112223330001"), "11.222.333/0001");
	assert.equal(formatPoiIdentifier("CPF_CNPJ", VALID_CNPJ), "11.222.333/0001-81");
	assert.equal(formatPoiIdentifier("TELEFONE", "34999999999"), "(34) 99999-9999");
});

test("por documento, o campo pronto CPF/CNPJ sai do assistente; por telefone, fica", () => {
	const campos = [
		{ campoId: "a", chaveNativa: "cpf-cnpj" },
		{ campoId: "b", chaveNativa: "birth-date" },
		{ campoId: "c", chaveNativa: null },
	];
	assert.deepEqual(
		omitPoiIdentifierRegistrationFields("CPF_CNPJ", campos).map((campo) => campo.campoId),
		["b", "c"],
	);
	assert.equal(omitPoiIdentifierRegistrationFields("TELEFONE", campos).length, 3);
});
