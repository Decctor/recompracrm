import assert from "node:assert/strict";
import test from "node:test";
import { AiKnowledgeSubjectEnum } from "@/schemas/enums";
import {
	KNOWLEDGE_GAP_MIN_CONVERSATIONS,
	KNOWLEDGE_SUBJECTS,
	KNOWLEDGE_SUBJECT_CRITERIA,
	pickKnowledgeGaps,
	resolveKnowledgeSubjectDecisions,
} from "./knowledge-subjects";

const stored = [
	{ id: "a", titulo: "Horário", conteudo: "Seg a sex, 8h às 18h.", assunto: "HORARIO" as const, assuntoOrigem: "IA" as const },
	{ id: "b", titulo: "Trocas", conteudo: "Até 7 dias.", assunto: "TROCAS_E_DEVOLUCOES" as const, assuntoOrigem: "MANUAL" as const },
	{ id: "c", titulo: "Pix", conteudo: "Chave CNPJ.", assunto: null, assuntoOrigem: null },
];

test("catálogo: todo assunto do enum tem rótulo, descrição e critério para o Jev", () => {
	for (const assunto of AiKnowledgeSubjectEnum.options) {
		assert.ok(KNOWLEDGE_SUBJECTS[assunto].label.length > 0, assunto);
		assert.ok(KNOWLEDGE_SUBJECT_CRITERIA[assunto].includes(KNOWLEDGE_SUBJECTS[assunto].descricao), assunto);
	}
	// Mais opções tiram precisão da escolha do Jev: o catálogo cresce com cuidado.
	assert.ok(AiKnowledgeSubjectEnum.options.length <= 40);
});

test("texto igual e assunto do Jev: mantém o do banco, ignorando o que o navegador mandou", () => {
	const [decision] = resolveKnowledgeSubjectDecisions(
		[{ id: "a", titulo: "Horário", conteudo: "Seg a sex, 8h às 18h.", assunto: "PAGAMENTO", assuntoOrigem: "IA" }],
		stored,
	);
	assert.deepEqual(decision, { acao: "MANTER", assunto: "HORARIO", assuntoOrigem: "IA" });
});

test("texto mudou, bloco novo ou nunca classificado: vai ao Jev", () => {
	const decisions = resolveKnowledgeSubjectDecisions(
		[
			{ id: "a", titulo: "Horário", conteudo: "Seg a sáb, 8h às 18h.", assunto: "HORARIO", assuntoOrigem: "IA" },
			{ titulo: "Entrega", conteudo: "Grátis acima de R$ 100." },
			{ id: "c", titulo: "Pix", conteudo: "Chave CNPJ." },
		],
		stored,
	);
	assert.deepEqual(
		decisions.map((decision) => decision.acao),
		["CLASSIFICAR", "CLASSIFICAR", "CLASSIFICAR"],
	);
});

test("escolha da loja vale como veio, mesmo com o texto mudando; desfeita, volta ao Jev", () => {
	const [kept, undone] = resolveKnowledgeSubjectDecisions(
		[
			{ id: "b", titulo: "Trocas e devoluções", conteudo: "Até 30 dias.", assunto: "TROCAS_E_DEVOLUCOES", assuntoOrigem: "MANUAL" },
			{ id: "b", titulo: "Trocas", conteudo: "Até 7 dias.", assunto: null, assuntoOrigem: null },
		],
		stored,
	);
	assert.deepEqual(kept, { acao: "MANTER", assunto: "TROCAS_E_DEVOLUCOES", assuntoOrigem: "MANUAL" });
	// O banco guarda MANUAL; sem a escolha, o assunto não pode ficar com o rótulo da loja.
	assert.deepEqual(undone, { acao: "CLASSIFICAR" });
});

test("bloco removido não é classificado", () => {
	const [decision] = resolveKnowledgeSubjectDecisions([{ id: "c", titulo: "Pix", conteudo: "outro texto", deletar: true }], stored);
	assert.equal(decision.acao, "MANTER");
});

test("lacunas: só assuntos sem bloco, com conversas suficientes, sem 'outro', os maiores primeiro", () => {
	const gaps = pickKnowledgeGaps({
		handoffsBySubject: [
			{ assunto: "ENTREGA", conversas: 4 },
			{ assunto: "TROCAS_E_DEVOLUCOES", conversas: 12 },
			{ assunto: "HORARIO", conversas: 20 },
			{ assunto: "OUTRO", conversas: 30 },
			{ assunto: "GARANTIA", conversas: KNOWLEDGE_GAP_MIN_CONVERSATIONS - 1 },
			{ assunto: "CREDIARIO", conversas: 3 },
		],
		coveredSubjects: ["HORARIO"],
	});
	assert.deepEqual(gaps, [
		{ assunto: "TROCAS_E_DEVOLUCOES", conversas: 12 },
		{ assunto: "ENTREGA", conversas: 4 },
	]);
});
