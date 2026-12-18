"use client";

import { Chip, type ChipSize } from "@/components/ui/chip";
import type { TMessageTemplateLifecycle, TMessageTemplateLifecycleState } from "@/lib/message-templates/lifecycle";
import { cn } from "@/lib/utils";
import type { TMessageTemplateLifecycleFilterEnum } from "@/schemas/enums";
import { Archive, Ban, CheckCircle2, CircleDashed, CircleX, Clock3, FilePenLine, PauseCircle } from "lucide-react";

type TTone = "neutral" | "info" | "success" | "warning" | "danger";

const TONE_CLASSES: Record<TTone, { badge: string; dot: string; surface: string }> = {
	neutral: {
		badge: "bg-muted text-muted-foreground",
		dot: "bg-muted-foreground",
		surface: "border-border bg-muted/40 text-muted-foreground",
	},
	info: {
		badge: "bg-info-surface text-info-surface-foreground",
		dot: "bg-info",
		surface: "border-info/20 bg-info-surface text-info-surface-foreground",
	},
	success: {
		badge: "bg-success-surface text-success-surface-foreground",
		dot: "bg-success",
		surface: "border-success/20 bg-success-surface text-success-surface-foreground",
	},
	warning: {
		badge: "bg-warning-surface text-warning-surface-foreground",
		dot: "bg-warning",
		surface: "border-warning/35 bg-warning-surface text-warning-surface-foreground",
	},
	danger: {
		badge: "bg-destructive-surface text-destructive-surface-foreground",
		dot: "bg-destructive",
		surface: "border-destructive/20 bg-destructive-surface text-destructive-surface-foreground",
	},
};

const STATE_TONES: Record<TMessageTemplateLifecycleState, TTone> = {
	ARQUIVADO: "neutral",
	SEM_NUMERO: "neutral",
	RASCUNHO: "neutral",
	REJEITADO: "danger",
	DESABILITADO: "danger",
	PAUSADO: "warning",
	EM_ANALISE: "info",
	PARCIAL: "warning",
	APROVADO: "success",
};

function renderLifecycleIcon(estado: TMessageTemplateLifecycleState) {
	switch (estado) {
		case "APROVADO":
			return <CheckCircle2 />;
		case "EM_ANALISE":
			return <Clock3 />;
		case "PARCIAL":
			return <CircleDashed />;
		case "PAUSADO":
			return <PauseCircle />;
		case "REJEITADO":
			return <CircleX />;
		case "DESABILITADO":
			return <Ban />;
		case "ARQUIVADO":
			return <Archive />;
		case "SEM_NUMERO":
		case "RASCUNHO":
			return <FilePenLine />;
	}
}

type TPhoneStatus = TMessageTemplateLifecycle["telefones"][number]["status"];

function renderPhoneStatusIcon(status: TPhoneStatus) {
	switch (status) {
		case "APROVADO":
			return <CheckCircle2 />;
		case "PENDENTE":
			return <Clock3 />;
		case "PAUSADO":
			return <PauseCircle />;
		case "REJEITADO":
			return <CircleX />;
		case "DESABILITADO":
			return <Ban />;
		case "NAO_ENVIADO":
		case "RASCUNHO":
			return <FilePenLine />;
	}
}

export const MESSAGE_TEMPLATE_LIFECYCLE_FILTER_LABELS: Record<TMessageTemplateLifecycleFilterEnum, string> = {
	TODOS: "Todos",
	ACAO: "Precisam de ação",
	RASCUNHO: "Rascunhos",
	EM_ANALISE: "Em análise",
	COM_PROBLEMA: "Recusados ou pausados",
	APROVADO: "Aprovados",
	ARQUIVADO: "Arquivados",
};

export function getMessageTemplateLifecycleLabel(ciclo: TMessageTemplateLifecycle, options?: { compact?: boolean }) {
	switch (ciclo.estado) {
		case "ARQUIVADO":
			return "ARQUIVADO";
		case "SEM_NUMERO":
		case "RASCUNHO":
			return "RASCUNHO";
		case "REJEITADO":
			return "REJEITADO";
		case "DESABILITADO":
			return "DESATIVADO";
		case "PAUSADO":
			return "PAUSADO";
		case "EM_ANALISE":
			return "EM ANÁLISE";
		case "PARCIAL":
			return options?.compact ? "PARCIAL" : `APROVADO EM ${ciclo.telefonesAprovados} DE ${ciclo.telefonesConectados}`;
		case "APROVADO":
			return "APROVADO";
	}
}

export function getMessageTemplateLifecycleTone(ciclo: TMessageTemplateLifecycle) {
	return TONE_CLASSES[STATE_TONES[ciclo.estado]];
}

export function MessageTemplateLifecycleBadge({
	ciclo,
	compact = false,
	size = "md",
	className,
}: {
	ciclo: TMessageTemplateLifecycle;
	compact?: boolean;
	size?: ChipSize;
	className?: string;
}) {
	const tone = getMessageTemplateLifecycleTone(ciclo);
	return (
		<Chip.Root size={size} shape="xl" className={cn(tone.badge, className)}>
			<Chip.Icon>{renderLifecycleIcon(ciclo.estado)}</Chip.Icon>
			<Chip.Label caps weight="bold">
				{getMessageTemplateLifecycleLabel(ciclo, { compact })}
			</Chip.Label>
		</Chip.Root>
	);
}

export function MessageTemplatePhoneStatusBadge({
	status,
	size = "sm",
	className,
}: {
	status: TPhoneStatus;
	size?: ChipSize;
	className?: string;
}) {
	return (
		<Chip.Root size={size} shape="xl" className={cn(MESSAGE_TEMPLATE_PHONE_STATUS_TONES[status], "py-1", className)}>
			<Chip.Icon>{renderPhoneStatusIcon(status)}</Chip.Icon>
			<Chip.Label caps weight="bold">
				{MESSAGE_TEMPLATE_PHONE_STATUS_LABELS[status]}
			</Chip.Label>
		</Chip.Root>
	);
}

/** Rótulo do botão da ação principal. */
export function getMessageTemplateLifecycleActionLabel(ciclo: TMessageTemplateLifecycle) {
	switch (ciclo.acao) {
		case "ENVIAR": {
			if (ciclo.estado === "RASCUNHO") return "ENVIAR PARA APROVAÇÃO";
			if (ciclo.estado === "REJEITADO" || ciclo.estado === "PAUSADO") return "REENVIAR CORREÇÃO";
			if (ciclo.alteracoesNaoEnviadas) return "ENVIAR ALTERAÇÕES";
			return ciclo.telefonesParaEnviar === 1 ? "ENVIAR PARA +1 NÚMERO" : `ENVIAR PARA +${ciclo.telefonesParaEnviar} NÚMEROS`;
		}
		case "CORRIGIR":
			return ciclo.estado === "PAUSADO" ? "REVISAR TEXTO" : "CORRIGIR E REENVIAR";
		case "DUPLICAR":
			return "CRIAR NOVA VERSÃO";
		case "ATUALIZAR":
			return "ATUALIZAR STATUS";
		case "TESTAR":
			return "TESTAR";
		case "DESARQUIVAR":
			return "DESARQUIVAR";
		default:
			return null;
	}
}

function formatShortDateTime(value: string | null) {
	if (!value) return null;
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return null;
	return date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/** Uma frase do que está acontecendo e, se houver, do que vem depois. */
export function getMessageTemplateLifecycleDetail(ciclo: TMessageTemplateLifecycle): { principal: string; apoio: string | null } {
	const sentAt = formatShortDateTime(ciclo.dataEnvio);
	switch (ciclo.estado) {
		case "ARQUIVADO":
			return { principal: "Arquivado.", apoio: "Não aparece para novas campanhas nem no atendimento." };
		case "SEM_NUMERO":
			return { principal: "Nenhum número de WhatsApp conectado.", apoio: "Funciona por e-mail; para o WhatsApp, conecte um número." };
		case "RASCUNHO":
			return { principal: "Ainda não foi enviado à Meta.", apoio: "Sem aprovação, ele não dispara por WhatsApp." };
		case "REJEITADO":
			return ciclo.alteracoesNaoEnviadas
				? { principal: "Você já corrigiu o template.", apoio: "Reenvie para a Meta analisar a nova versão." }
				: { principal: "A Meta recusou este template.", apoio: null };
		case "PAUSADO":
			return ciclo.alteracoesNaoEnviadas
				? { principal: "Você já revisou o texto.", apoio: "Reenvie para a Meta analisar a nova versão." }
				: { principal: "A Meta pausou este template.", apoio: null };
		case "DESABILITADO":
			return { principal: "A Meta desativou este template.", apoio: "Não dá mais para editar; crie uma versão nova com outro texto." };
		case "EM_ANALISE":
			return {
				principal: sentAt ? `Enviado em ${sentAt}.` : "Enviado à Meta.",
				apoio:
					ciclo.acao === "ENVIAR"
						? "Um número conectado ainda não recebeu este template."
						: "A análise pode levar até 24 h; o status muda sozinho quando a Meta responder.",
			};
		case "PARCIAL": {
			const missing = ciclo.telefonesConectados - ciclo.telefonesAprovados;
			return {
				principal: missing === 1 ? "Um número ainda não recebeu este template." : `${missing} números ainda não receberam este template.`,
				apoio: "Campanhas por esses números não vão disparar.",
			};
		}
		case "APROVADO":
			return ciclo.alteracoesNaoEnviadas
				? {
						principal: "O texto salvo aqui é diferente do aprovado na Meta.",
						apoio: "Os disparos seguem com a versão aprovada até você enviar as alterações.",
					}
				: {
						principal: ciclo.telefonesConectados === 1 ? "Pronto para campanhas." : `Pronto para campanhas nos ${ciclo.telefonesConectados} números.`,
						apoio: null,
					};
	}
}

export const MESSAGE_TEMPLATE_PHONE_STATUS_LABELS: Record<TPhoneStatus, string> = {
	NAO_ENVIADO: "NÃO ENVIADO",
	RASCUNHO: "RASCUNHO",
	PENDENTE: "EM ANÁLISE",
	APROVADO: "APROVADO",
	REJEITADO: "REJEITADO",
	PAUSADO: "PAUSADO",
	DESABILITADO: "DESATIVADO",
};

export const MESSAGE_TEMPLATE_PHONE_STATUS_TONES: Record<TPhoneStatus, string> = {
	NAO_ENVIADO: TONE_CLASSES.neutral.badge,
	RASCUNHO: TONE_CLASSES.neutral.badge,
	PENDENTE: TONE_CLASSES.info.badge,
	APROVADO: TONE_CLASSES.success.badge,
	REJEITADO: TONE_CLASSES.danger.badge,
	PAUSADO: TONE_CLASSES.warning.badge,
	DESABILITADO: TONE_CLASSES.danger.badge,
};

export const MESSAGE_TEMPLATE_QUALITY_LABELS = {
	ALTA: "qualidade alta",
	MEDIA: "qualidade média",
	BAIXA: "qualidade baixa",
	PENDENTE: null,
} as const;
