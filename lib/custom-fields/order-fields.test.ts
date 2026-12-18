import assert from "node:assert/strict";
import { test } from "node:test";
import {
	buildOrderFields,
	resolveOrderFieldAnswers,
	selectOrderFieldsForModality,
	summarizeOrderFieldAnswer,
	type TOrderFieldDefinition,
} from "./order-fields";

const disposables: TOrderFieldDefinition = {
	id: "campo-descartaveis",
	entidade: "VENDA",
	chaveNativa: "descartaveis",
	titulo: "Precisa de descartáveis para o pedido?",
	descricao: null,
	tipo: "ESCOLHA_UNICA",
	opcoes: [
		{ valor: "SIM", titulo: "Sim, preciso de colher e guardanapo.", legenda: null, icone: null },
		{ valor: "NAO", titulo: "Não, quero ajudar a reduzir o consumo de plásticos.", legenda: null, icone: null },
	],
	ativo: true,
};

const cardMessage: TOrderFieldDefinition = {
	id: "campo-cartao",
	entidade: "VENDA",
	chaveNativa: null,
	titulo: "Mensagem do cartão",
	descricao: null,
	tipo: "TEXTO",
	opcoes: null,
	ativo: true,
};

test("monta as perguntas na ordem da colocação e descarta campo inativo, ausente ou de cliente", () => {
	const fields = buildOrderFields({
		placements: [
			{ campoId: "campo-cartao", obrigatorio: false, modalidades: ["RETIRADA", "ENTREGA"] },
			{ campoId: "campo-sumido", obrigatorio: true, modalidades: ["ENTREGA"] },
			{ campoId: "campo-inativo", obrigatorio: true, modalidades: ["ENTREGA"] },
			{ campoId: "campo-cliente", obrigatorio: true, modalidades: ["ENTREGA"] },
			{ campoId: "campo-descartaveis", obrigatorio: true, modalidades: ["ENTREGA"] },
		],
		definitions: [
			disposables,
			cardMessage,
			{ ...cardMessage, id: "campo-inativo", ativo: false },
			{ ...cardMessage, id: "campo-cliente", entidade: "CLIENTE" },
		],
	});
	assert.deepEqual(
		fields.map((field) => field.campoId),
		["campo-cartao", "campo-descartaveis"],
	);
	assert.equal(fields[1]?.obrigatorio, true);
});

test("filtra as perguntas pela modalidade do pedido", () => {
	const fields = buildOrderFields({
		placements: [{ campoId: "campo-descartaveis", obrigatorio: true, modalidades: ["ENTREGA"] }],
		definitions: [disposables],
	});
	assert.equal(selectOrderFieldsForModality(fields, "RETIRADA").length, 0);
	assert.equal(selectOrderFieldsForModality(fields, "ENTREGA").length, 1);
});

test("pergunta obrigatória sem resposta recusa o pedido", () => {
	const fields = buildOrderFields({
		placements: [{ campoId: "campo-descartaveis", obrigatorio: true, modalidades: ["ENTREGA"] }],
		definitions: [disposables],
	});
	assert.throws(() => resolveOrderFieldAnswers({ fields, answers: [] }), /Responda "Precisa de descartáveis/);
	assert.throws(() => resolveOrderFieldAnswers({ fields, answers: [{ campoId: "campo-descartaveis", valor: "" }] }), /Responda/);
});

test("grava o valor com o retrato do que foi perguntado e respondido", () => {
	const fields = buildOrderFields({
		placements: [
			{ campoId: "campo-descartaveis", obrigatorio: true, modalidades: ["ENTREGA"] },
			{ campoId: "campo-cartao", obrigatorio: false, modalidades: ["ENTREGA"] },
		],
		definitions: [disposables, cardMessage],
	});
	const rows = resolveOrderFieldAnswers({
		fields,
		answers: [
			{ campoId: "campo-descartaveis", valor: "NAO" },
			{ campoId: "campo-cartao", valor: "   " },
		],
	});
	assert.deepEqual(rows, [
		{
			campoId: "campo-descartaveis",
			valor: "NAO",
			campoTitulo: "Precisa de descartáveis para o pedido?",
			valorTitulo: "Não, quero ajudar a reduzir o consumo de plásticos.",
		},
	]);
});

test("ignora resposta a pergunta que não vale para o pedido e recusa opção inexistente", () => {
	const fields = buildOrderFields({
		placements: [{ campoId: "campo-descartaveis", obrigatorio: false, modalidades: ["ENTREGA"] }],
		definitions: [disposables, cardMessage],
	});
	assert.deepEqual(resolveOrderFieldAnswers({ fields, answers: [{ campoId: "campo-cartao", valor: "Parabéns" }] }), []);
	assert.throws(() => resolveOrderFieldAnswers({ fields, answers: [{ campoId: "campo-descartaveis", valor: "TALVEZ" }] }), /Opção inválida/);
	assert.throws(
		() =>
			resolveOrderFieldAnswers({
				fields,
				answers: [
					{ campoId: "campo-descartaveis", valor: "SIM" },
					{ campoId: "campo-descartaveis", valor: "NAO" },
				],
			}),
		/mais de uma vez/,
	);
});

test("resumo usa o rótulo curto do catálogo nativo e cai no formato genérico", () => {
	assert.equal(
		summarizeOrderFieldAnswer({ campoTitulo: "Precisa de descartáveis?", valorTitulo: "Não...", valor: "NAO", chaveNativa: "descartaveis" }),
		"SEM DESCARTÁVEIS",
	);
	assert.equal(
		summarizeOrderFieldAnswer({ campoTitulo: "Precisa de descartáveis?", valorTitulo: "Talvez", valor: "TALVEZ", chaveNativa: "descartaveis" }),
		"Precisa de descartáveis: Talvez",
	);
	assert.equal(
		summarizeOrderFieldAnswer({ campoTitulo: "Mensagem do cartão", valorTitulo: "Feliz aniversário", valor: "Feliz aniversário" }),
		"Mensagem do cartão: Feliz aniversário",
	);
});

test("data é exibida no dia escolhido, sem voltar um dia pelo fuso", () => {
	const fields = buildOrderFields({
		placements: [{ campoId: "campo-data", obrigatorio: true, modalidades: ["RETIRADA"] }],
		definitions: [{ ...cardMessage, id: "campo-data", titulo: "Para quando?", tipo: "DATA" }],
	});
	const [row] = resolveOrderFieldAnswers({ fields, answers: [{ campoId: "campo-data", valor: "2026-12-24" }] });
	assert.equal(row?.valorTitulo, "24/12/2026");
});
