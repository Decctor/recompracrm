import assert from "node:assert/strict";
import { test } from "node:test";
import { isFiscalRecipientComplete, resolveAutoDocumentType, resolveExpectedConsumerPresenceCandidates } from "./sale-fiscal-signals";

/**
 * O indPres não é convenção nossa: é campo do leiaute com validação na SEFAZ. O valor 4
 * ("NFC-e em operação com entrega a domicílio") é exclusivo do modelo 65, e usá-lo numa NF-e
 * modelo 55 devolve a rejeição 794 — que foi exatamente como este caso apareceu, emitindo uma
 * venda de e-commerce com entrega. Estes testes fixam a separação por modelo.
 */

test("venda com entrega em NF-e prefere INTERNET (indPres=2)", () => {
	const candidates = resolveExpectedConsumerPresenceCandidates({
		canal: "mobile",
		entregaModalidade: "ENTREGA",
		tipoDocumento: "NFE",
	});
	assert.equal(candidates[0], "INTERNET");
	// ENTREGA_DOMICILIO permanece como fallback: quem só tem esse perfil continua resolvendo.
	assert.deepEqual(candidates, ["INTERNET", "ENTREGA_DOMICILIO"]);
});

test("venda com entrega em NFC-e mantém ENTREGA_DOMICILIO (indPres=4)", () => {
	// No modelo 65 o indPres=4 é o valor correto — a regra não pode inverter os dois casos.
	assert.deepEqual(resolveExpectedConsumerPresenceCandidates({ canal: "mobile", entregaModalidade: "ENTREGA", tipoDocumento: "NFCE" }), [
		"ENTREGA_DOMICILIO",
	]);
});

test("sem tipo de documento informado, entrega mantém o comportamento anterior", () => {
	assert.deepEqual(resolveExpectedConsumerPresenceCandidates({ canal: "mobile", entregaModalidade: "ENTREGA" }), ["ENTREGA_DOMICILIO"]);
});

test("modalidades não-entrega não mudam por modelo", () => {
	for (const tipoDocumento of ["NFE", "NFCE", undefined] as const) {
		assert.deepEqual(resolveExpectedConsumerPresenceCandidates({ entregaModalidade: "PRESENCIAL", tipoDocumento }), ["OPERACAO_PRESENCIAL"]);
		assert.deepEqual(resolveExpectedConsumerPresenceCandidates({ entregaModalidade: "COMANDA", tipoDocumento }), ["OPERACAO_PRESENCIAL"]);
	}
});

test("retirada pelo canal SHOP segue aceitando INTERNET", () => {
	assert.deepEqual(resolveExpectedConsumerPresenceCandidates({ canal: "SHOP", entregaModalidade: "RETIRADA" }), ["INTERNET", "OPERACAO_PRESENCIAL"]);
	assert.deepEqual(resolveExpectedConsumerPresenceCandidates({ canal: "mobile", entregaModalidade: "RETIRADA" }), ["OPERACAO_PRESENCIAL"]);
});

test("entrega e canal SHOP resolvem para NF-e", () => {
	// Contexto da regra acima: é o resolveAutoDocumentType que leva estas vendas ao modelo 55.
	assert.equal(resolveAutoDocumentType({ canal: "mobile", entregaModalidade: "ENTREGA" }), "NFE");
	assert.equal(resolveAutoDocumentType({ canal: "SHOP", entregaModalidade: "RETIRADA" }), "NFE");
	assert.equal(resolveAutoDocumentType({ canal: "mobile", entregaModalidade: "PRESENCIAL" }), "NFCE");
	// CNPJ no destinatário força NF-e independentemente da modalidade.
	assert.equal(resolveAutoDocumentType({ canal: "mobile", entregaModalidade: "PRESENCIAL", destinatarioCpfCnpj: "48.798.298/0001-53" }), "NFE");
});

test("SHOP ou entrega com destinatario incompleto cai para NFC-e", () => {
	// Pedidos do Shop sem CPF/endereco nasciam NF-e travada e eram convertidos a mao (Congelatte).
	assert.equal(resolveAutoDocumentType({ canal: "SHOP", entregaModalidade: "RETIRADA", destinatarioCompleto: false }), "NFCE");
	assert.equal(resolveAutoDocumentType({ canal: "mobile", entregaModalidade: "ENTREGA", destinatarioCompleto: false }), "NFCE");
	assert.equal(resolveAutoDocumentType({ canal: "SHOP", entregaModalidade: "ENTREGA", destinatarioCompleto: true }), "NFE");
	// Sinal ausente preserva a preferencia anterior.
	assert.equal(resolveAutoDocumentType({ canal: "SHOP", entregaModalidade: "RETIRADA", destinatarioCompleto: null }), "NFE");
	// CNPJ continua forcando NF-e: e B2B, e a prontidao aponta o endereco que falta.
	assert.equal(resolveAutoDocumentType({ canal: "SHOP", destinatarioCpfCnpj: "48.798.298/0001-53", destinatarioCompleto: false }), "NFE");
});

test("destinatario completo exige documento valido e endereco com CEP, UF, cidade, bairro e logradouro", () => {
	const endereco = {
		localizacaoCep: "38300-072",
		localizacaoEstado: "MG",
		localizacaoCidade: "ITUIUTABA",
		localizacaoBairro: "Centro",
		localizacaoLogradouro: "Rua Dezoito",
	};
	assert.equal(isFiscalRecipientComplete({ cpfCnpj: "09908909614", cliente: endereco }), true);
	assert.equal(isFiscalRecipientComplete({ cpfCnpj: null, cliente: endereco }), false);
	assert.equal(isFiscalRecipientComplete({ cpfCnpj: "09908909614", cliente: { ...endereco, localizacaoBairro: " " } }), false);
	// O endereco da entrega prevalece sobre o do cliente.
	assert.equal(
		isFiscalRecipientComplete({ cpfCnpj: "09908909614", cliente: endereco, entregaLocalizacao: { ...endereco, localizacaoCep: null } }),
		false,
	);
});
