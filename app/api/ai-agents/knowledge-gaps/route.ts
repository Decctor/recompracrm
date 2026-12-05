import { KNOWLEDGE_GAP_WINDOW_DAYS } from "@/lib/ai/agent/knowledge-subjects";
import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { AiKnowledgeSubjectEnum, type TAiKnowledgeSubjectEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import { chatAssignments } from "@/services/drizzle/schema";
import { and, countDistinct, eq, gte, isNotNull, ne } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";

// ============================================================================
// SERVICE
// ============================================================================

/**
 * Assuntos das conversas que o agente passou para a equipe por não ter a informação, nos últimos
 * `KNOWLEDGE_GAP_WINDOW_DAYS` dias, contados por conversa. Quem decide o que vira sugestão é
 * `pickKnowledgeGaps`, na página: ela compara com os blocos do estado da tela, então um assunto
 * que a loja acabou de escrever some da sugestão sem esperar o save.
 *
 * A janela vai pela abertura do atendimento (`dataInsercao`): `dataAtribuicao` muda a cada
 * transferência manual e esconderia conversas antigas reatribuídas.
 */
async function getAiAgentKnowledgeGaps({ organizacaoId, now }: { organizacaoId: string; now: Date }) {
	const since = new Date(now.getTime() - KNOWLEDGE_GAP_WINDOW_DAYS * 24 * 60 * 60 * 1000);
	const rows = await db
		.select({ assunto: chatAssignments.assunto, conversas: countDistinct(chatAssignments.chatId) })
		.from(chatAssignments)
		.where(
			and(
				eq(chatAssignments.organizacaoId, organizacaoId),
				eq(chatAssignments.faltouInformacao, true),
				isNotNull(chatAssignments.assunto),
				ne(chatAssignments.assunto, "OUTRO"),
				gte(chatAssignments.dataInsercao, since),
			),
		)
		.groupBy(chatAssignments.assunto);

	// Um valor que saiu do catálogo não tem rótulo nem ícone: fica de fora.
	const assuntos = rows.flatMap((row) => {
		const parsed = AiKnowledgeSubjectEnum.safeParse(row.assunto);
		return parsed.success ? [{ assunto: parsed.data as TAiKnowledgeSubjectEnum, conversas: Number(row.conversas) }] : [];
	});

	return { data: { assuntos, periodoDias: KNOWLEDGE_GAP_WINDOW_DAYS }, message: "Assuntos sem resposta carregados com sucesso." };
}
export type TGetAiAgentKnowledgeGapsOutput = Awaited<ReturnType<typeof getAiAgentKnowledgeGaps>>;

// ============================================================================
// HANDLER
// ============================================================================

async function getAiAgentKnowledgeGapsRoute(_request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session?.membership) throw new createHttpError.Unauthorized("Sessão não encontrada.");
	// Mesmo portão do GET do agente: recurso do plano + visualizar a empresa.
	if (!session.membership.organizacao.configuracao?.recursos?.iaAtendimento?.acesso) {
		throw new createHttpError.Forbidden("O recurso de atendimento com IA não está disponível no plano da sua organização.");
	}
	if (!session.membership.permissoes.empresa.visualizar) throw new createHttpError.Forbidden("Você não tem permissão para visualizar o agente de IA.");

	const result = await getAiAgentKnowledgeGaps({ organizacaoId: session.membership.organizacao.id, now: new Date() });
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getAiAgentKnowledgeGapsRoute });
