import assert from "node:assert/strict";
import test from "node:test";
import { cnpjDisplayName, normalizeCnpj, parseBrasilApiCompany, parseCnpjCompany, titleCase } from "./cnpj-company";
import { parseReceitaAddress } from "./address";

// Resposta real da Strale (Magazine Luiza, cadastro público), com sócios.
const strale = {
	company_name: "MAGAZINE LUIZA S/A",
	trade_name: "MAGAZINE LUIZA",
	cnpj: "47.960.950/0001-21",
	type: "MATRIZ",
	status: "ATIVA",
	address: "R VOLUNTARIOS DA FRANCA, 1465, CENTRO, 14.400-490 FRANCA, SP",
	opening_date: "24/10/1966",
	legal_nature: "204-6 - Sociedade Anônima Aberta",
	size: "DEMAIS",
	share_capital: "14202162483.70",
	activity_codes: [{ code: "47.13-0-04", description: "Lojas de departamentos ou magazines, exceto lojas francas (Duty free)" }],
	partners: [{ name: "FREDERICO TRAJANO INACIO RODRIGUES", role: "16-Presidente" }],
};

test("CNPJ: only 14 digits with both check digits right are ever looked up", () => {
	assert.equal(normalizeCnpj("47.960.950/0001-21"), "47960950000121");
	assert.equal(normalizeCnpj("47960950000121"), "47960950000121");
	assert.equal(normalizeCnpj("47.960.950/0001-22"), null, "wrong second check digit");
	assert.equal(normalizeCnpj("47.960.950/0001-31"), null, "wrong first check digit");
	assert.equal(normalizeCnpj("11111111111111"), null, "repeated digits pass the math but are not real");
	assert.equal(normalizeCnpj("4796095000012"), null);
	assert.equal(normalizeCnpj(""), null);
});

test("Receita record: address split into CEP, city and state; partners and share capital never kept", () => {
	const company = parseCnpjCompany(strale, "47960950000121");
	assert.deepEqual(
		{ cep: company.cep, cidade: company.cidade, uf: company.uf, abertura: company.abertura, matriz: company.matriz, situacao: company.situacao },
		{ cep: "14400490", cidade: "FRANCA", uf: "SP", abertura: "1966-10-24", matriz: true, situacao: "ATIVA" },
	);
	assert.equal(company.atividadePrincipal?.codigo, "47.13-0-04");
	assert.doesNotMatch(JSON.stringify(company), /FREDERICO|Presidente|14202162483/);
	assert.equal(cnpjDisplayName(company), "Magazine Luiza");
	assert.equal(cnpjDisplayName({ ...company, nomeFantasia: null }), "Magazine Luiza S/A");
	assert.throws(() => parseCnpjCompany({ trade_name: "X" }, "47960950000121"));
});

test("BrasilAPI record: same shape as the Receita's, address readable by the same parser, partners dropped", () => {
	// Resposta real da BrasilAPI (Magazine Luiza), reduzida.
	const raw = {
		uf: "SP",
		cep: "14400490",
		cnpj: "47960950000121",
		porte: "DEMAIS",
		bairro: "CENTRO",
		numero: "1465",
		municipio: "FRANCA",
		logradouro: "VOLUNTARIOS DA FRANCA",
		cnae_fiscal: 4713004,
		complemento: "",
		razao_social: "MAGAZINE LUIZA S/A",
		nome_fantasia: "MAGAZINE LUIZA",
		capital_social: 14202162000,
		ddd_telefone_1: "1637112002",
		cnaes_secundarios: [{ codigo: 4772500, descricao: "Comércio varejista de cosméticos, produtos de perfumaria e de higiene pessoal" }],
		natureza_juridica: "Sociedade Anônima Aberta",
		cnae_fiscal_descricao: "Lojas de departamentos ou magazines, exceto lojas francas (Duty free)",
		data_inicio_atividade: "1966-10-24",
		identificador_matriz_filial: 1,
		descricao_situacao_cadastral: "ATIVA",
		descricao_tipo_de_logradouro: "RUA",
		qsa: [{ nome_socio: "FREDERICO TRAJANO INACIO RODRIGUES", qualificacao_socio: "Presidente" }],
	};
	const company = parseBrasilApiCompany(raw, "47960950000121");
	assert.deepEqual(
		{ cep: company.cep, cidade: company.cidade, uf: company.uf, abertura: company.abertura, matriz: company.matriz, situacao: company.situacao },
		{ cep: "14400490", cidade: "FRANCA", uf: "SP", abertura: "1966-10-24", matriz: true, situacao: "ATIVA" },
	);
	assert.deepEqual(company.atividadePrincipal, { codigo: "47.13-0-04", descricao: "Lojas de departamentos ou magazines, exceto lojas francas (Duty free)" });
	assert.equal(company.atividadesSecundarias[0]?.codigo, "47.72-5-00");
	assert.doesNotMatch(JSON.stringify(company), /FREDERICO|Presidente|14202162000|1637112002/);
	assert.deepEqual(parseReceitaAddress(company.endereco), {
		cep: "14400-490",
		estado: "SP",
		cidade: "Franca",
		bairro: "Centro",
		logradouro: "Rua Voluntarios da Franca",
		numero: "1465",
		complemento: null,
	});
	assert.equal(parseBrasilApiCompany({ ...raw, identificador_matriz_filial: 2 }, "47960950000121").matriz, false);
	assert.throws(() => parseBrasilApiCompany({ nome_fantasia: "X" }, "47960950000121"));
});

test("names leave the Receita's capitals; small words stay small", () => {
	assert.equal(titleCase("PADARIA DO JOAO DA SILVA LTDA"), "Padaria do Joao da Silva Ltda");
	assert.equal(titleCase("JOAO E MARIA COMERCIO ME"), "Joao e Maria Comercio ME");
	assert.equal(titleCase("SAO JOSE DOS CAMPOS"), "Sao Jose dos Campos");
});


test("a sole trader's legal name loses the CPF the Receita appends to it", () => {
	const mei = parseCnpjCompany({ ...strale, company_name: "MARIA DAS GRACAS SOUZA 12345678909", trade_name: null }, "47960950000121");
	assert.equal(mei.razaoSocial, "MARIA DAS GRACAS SOUZA");
	assert.equal(parseCnpjCompany({ ...strale, company_name: "JOAO SILVA 123.456.789-09" }, "47960950000121").razaoSocial, "JOAO SILVA");
});
