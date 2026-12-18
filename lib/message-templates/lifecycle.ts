import type { TMessageTemplateContent, TMessageTemplateMetadata } from "@/schemas/message-templates";
import type { TMessageTemplateLifecycleFilterEnum } from "@/schemas/enums";
import { convertHtmlToWhatsappText } from "./formatting";
import { convertInternalVariablesToPositional } from "./parsing";
import { describeMessageTemplateReason, type TMessageTemplateReasonView } from "./reasons";
import type {
	TMessageTemplateApprovalStatus,
	TMessageTemplateCategory,
	TMessageTemplatePhoneMetadata,
	TMessageTemplateQuality,
	TMessageTemplateStatus,
} from "./types";

/**
 * Ciclo de vida de um template, derivado — nunca gravado. Junta o que antes eram três "status"
 * (a coluna manual, o status da Meta por número e o `statusGeral`) num estado só, com a próxima ação
 * da loja. A coluna `status` só vale para ARQUIVADO; o resto vem de `metadados.porNumeroTelefone`
 * filtrado pelos números conectados.
 */
export type TMessageTemplateLifecycleState =
	| "ARQUIVADO"
	| "SEM_NUMERO"
	| "RASCUNHO"
	| "REJEITADO"
	| "DESABILITADO"
	| "PAUSADO"
	| "EM_ANALISE"
	| "PARCIAL"
	| "APROVADO";

/**
 * - ENVIAR: há números para onde enviar (nunca enviado, número novo ou alterações não enviadas).
 * - CORRIGIR: abrir o builder para mudar o que a Meta recusou ou pausou.
 * - DUPLICAR: a Meta desativou; não dá para editar, só criar outro.
 * - ATUALIZAR: em análise, nada a fazer além de consultar a Meta.
 * - TESTAR: aprovado e em dia.
 * - DESARQUIVAR: arquivado.
 */
export type TMessageTemplateLifecycleAction = "ENVIAR" | "CORRIGIR" | "DUPLICAR" | "ATUALIZAR" | "TESTAR" | "DESARQUIVAR";

export type TMessageTemplateLifecyclePhone = {
	telefoneId: string;
	status: TMessageTemplateApprovalStatus | "NAO_ENVIADO";
	qualidade: TMessageTemplateQuality | null;
	alteracoesNaoEnviadas: boolean;
	/** Este número recebe o template num envio agora. */
	paraEnviar: boolean;
	dataEnvio: string | null;
	motivo: TMessageTemplateReasonView | null;
};

export type TMessageTemplateLifecycle = {
	estado: TMessageTemplateLifecycleState;
	acao: TMessageTemplateLifecycleAction | null;
	/** O próximo passo é da loja (enviar, corrigir, duplicar). */
	precisaAcao: boolean;
	/** O conteúdo ou a categoria local diferem do que foi enviado a algum número. */
	alteracoesNaoEnviadas: boolean;
	telefonesConectados: number;
	telefonesAprovados: number;
	/** Quantos números receberiam o template num envio agora. */
	telefonesParaEnviar: number;
	/** Envio mais recente entre os números conectados. */
	dataEnvio: string | null;
	/** Motivo do pior número (rejeitado, pausado ou desativado). */
	motivo: TMessageTemplateReasonView | null;
	telefones: TMessageTemplateLifecyclePhone[];
};

type TLifecycleTemplate = {
	status: TMessageTemplateStatus;
	categoria: TMessageTemplateCategory;
	conteudo: TMessageTemplateContent;
	metadados: TMessageTemplateMetadata;
};

type TSubmissionSource = { conteudo: TMessageTemplateContent; categoria: TMessageTemplateCategory };

function stableStringify(value: unknown): string {
	if (value === null || value === undefined) return "null";
	if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
	if (typeof value === "object") {
		const entries = Object.entries(value as Record<string, unknown>)
			.filter(([, entry]) => entry !== undefined && entry !== null)
			.sort(([a], [b]) => a.localeCompare(b));
		return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(",")}}`;
	}
	return JSON.stringify(value);
}

/**
 * O que a Meta efetivamente recebe, e nada mais: categoria, cabeçalho, o texto do corpo já no formato do
 * WhatsApp, rodapé e botões. Assunto e preheader são do e-mail; o handle da mídia é efêmero. Comparar por
 * aqui, e não pelo HTML cru, faz o conteúdo trazido pelo sync (que reescreve o HTML) bater com o enviado.
 */
export function buildMessageTemplateSubmissionSignature({ conteudo, categoria }: TSubmissionSource): string {
	const header = conteudo.cabecalho;
	return stableStringify({
		categoria,
		cabecalho:
			header && header.tipo !== "NENHUM"
				? {
						tipo: header.tipo,
						texto: header.conteudoTexto?.trim() || null,
						midia: header.conteudoMidiaUrl || null,
						localizacao: header.conteudoLocalizacao ?? null,
						preset: header.imagemDinamicaPreset ?? null,
					}
				: null,
		corpo: convertInternalVariablesToPositional(convertHtmlToWhatsappText(conteudo.corpo.conteudo), conteudo.corpo.parametros),
		variaveis: conteudo.corpo.parametros.map((parameter) => parameter.identificadorInterno),
		rodape: conteudo.rodape?.trim() || null,
		botoes: conteudo.botoes.map((button) => ({
			tipo: button.tipo === "RESPOSTA_PESQUISA" ? "RESPOSTA RÁPIDA" : button.tipo,
			texto: button.texto,
			url: "url" in button ? button.url : null,
			telefone: "telefone" in button ? button.telefone : null,
			preset: "preset" in button ? button.preset : null,
		})),
	});
}

/** Sem registro do que foi enviado (entradas antigas) não se sabe, e não se acusa nada. */
export function hasUnsentMessageTemplateChanges({
	template,
	entry,
}: {
	template: TSubmissionSource;
	entry: TMessageTemplatePhoneMetadata | null | undefined;
}): boolean {
	if (!entry?.conteudoEnviado) return false;
	const sent = buildMessageTemplateSubmissionSignature({
		conteudo: entry.conteudoEnviado,
		categoria: entry.categoriaEnviada ?? template.categoria,
	});
	return sent !== buildMessageTemplateSubmissionSignature(template);
}

export type TMessageTemplateSubmissionTarget = { telefoneId: string; modo: "create" | "upsert" };

/**
 * Para quais números conectados um envio agora faz sentido.
 *
 * - Sem entrada: cria na Meta.
 * - Em análise ou desativado: a Meta não aceita edição; fica de fora.
 * - Com alterações não enviadas: edita.
 * - Rejeitado sem alteração: reenviar o mesmo conteúdo só seria recusado de novo; fica de fora.
 *   Exceção: entradas antigas, sem registro do que foi enviado, podem ser reenviadas.
 * - Em dia: fica de fora.
 */
export function resolveMessageTemplateSubmissionTargets({
	template,
	connectedPhoneIds,
}: {
	template: TSubmissionSource & { metadados: TMessageTemplateMetadata };
	connectedPhoneIds: Iterable<string>;
}): TMessageTemplateSubmissionTarget[] {
	const targets: TMessageTemplateSubmissionTarget[] = [];
	for (const telefoneId of connectedPhoneIds) {
		const entry = template.metadados.porNumeroTelefone[telefoneId];
		if (!entry) {
			targets.push({ telefoneId, modo: "create" });
			continue;
		}
		if (entry.status === "PENDENTE" || entry.status === "DESABILITADO") continue;
		if (entry.status === "RASCUNHO") {
			targets.push({ telefoneId, modo: "upsert" });
			continue;
		}
		if (!entry.conteudoEnviado) {
			if (entry.status === "REJEITADO") targets.push({ telefoneId, modo: "upsert" });
			continue;
		}
		if (hasUnsentMessageTemplateChanges({ template, entry })) targets.push({ telefoneId, modo: "upsert" });
	}
	return targets;
}

const PROBLEM_STATUSES = ["REJEITADO", "DESABILITADO", "PAUSADO"] as const;
type TProblemStatus = (typeof PROBLEM_STATUSES)[number];

function isProblemStatus(status: string): status is TProblemStatus {
	return (PROBLEM_STATUSES as readonly string[]).includes(status);
}

export function resolveMessageTemplateLifecycle({
	template,
	connectedPhoneIds,
}: {
	template: TLifecycleTemplate;
	connectedPhoneIds: ReadonlySet<string> | readonly string[];
}): TMessageTemplateLifecycle {
	const phoneIds = [...connectedPhoneIds];
	const targetIds = new Set(resolveMessageTemplateSubmissionTargets({ template, connectedPhoneIds: phoneIds }).map((target) => target.telefoneId));
	const telefones: TMessageTemplateLifecyclePhone[] = phoneIds.map((telefoneId) => {
		const entry = template.metadados.porNumeroTelefone[telefoneId];
		const paraEnviar = targetIds.has(telefoneId);
		if (!entry) return { telefoneId, status: "NAO_ENVIADO", qualidade: null, alteracoesNaoEnviadas: false, paraEnviar, dataEnvio: null, motivo: null };
		return {
			telefoneId,
			status: entry.status,
			qualidade: entry.qualidade,
			alteracoesNaoEnviadas: hasUnsentMessageTemplateChanges({ template, entry }),
			paraEnviar,
			dataEnvio: entry.dataEnvio ?? null,
			motivo: isProblemStatus(entry.status) ? describeMessageTemplateReason({ status: entry.status, motivo: entry.motivo }) : null,
		};
	});
	const sent = telefones.filter((phone) => phone.status !== "NAO_ENVIADO");
	const has = (status: TMessageTemplateApprovalStatus) => sent.some((phone) => phone.status === status);
	const telefonesParaEnviar = targetIds.size;
	const alteracoesNaoEnviadas = telefones.some((phone) => phone.alteracoesNaoEnviadas);

	let estado: TMessageTemplateLifecycleState;
	if (template.status === "ARQUIVADO") estado = "ARQUIVADO";
	else if (phoneIds.length === 0) estado = "SEM_NUMERO";
	else if (sent.length === 0) estado = "RASCUNHO";
	else if (has("REJEITADO")) estado = "REJEITADO";
	else if (has("DESABILITADO")) estado = "DESABILITADO";
	else if (has("PAUSADO")) estado = "PAUSADO";
	else if (has("PENDENTE") || has("RASCUNHO")) estado = "EM_ANALISE";
	else if (sent.length < phoneIds.length) estado = "PARCIAL";
	else estado = "APROVADO";

	const canSend = telefonesParaEnviar > 0;
	const acao = resolveLifecycleAction({ estado, canSend, alteracoesNaoEnviadas });
	const worstProblem = PROBLEM_STATUSES.map((status) => telefones.find((phone) => phone.status === status)).find(Boolean);
	const sendDates = telefones.map((phone) => phone.dataEnvio).filter((date): date is string => !!date);

	return {
		estado,
		acao,
		precisaAcao: estado !== "ARQUIVADO" && (acao === "ENVIAR" || acao === "CORRIGIR" || acao === "DUPLICAR"),
		alteracoesNaoEnviadas,
		telefonesConectados: phoneIds.length,
		telefonesAprovados: telefones.filter((phone) => phone.status === "APROVADO").length,
		telefonesParaEnviar,
		dataEnvio: sendDates.length > 0 ? sendDates.reduce((latest, date) => (date > latest ? date : latest)) : null,
		motivo: worstProblem?.motivo ?? null,
		telefones,
	};
}

function resolveLifecycleAction({
	estado,
	canSend,
	alteracoesNaoEnviadas,
}: {
	estado: TMessageTemplateLifecycleState;
	canSend: boolean;
	alteracoesNaoEnviadas: boolean;
}): TMessageTemplateLifecycleAction | null {
	switch (estado) {
		case "ARQUIVADO":
			return "DESARQUIVAR";
		case "SEM_NUMERO":
			return null;
		case "RASCUNHO":
		case "PARCIAL":
			return canSend ? "ENVIAR" : "TESTAR";
		case "REJEITADO":
		case "PAUSADO":
			// Já corrigido localmente: o passo é reenviar.
			return alteracoesNaoEnviadas && canSend ? "ENVIAR" : "CORRIGIR";
		case "DESABILITADO":
			return "DUPLICAR";
		case "EM_ANALISE":
			return canSend ? "ENVIAR" : "ATUALIZAR";
		case "APROVADO":
			return canSend ? "ENVIAR" : "TESTAR";
	}
}

export function matchesMessageTemplateLifecycleFilter(lifecycle: TMessageTemplateLifecycle, filter: TMessageTemplateLifecycleFilterEnum): boolean {
	switch (filter) {
		case "TODOS":
			return lifecycle.estado !== "ARQUIVADO";
		case "ACAO":
			return lifecycle.precisaAcao;
		case "RASCUNHO":
			return lifecycle.estado === "RASCUNHO" || lifecycle.estado === "SEM_NUMERO";
		case "EM_ANALISE":
			return lifecycle.estado === "EM_ANALISE";
		case "COM_PROBLEMA":
			return lifecycle.estado === "REJEITADO" || lifecycle.estado === "PAUSADO" || lifecycle.estado === "DESABILITADO";
		case "APROVADO":
			return lifecycle.estado === "APROVADO" || lifecycle.estado === "PARCIAL";
		case "ARQUIVADO":
			return lifecycle.estado === "ARQUIVADO";
	}
}

/** Ordem de "Precisam de ação": o que já trava campanha vem antes do que ainda nem foi enviado. */
export function getMessageTemplateLifecycleUrgency(lifecycle: TMessageTemplateLifecycle): number {
	switch (lifecycle.estado) {
		case "REJEITADO":
			return 0;
		case "DESABILITADO":
			return 1;
		case "PAUSADO":
			return 2;
		case "PARCIAL":
			return 3;
		case "APROVADO":
		case "EM_ANALISE":
			return 4;
		case "RASCUNHO":
			return 5;
		default:
			return 6;
	}
}

/**
 * O template como a Meta o aprovou naquele número, para montar o envio.
 *
 * Salvar sem enviar deixa o conteúdo local diferente do aprovado. A Meta usa o texto dela, mas os
 * parâmetros, a mídia do cabeçalho e os botões saem do conteúdo que montamos: com o local, uma variável
 * nova não enviada viraria um parâmetro a mais e a Meta recusaria a mensagem. Por isso todo disparo
 * por WhatsApp usa o que foi enviado àquele número; sem registro (entradas antigas), usa o local.
 */
export function resolveMessageTemplateForWhatsappPhone<T extends TSubmissionSource & { metadados: TMessageTemplateMetadata }>({
	template,
	phoneId,
}: {
	template: T;
	phoneId: string | null | undefined;
}): T {
	const entry = phoneId ? template.metadados.porNumeroTelefone[phoneId] : null;
	if (!entry?.conteudoEnviado) return template;
	return { ...template, conteudo: entry.conteudoEnviado, categoria: entry.categoriaEnviada ?? template.categoria };
}

/**
 * Entrada de um número logo depois de enviar à Meta. Guarda o que foi enviado para saber, depois, se o
 * template local mudou. `idExterno` nulo = número que não passa pela Meta (aprovado na hora).
 */
export function buildSubmittedPhoneMetadata({
	template,
	idExterno,
	at,
}: {
	template: TSubmissionSource;
	idExterno: string | null;
	at: Date;
}): TMessageTemplatePhoneMetadata {
	return {
		idExterno: idExterno ?? "",
		status: idExterno ? "PENDENTE" : "APROVADO",
		qualidade: idExterno ? "PENDENTE" : "ALTA",
		conteudoEnviado: template.conteudo,
		categoriaEnviada: template.categoria,
		dataEnvio: at.toISOString(),
		motivo: null,
	};
}

/**
 * Como gravar o que o sync trouxe da Meta para um número.
 *
 * O sync reescreve o conteúdo local com o da Meta. Se a loja tem alterações salvas e ainda não enviadas,
 * isso apagaria o trabalho dela: nesse caso só o número é atualizado (status, qualidade, motivo) e o
 * template local fica como está. Sem alterações pendentes, o local vira o da Meta e o enviado também.
 */
export function resolveSyncedPhoneWrite({
	template,
	phoneId,
	patch,
	rejectedReason,
	at,
}: {
	template: TSubmissionSource & { metadados: TMessageTemplateMetadata };
	phoneId: string;
	patch: {
		conteudo: TMessageTemplateContent;
		categoria: TMessageTemplateCategory;
		metadados: TMessageTemplateMetadata;
	};
	/** `rejected_reason` do template na Meta, quando veio. */
	rejectedReason?: string | null;
	at: Date;
}): { keepLocalContent: boolean; phoneMetadata: TMessageTemplatePhoneMetadata } {
	const current = template.metadados.porNumeroTelefone[phoneId];
	const incoming = patch.metadados.porNumeroTelefone[phoneId];
	if (!incoming) throw new Error("Patch de sincronização não produziu metadados para o telefone.");
	const keepLocalContent = hasUnsentMessageTemplateChanges({ template, entry: current });

	return {
		keepLocalContent,
		phoneMetadata: {
			...current,
			...incoming,
			conteudoEnviado: keepLocalContent ? current?.conteudoEnviado : patch.conteudo,
			categoriaEnviada: keepLocalContent ? current?.categoriaEnviada : patch.categoria,
			dataEnvio: current?.dataEnvio ?? null,
			motivo: resolveSyncedReason({ status: incoming.status, current: current?.motivo ?? null, rejectedReason, at }),
		},
	};
}

function resolveSyncedReason({
	status,
	current,
	rejectedReason,
	at,
}: {
	status: TMessageTemplateApprovalStatus;
	current: TMessageTemplatePhoneMetadata["motivo"];
	rejectedReason?: string | null;
	at: Date;
}): TMessageTemplatePhoneMetadata["motivo"] {
	if (!isProblemStatus(status)) return null;
	// O webhook traz mais (título da pausa, detalhe do formato); só substitui quando a Meta trouxe um código novo.
	const code = rejectedReason?.trim();
	if (status === "REJEITADO" && code && code.toUpperCase() !== "NONE" && code !== current?.codigo) {
		return { codigo: code, titulo: null, detalhe: null, recomendacao: null, data: at.toISOString() };
	}
	return current ?? null;
}
