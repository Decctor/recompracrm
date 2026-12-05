import type { DB, DBTransaction } from "@/services/drizzle";
import { chatMessages } from "@/services/drizzle/schema";
import { and, desc, eq } from "drizzle-orm";
import { TRIAGE_MESSAGE_WINDOW, type TTriageMessage } from "./message-triage";

type TDb = DB | DBTransaction;

function describeAuthor(autorTipo: string): string {
	if (autorTipo === "CLIENTE") return "Cliente";
	if (autorTipo === "AI") return "Assistente";
	return "Atendente";
}

/**
 * Últimas mensagens do chat, em ordem cronológica e como texto: o estado que as perguntas do Jev
 * leem (triagem, assunto da transferência). Mídia sem transcrição entra como `[TIPO]`.
 */
export async function loadTriageConversationWindow(db: TDb, input: { organizacaoId: string; chatId: string }): Promise<TTriageMessage[]> {
	const messages = await db.query.chatMessages.findMany({
		where: and(eq(chatMessages.chatId, input.chatId), eq(chatMessages.organizacaoId, input.organizacaoId)),
		orderBy: [desc(chatMessages.dataEnvio), desc(chatMessages.id)],
		limit: TRIAGE_MESSAGE_WINDOW,
		columns: { autorTipo: true, conteudoTexto: true, conteudoMidiaTipo: true, conteudoMidiaTextoProcessado: true },
	});
	return messages
		.slice()
		.reverse()
		.map((message) => ({
			autor: describeAuthor(message.autorTipo),
			texto:
				message.conteudoTexto || message.conteudoMidiaTextoProcessado || (message.conteudoMidiaTipo !== "TEXTO" ? `[${message.conteudoMidiaTipo}]` : ""),
		}))
		.filter((message) => message.texto.length > 0);
}
