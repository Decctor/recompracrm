import assert from "node:assert/strict";
import test from "node:test";
import { AiKnowledgeSubjectEnum, type TAiKnowledgeSubjectEnum } from "@/schemas/enums";
import { Experimental_EvaluationMockModelV4 } from "ai/test";
import { classifyHandoffSubject, classifyKnowledgeSubject } from "./subject-classification";

/** Jev devolve a distribuição inteira e o SDK a valida: todas as opções, somando 1. */
function distribution(choice: TAiKnowledgeSubjectEnum, probability: number) {
	const others = AiKnowledgeSubjectEnum.options.filter((option) => option !== choice);
	const rest = (1 - probability) / others.length;
	return Object.fromEntries([[choice, probability], ...others.map((option) => [option, rest])]) as Record<TAiKnowledgeSubjectEnum, number>;
}

function mockModel(answers: Record<string, unknown>) {
	return new Experimental_EvaluationMockModelV4({
		provider: "typesafe-ai",
		modelId: "jev",
		supportedQuestionTypes: ["choice", "boolean"],
		doEvaluate: async () => ({ answers, usage: { inputTokens: 600, outputTokens: 0 }, warnings: [] }) as never,
	});
}

test("bloco: escolha confiante vira o assunto", async () => {
	const model = mockModel({ assunto: { type: "choice", choice: "ENTREGA", probabilities: distribution("ENTREGA", 0.86) } });
	assert.equal(await classifyKnowledgeSubject({ titulo: "Frete", conteudo: "Grátis acima de R$ 150 em Uberlândia." }, { model }), "ENTREGA");
});

test("bloco: escolha sem confiança fica como 'outro', em vez de um ícone errado", async () => {
	const model = mockModel({ assunto: { type: "choice", choice: "GARANTIA", probabilities: distribution("GARANTIA", 0.3) } });
	assert.equal(await classifyKnowledgeSubject({ titulo: "Avisos", conteudo: "Vários avisos." }, { model }), "OUTRO");
});

test("falha do modelo devolve null: o save segue sem assunto", async () => {
	const model = new Experimental_EvaluationMockModelV4({
		supportedQuestionTypes: ["choice", "boolean"],
		doEvaluate: async () => {
			throw new Error("gateway indisponível");
		},
	});
	assert.equal(await classifyKnowledgeSubject({ titulo: "Horário", conteudo: "8h às 18h" }, { model }), null);
	assert.equal(await classifyHandoffSubject({ mensagens: [{ autor: "Cliente", texto: "posso trocar?" }], motivo: "m", resumo: "r" }, { model }), null);
});

test("transferência: assunto e probabilidade de ter faltado informação", async () => {
	const model = mockModel({
		assunto: { type: "choice", choice: "TROCAS_E_DEVOLUCOES", probabilities: distribution("TROCAS_E_DEVOLUCOES", 0.9) },
		faltouInformacao: { type: "boolean", probability: 0.82 },
	});
	const result = await classifyHandoffSubject(
		{
			mensagens: [{ autor: "Cliente", texto: "comprei semana passada, dá pra trocar o tamanho?" }],
			motivo: "Cliente quer saber o prazo de troca",
			resumo: "Não sei a política de trocas da loja.",
		},
		{ model },
	);
	assert.deepEqual(result, { assunto: "TROCAS_E_DEVOLUCOES", faltouInformacao: 0.82 });
});
