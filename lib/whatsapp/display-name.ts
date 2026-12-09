import type { TMetaNameStatus } from "./channel-activation";

/**
 * Troca do nome de exibição de um número oficial. A Meta não devolve protocolo: o pedido é
 * acompanhado pelo estado do próprio número (`new_display_name` + `new_name_status`) e pelo webhook
 * `phone_number_name_update`, que traz a decisão e o motivo da recusa. Guardamos em
 * `metadados.pedidoNome` só o que a Meta não guarda por nós (quem pediu, quando, o motivo da recusa
 * e quando a troca foi concluída); o estado vivo vem sempre da Meta.
 *
 * Depois da aprovação o nome só vale quando o número é registrado de novo (`/{phone-id}/register`,
 * com o PIN da confirmação em duas etapas), em até 14 dias; passado o prazo, o pedido volta para a
 * revisão. Números em coexistência (também no app WhatsApp Business) trocam nome e perfil pelo app.
 *
 * Puro: quem fala com a Meta e com o banco são as rotas em `app/api/whatsapp-connections/`.
 */

/** Dias que a Meta dá para registrar o número de novo depois de aprovar o nome. */
export const WHATSAPP_DISPLAY_NAME_REGISTRATION_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Um pedido concluído segue visível por este tempo, para a loja ver que deu certo. */
const CONCLUDED_VISIBLE_DAYS = 30;

export type TWhatsappDisplayNameDecision = "APROVADO" | "RECUSADO" | "ADIADO";

export type TWhatsappDisplayNameRequest = {
	nome: string;
	solicitadoEm: string;
	/** null quando o pedido foi feito fora do RecompraCRM (WhatsApp Manager) e chegou pelo webhook. */
	autorId: string | null;
	decisao: TWhatsappDisplayNameDecision | null;
	decididoEm: string | null;
	motivoRecusa: string | null;
	/** Registro refeito com sucesso: o nome novo passou a valer. */
	concluidoEm: string | null;
};

export type TWhatsappDisplayNameStage = "EM_ANALISE" | "APROVADO" | "RECUSADO" | "EXPIRADO" | "CONCLUIDO";

export type TWhatsappDisplayNameView = {
	atual: string;
	statusAtual: TMetaNameStatus | null;
	pedido: {
		nome: string;
		etapa: TWhatsappDisplayNameStage;
		solicitadoEm: string | null;
		decididoEm: string | null;
		motivoRecusa: string | null;
		/** Até quando dá para concluir a troca (só na etapa APROVADO). */
		prazoRegistro: string | null;
		concluidoEm: string | null;
	} | null;
	/** Um pedido novo só faz sentido sem outro em análise ou aprovado esperando o registro. */
	podePedir: boolean;
};

/** Campos de nome do telefone na Meta. Desconhecidos viram null. */
export type TMetaPhoneNameState = {
	verifiedName: string | null;
	nameStatus: TMetaNameStatus | null;
	newDisplayName: string | null;
	newNameStatus: TMetaNameStatus | null;
};

export const META_PHONE_NAME_FIELDS = "verified_name,name_status,new_display_name,new_name_status";

const NAME_STATUSES: readonly TMetaNameStatus[] = ["APPROVED", "AVAILABLE_WITHOUT_REVIEW", "PENDING_REVIEW", "DECLINED", "EXPIRED", "NONE"];

function nameStatusOrNull(value: unknown): TMetaNameStatus | null {
	return NAME_STATUSES.includes(value as TMetaNameStatus) ? (value as TMetaNameStatus) : null;
}

function textOrNull(value: unknown) {
	return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function mapMetaPhoneNameFields(body: Record<string, unknown> | null | undefined): TMetaPhoneNameState {
	return {
		verifiedName: textOrNull(body?.verified_name),
		nameStatus: nameStatusOrNull(body?.name_status),
		newDisplayName: textOrNull(body?.new_display_name),
		newNameStatus: nameStatusOrNull(body?.new_name_status),
	};
}

function sameName(a: string | null | undefined, b: string | null | undefined) {
	if (!a || !b) return false;
	return a.trim().toLocaleLowerCase("pt-BR") === b.trim().toLocaleLowerCase("pt-BR");
}

function addDays(iso: string, days: number) {
	return new Date(new Date(iso).getTime() + days * DAY_MS).toISOString();
}

/**
 * O que a tela mostra sobre o nome. A Meta manda no estado (`new_name_status`); o pedido local
 * completa com datas e motivo, e decide sozinho só quando a Meta não diz nada (campo ausente).
 */
export function resolveWhatsappDisplayNameView({
	fallbackName,
	meta,
	pedido,
	now,
}: {
	fallbackName: string;
	meta: TMetaPhoneNameState;
	pedido: TWhatsappDisplayNameRequest | null | undefined;
	now: Date;
}): TWhatsappDisplayNameView {
	const atual = meta.verifiedName ?? fallbackName;
	const base = { atual, statusAtual: meta.nameStatus };

	const requestedName = meta.newDisplayName ?? pedido?.nome ?? null;
	if (!requestedName) return { ...base, pedido: null, podePedir: true };

	const local = pedido && sameName(pedido.nome, requestedName) ? pedido : null;
	const solicitadoEm = local?.solicitadoEm ?? null;
	const decididoEm = local?.decididoEm ?? null;

	// Concluído: o registro foi refeito, ou o nome pedido já é o nome em vigor.
	if (local?.concluidoEm || (sameName(requestedName, meta.verifiedName) && !meta.newDisplayName)) {
		const concluidoEm = local?.concluidoEm ?? decididoEm;
		const visible = concluidoEm ? now.getTime() - new Date(concluidoEm).getTime() <= CONCLUDED_VISIBLE_DAYS * DAY_MS : false;
		if (!visible) return { ...base, pedido: null, podePedir: true };
		return {
			...base,
			pedido: { nome: requestedName, etapa: "CONCLUIDO", solicitadoEm, decididoEm, motivoRecusa: null, prazoRegistro: null, concluidoEm },
			podePedir: true,
		};
	}

	const etapa = resolveStage({ metaStatus: meta.newDisplayName ? meta.newNameStatus : null, local });
	if (!etapa) return { ...base, pedido: null, podePedir: true };

	let prazoRegistro: string | null = null;
	let finalStage = etapa;
	if (etapa === "APROVADO") {
		const approvedAt = decididoEm ?? solicitadoEm;
		prazoRegistro = approvedAt ? addDays(approvedAt, WHATSAPP_DISPLAY_NAME_REGISTRATION_DAYS) : null;
		if (prazoRegistro && new Date(prazoRegistro).getTime() < now.getTime()) {
			finalStage = "EXPIRADO";
			prazoRegistro = null;
		}
	}

	return {
		...base,
		pedido: {
			nome: requestedName,
			etapa: finalStage,
			solicitadoEm,
			decididoEm,
			motivoRecusa: finalStage === "RECUSADO" ? (local?.motivoRecusa ?? null) : null,
			prazoRegistro,
			concluidoEm: null,
		},
		podePedir: finalStage !== "EM_ANALISE" && finalStage !== "APROVADO",
	};
}

function resolveStage({
	metaStatus,
	local,
}: {
	metaStatus: TMetaNameStatus | null;
	local: TWhatsappDisplayNameRequest | null;
}): Exclude<TWhatsappDisplayNameStage, "CONCLUIDO"> | null {
	switch (metaStatus) {
		case "PENDING_REVIEW":
			return "EM_ANALISE";
		case "APPROVED":
		case "AVAILABLE_WITHOUT_REVIEW":
			return "APROVADO";
		case "DECLINED":
			return "RECUSADO";
		case "EXPIRED":
			return "EXPIRADO";
		default:
			break;
	}
	if (!local) return null;
	if (local.decisao === "APROVADO") return "APROVADO";
	if (local.decisao === "RECUSADO") return "RECUSADO";
	return "EM_ANALISE";
}

// ------------------------------------------------------------------ pedido

/** Regras que dá para checar antes de mandar: o resto (diretrizes de marca) a Meta revisa. */
export function validateWhatsappDisplayName({ nome, atual }: { nome: string; atual: string }): string | null {
	const value = nome.trim();
	if (!value) return "Informe o novo nome.";
	if (value.length < 3) return "O nome precisa de pelo menos 3 caracteres.";
	if (sameName(value, atual)) return "Esse já é o nome em vigor.";
	if (/https?:\/\/|www\.|\.com(\.br)?\b/i.test(value)) return "A Meta recusa nomes com endereço de site.";
	return null;
}

export function buildWhatsappDisplayNameRequest({ nome, autorId, now }: { nome: string; autorId: string; now: Date }): TWhatsappDisplayNameRequest {
	return {
		nome: nome.trim(),
		solicitadoEm: now.toISOString(),
		autorId,
		decisao: null,
		decididoEm: null,
		motivoRecusa: null,
		concluidoEm: null,
	};
}

export function markWhatsappDisplayNameConcluded(pedido: TWhatsappDisplayNameRequest, now: Date): TWhatsappDisplayNameRequest {
	return { ...pedido, concluidoEm: now.toISOString() };
}

// ------------------------------------------------------------------ webhook

export type TWhatsappDisplayNameEvent = {
	whatsappBusinessAccountId: string;
	numero: string;
	decisao: TWhatsappDisplayNameDecision;
	nomeSolicitado: string | null;
	motivoRecusa: string | null;
};

const DECISIONS: Record<string, TWhatsappDisplayNameDecision> = {
	APPROVED: "APROVADO",
	REJECTED: "RECUSADO",
	DECLINED: "RECUSADO",
	DEFERRED: "ADIADO",
};

/**
 * `phone_number_name_update`: o `entry.id` é o WABA e o número vem como `display_phone_number`
 * (sem o ID do telefone). Decisões desconhecidas são ignoradas.
 */
export function parseWhatsappDisplayNameWebhook(body: unknown): TWhatsappDisplayNameEvent[] {
	const entries = (body as { entry?: unknown })?.entry;
	if (!Array.isArray(entries)) return [];
	const events: TWhatsappDisplayNameEvent[] = [];
	for (const entry of entries as Array<{ id?: unknown; changes?: unknown }>) {
		if (!Array.isArray(entry?.changes)) continue;
		for (const change of entry.changes as Array<{ field?: unknown; value?: Record<string, unknown> }>) {
			if (change?.field !== "phone_number_name_update") continue;
			const whatsappBusinessAccountId = textOrNull(entry.id);
			const numero = textOrNull(change.value?.display_phone_number);
			const decisao = DECISIONS[String(change.value?.decision ?? "").toUpperCase()];
			if (!whatsappBusinessAccountId || !numero || !decisao) continue;
			events.push({
				whatsappBusinessAccountId,
				numero,
				decisao,
				nomeSolicitado: textOrNull(change.value?.requested_verified_name),
				motivoRecusa: textOrNull(change.value?.rejection_reason),
			});
		}
	}
	return events;
}

/** Mesmo número com ou sem DDI/formatação: "+55 34 99812-4410" ≡ "34998124410". */
export function isSameWhatsappNumber(a: string, b: string) {
	const left = a.replace(/\D/g, "");
	const right = b.replace(/\D/g, "");
	if (!left || !right) return false;
	if (left === right) return true;
	const [longer, shorter] = left.length >= right.length ? [left, right] : [right, left];
	return shorter.length >= 10 && longer.endsWith(shorter);
}

/**
 * Aplica a decisão da Meta ao pedido guardado. Pedido de outro nome (ou nenhum) vira um pedido
 * novo, sem autor: foi feito fora daqui. "Adiado" mantém o pedido em análise.
 */
export function applyWhatsappDisplayNameDecision({
	pedido,
	event,
	now,
}: {
	pedido: TWhatsappDisplayNameRequest | null | undefined;
	event: TWhatsappDisplayNameEvent;
	now: Date;
}): TWhatsappDisplayNameRequest {
	const nome = event.nomeSolicitado ?? pedido?.nome ?? "";
	const current: TWhatsappDisplayNameRequest =
		pedido && (!event.nomeSolicitado || sameName(pedido.nome, event.nomeSolicitado))
			? pedido
			: { nome, solicitadoEm: now.toISOString(), autorId: null, decisao: null, decididoEm: null, motivoRecusa: null, concluidoEm: null };
	if (event.decisao === "ADIADO") return { ...current, decisao: "ADIADO" };
	return {
		...current,
		decisao: event.decisao,
		decididoEm: now.toISOString(),
		motivoRecusa: event.decisao === "RECUSADO" ? event.motivoRecusa : null,
		concluidoEm: null,
	};
}

/** Rótulo e tom de cada etapa, para a página e o modal. */
export const WHATSAPP_DISPLAY_NAME_STAGE_LABELS: Record<
	TWhatsappDisplayNameStage,
	{ label: string; tone: "info" | "success" | "danger" | "warning" }
> = {
	EM_ANALISE: { label: "EM ANÁLISE NA META", tone: "info" },
	APROVADO: { label: "APROVADO · FALTA CONCLUIR", tone: "warning" },
	RECUSADO: { label: "RECUSADO", tone: "danger" },
	EXPIRADO: { label: "PRAZO VENCIDO", tone: "warning" },
	CONCLUIDO: { label: "TROCADO", tone: "success" },
};
