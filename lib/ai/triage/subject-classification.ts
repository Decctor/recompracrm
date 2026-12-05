import { KNOWLEDGE_SUBJECT_CRITERIA, KNOWLEDGE_SUBJECT_MIN_PROBABILITY } from "@/lib/ai/agent/knowledge-subjects";
import { AiKnowledgeSubjectEnum, type TAiKnowledgeSubjectEnum } from "@/schemas/enums";
import { type Experimental_EvaluationModel, experimental_evaluate as evaluate } from "ai";
import { TRIAGE_MODEL_ID, type TTriageMessage } from "./message-triage";

/**
 * Assunto pelo Jev, no vocabulário de `AiKnowledgeSubjectEnum`: de um bloco de conhecimento, ao
 * salvar, e da conversa que o agente passou para a equipe.
 *
 * Os dois lados usam os mesmos critérios de propósito: é o que deixa a página dizer "perguntaram
 * sobre trocas e ele não sabia" comparando os dois.
 *
 * Nada daqui é caminho crítico: qualquer falha (rede, modelo, tempo) devolve `null` e o chamador
 * segue — o bloco fica com o ícone padrão, a transferência acontece sem assunto.
 */

/** Tempo máximo de uma classificação. O save do agente espera por ela; a transferência também. */
const SUBJECT_CLASSIFICATION_TIMEOUT_MS = 2500;

/** Conteúdo além disso não muda o assunto e só custa tokens. */
const KNOWLEDGE_CONTENT_MAX_CHARS = 1500;

function toSubject(answer: { choice: string; probabilities?: Record<string, number> }): TAiKnowledgeSubjectEnum {
	const parsed = AiKnowledgeSubjectEnum.safeParse(answer.choice);
	if (!parsed.success) return "OUTRO";
	const probability = answer.probabilities?.[answer.choice] ?? 1;
	return probability >= KNOWLEDGE_SUBJECT_MIN_PROBABILITY ? parsed.data : "OUTRO";
}

export async function classifyKnowledgeSubject(
	block: { titulo: string; conteudo: string },
	options: { model?: Experimental_EvaluationModel } = {},
): Promise<TAiKnowledgeSubjectEnum | null> {
	try {
		const result = await evaluate({
			model: options.model ?? TRIAGE_MODEL_ID,
			state: {
				tituloDoBloco: block.titulo,
				conteudoDoBloco: block.conteudo.slice(0, KNOWLEDGE_CONTENT_MAX_CHARS),
			},
			questions: {
				assunto: {
					type: "choice",
					instructions:
						"Este é um bloco da base de conhecimento de uma loja, escrito para o atendente virtual consultar. Qual é o assunto principal do bloco? Considere o título e o conteúdo; quando o bloco cobre mais de um assunto, escolha o que ocupa mais espaço.",
					criteria: KNOWLEDGE_SUBJECT_CRITERIA,
				},
			},
			maxRetries: 0,
			abortSignal: AbortSignal.timeout(SUBJECT_CLASSIFICATION_TIMEOUT_MS),
		});
		return toSubject(result.answers.assunto);
	} catch (error) {
		console.warn("[AI_SUBJECT] Falha ao classificar o assunto do bloco de conhecimento:", error);
		return null;
	}
}

export type THandoffSubjectClassification = {
	assunto: TAiKnowledgeSubjectEnum;
	/** P(o agente passou a conversa porque não tinha a informação que o cliente pediu). */
	faltouInformacao: number;
};

export async function classifyHandoffSubject(
	input: { mensagens: TTriageMessage[]; motivo: string; resumo: string },
	options: { model?: Experimental_EvaluationModel } = {},
): Promise<THandoffSubjectClassification | null> {
	if (input.mensagens.length === 0 && !input.resumo) return null;
	try {
		const result = await evaluate({
			model: options.model ?? TRIAGE_MODEL_ID,
			state: {
				conversa: input.mensagens.map((mensagem) => `${mensagem.autor}: ${mensagem.texto}`),
				motivoDaTransferencia: input.motivo,
				resumoDoAssistente: input.resumo,
			},
			questions: {
				assunto: {
					type: "choice",
					instructions:
						"O assistente virtual de uma loja acabou de passar esta conversa para alguém da equipe. Sobre que assunto o cliente queria saber ou resolver?",
					criteria: KNOWLEDGE_SUBJECT_CRITERIA,
				},
				faltouInformacao: {
					type: "boolean",
					instructions:
						"O assistente passou a conversa porque não tinha a informação sobre a loja que o cliente pediu (uma regra, um prazo, uma condição, um horário)? Responda NÃO quando o motivo foi reclamação, negociação de preço, pedido para falar com uma pessoa, ou uma decisão que só a equipe pode tomar, mesmo que a informação existisse.",
				},
			},
			maxRetries: 0,
			abortSignal: AbortSignal.timeout(SUBJECT_CLASSIFICATION_TIMEOUT_MS),
		});
		return { assunto: toSubject(result.answers.assunto), faltouInformacao: result.answers.faltouInformacao.probability };
	} catch (error) {
		console.warn("[AI_SUBJECT] Falha ao classificar o assunto da transferência:", error);
		return null;
	}
}
