import type { TMessageTemplatePhoneMetadata } from "./types";

export type TMessageTemplateReason = NonNullable<TMessageTemplatePhoneMetadata["motivo"]>;

/**
 * Códigos que a Meta manda em `reason` (rejeição) e em `other_info.title` (pausa/desativação) do webhook
 * `message_template_status_update`, e em `rejected_reason` do template. Referência:
 * developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/message_template_status_update
 *
 * O texto fala com a loja: o que aconteceu e o que fazer. O código cru fica guardado para o suporte.
 */
const REASON_TEXTS: Record<string, string> = {
	INCORRECT_CATEGORY:
		"O texto não combina com a categoria escolhida. Se a mensagem tem oferta, desconto ou convite para comprar, use Marketing; se não, tire a parte promocional e reenvie.",
	TAG_CONTENT_MISMATCH:
		"O texto não combina com a categoria escolhida. Se a mensagem tem oferta, desconto ou convite para comprar, use Marketing; se não, tire a parte promocional e reenvie.",
	CATEGORY_NOT_AVAILABLE: "Esta categoria não está disponível para o número. Troque a categoria e reenvie.",
	INVALID_FORMAT:
		"Algo no formato não passou: variável no começo ou no fim do texto, duas variáveis seguidas sem texto entre elas, ou texto curto demais para a quantidade de variáveis.",
	PROMOTIONAL: "A Meta considerou o conteúdo fora das regras de comércio dela. Revise promessas, produtos e termos usados e reenvie.",
	ABUSIVE_CONTENT: "A Meta considerou o conteúdo inadequado. Reescreva sem termos agressivos, ameaças ou promessas exageradas.",
	SCAM:
		"A Meta viu sinais de golpe, como link encurtado, pedido de dados pessoais ou urgência exagerada. Use o link da loja e retire pedidos de dados.",
	FIRST_PAUSE:
		"Muitos clientes bloquearam ou denunciaram esta mensagem, e a Meta pausou o template por 3 horas. Revise o texto e o público antes do próximo envio.",
	SECOND_PAUSE:
		"A Meta pausou o template pela segunda vez (6 horas) por bloqueios e denúncias. Se acontecer de novo, ele é desativado. Reescreva a mensagem ou ajuste o público.",
	RATE_LIMITING_PAUSE: "A Meta pausou o template por excesso de envios num curto período. Ele volta sozinho; espalhe os disparos.",
	DISABLED: "A Meta desativou o template depois de pausas repetidas por bloqueios e denúncias. Crie uma versão nova, com outro texto.",
};

const STATUS_FALLBACK_TEXTS = {
	REJEITADO: "A Meta não informou o motivo. Revise o texto e a categoria e reenvie; se repetir, fale com o suporte.",
	PAUSADO: "A Meta pausou o template, em geral por bloqueios e denúncias de clientes. Ele volta sozinho; revise o texto e o público.",
	DESABILITADO: "A Meta desativou o template, em geral por bloqueios e denúncias repetidos. Crie uma versão nova, com outro texto.",
} as const;

export type TMessageTemplateReasonView = {
	/** Frase para a loja. */
	texto: string;
	/** Detalhe que a Meta mandou (em inglês, para formatos inválidos). */
	detalheMeta: string | null;
	/** Código cru, para o suporte. Null quando a Meta não mandou nenhum. */
	codigo: string | null;
	data: string | null;
};

/** `NONE` é o que a Meta manda quando não há motivo (ou na pausa); não é um motivo de verdade. */
function isMeaningfulReasonCode(code: string | null | undefined): code is string {
	return !!code && code.toUpperCase() !== "NONE";
}

export function describeMessageTemplateReason({
	status,
	motivo,
}: {
	status: "REJEITADO" | "PAUSADO" | "DESABILITADO";
	motivo: TMessageTemplateReason | null | undefined;
}): TMessageTemplateReasonView {
	const title = motivo?.titulo?.toUpperCase() ?? null;
	const code = isMeaningfulReasonCode(motivo?.codigo) ? motivo.codigo.toUpperCase() : null;
	// Na pausa, o que explica é o título (FIRST_PAUSE...); na rejeição, o código.
	const key = status === "REJEITADO" ? code : (title ?? code);
	const detail = [motivo?.detalhe, motivo?.recomendacao].filter(Boolean).join(" ") || null;

	return {
		texto: (key && REASON_TEXTS[key]) ?? STATUS_FALLBACK_TEXTS[status],
		detalheMeta: detail,
		codigo: key ?? null,
		data: motivo?.data ?? null,
	};
}

/**
 * Monta o motivo gravado a partir do webhook. Devolve null quando não há nada a guardar
 * (aprovação, análise), o que limpa um motivo anterior.
 */
export function buildMessageTemplateReasonFromWebhook({
	status,
	reason,
	otherInfoTitle,
	rejectionInfo,
	at,
}: {
	status: string | undefined;
	reason?: string | null;
	otherInfoTitle?: string | null;
	rejectionInfo?: { reason?: string | null; recommendation?: string | null } | null;
	at: Date;
}): TMessageTemplateReason | null {
	if (status !== "REJEITADO" && status !== "PAUSADO" && status !== "DESABILITADO") return null;
	return {
		codigo: reason?.trim() || "NONE",
		titulo: otherInfoTitle?.trim() || null,
		detalhe: rejectionInfo?.reason?.trim() || null,
		recomendacao: rejectionInfo?.recommendation?.trim() || null,
		data: at.toISOString(),
	};
}
