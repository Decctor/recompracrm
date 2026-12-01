import { getClientClubLink } from "@/lib/links/client-club";
import type { TMessageTemplateContent } from "@/schemas/message-templates";

/**
 * O template usa o link do clube? Botão "Extrato do clube" ou a variável `clientClubLink` em
 * qualquer parte do conteúdo (corpo, cabeçalho de texto, assunto do e-mail).
 */
export function messageTemplateUsesClubLink(content: TMessageTemplateContent): boolean {
	if (content.botoes.some((button) => button.tipo === "URL_PRESET" && button.preset === "CLIENT_CLUB_LINK")) return true;
	return JSON.stringify(content).includes("clientClubLink");
}

/**
 * Resolve o link do clube só quando o template o usa: o disparo de campanha é caminho quente e a
 * maioria dos templates não precisa de uma escrita a mais por destinatário.
 */
export async function resolveMessageTemplateClubLink({
	content,
	organizationId,
	clientId,
	origin,
}: {
	content: TMessageTemplateContent;
	organizationId: string;
	clientId: string | null | undefined;
	origin: string;
}): Promise<{ codigo: string; url: string } | null> {
	if (!clientId || !origin || !messageTemplateUsesClubLink(content)) return null;
	return getClientClubLink({ organizacaoId: organizationId, clienteId: clientId, origem: "MENSAGEM_WHATSAPP", origin });
}
