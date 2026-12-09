"use client";

import { MetaIcon } from "@/components/icons";
import TextInput from "@/components/Inputs/TextInput";
import { Callout } from "@/components/ui/callout";
import { Timeline } from "@/components/ui/timeline";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { getErrorMessage } from "@/lib/errors";
import { registerWhatsappDisplayName, requestWhatsappDisplayName } from "@/lib/mutations/whatsapp-connections";
import { cn } from "@/lib/utils";
import { type TWhatsappDisplayNameView, validateWhatsappDisplayName, WHATSAPP_DISPLAY_NAME_STAGE_LABELS } from "@/lib/whatsapp/display-name";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { BadgeCheck, Check, Clock3, KeyRound, Send, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/*
 * Troca do nome de exibição de um número só na API (em coexistência, o nome muda pelo app).
 * A Meta não dá protocolo: o acompanhamento é o próprio pedido, em três marcos — enviado, revisão
 * da Meta e entrada em vigor, que pede o registro do número de novo com o PIN em até 14 dias.
 */

type ControlWhatsappDisplayNameProps = {
	phoneId: string;
	nome: TWhatsappDisplayNameView;
	/** Chave da consulta do perfil, invalidada depois de cada ação. */
	queryKey: readonly unknown[];
	closeModal: () => void;
};

const PILL: Record<"info" | "success" | "danger" | "warning", string> = {
	success: "bg-success-surface text-success-surface-foreground",
	warning: "bg-warning-surface text-warning-surface-foreground",
	danger: "bg-destructive-surface text-destructive-surface-foreground",
	info: "bg-info-surface text-info-surface-foreground",
};

const GUIDELINES = [
	"O nome da loja como aparece na fachada, no site ou nas redes.",
	"Sem tudo em maiúsculas (siglas podem), sem emoji e sem endereço de site.",
	"Nada de palavras soltas como “Promoções” ou “Atendimento”.",
];

function formatDate(value: string | null) {
	return value ? dayjs(value).format("DD/MM/YYYY [às] HH:mm") : null;
}

export function ControlWhatsappDisplayName({ phoneId, nome, queryKey, closeModal }: ControlWhatsappDisplayNameProps) {
	const queryClient = useQueryClient();
	const [newName, setNewName] = useState("");
	const [pin, setPin] = useState("");
	const pedido = nome.pedido;
	const awaitingRegistration = pedido?.etapa === "APROVADO";

	function onSuccess(message: string) {
		toast.success(message);
		queryClient.invalidateQueries({ queryKey: [...queryKey] });
		queryClient.invalidateQueries({ queryKey: ["whatsapp-connection"] });
		queryClient.invalidateQueries({ queryKey: ["whatsapp-channel-status"] });
		closeModal();
	}

	const request = useMutation({
		mutationKey: ["request-whatsapp-display-name", phoneId],
		mutationFn: requestWhatsappDisplayName,
		onSuccess: (data) => onSuccess(data.message),
		onError: (err) => toast.error(getErrorMessage(err)),
	});
	const register = useMutation({
		mutationKey: ["register-whatsapp-display-name", phoneId],
		mutationFn: registerWhatsappDisplayName,
		onSuccess: (data) => onSuccess(data.message),
		onError: (err) => toast.error(getErrorMessage(err)),
	});

	function handleRequest() {
		const invalid = validateWhatsappDisplayName({ nome: newName, atual: nome.atual });
		if (invalid) return toast.error(invalid);
		request.mutate({ phoneId, displayName: newName.trim() });
	}

	function handleRegister() {
		if (!/^\d{6}$/.test(pin)) return toast.error("O PIN tem 6 números.");
		register.mutate({ phoneId, pin });
	}

	const header = (
		<ResponsiveMenuSection title="NOME EM VIGOR" icon={<BadgeCheck className="size-3.5" />}>
			<div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/30 p-3">
				<b className="text-sm">{nome.atual}</b>
				<span className="flex items-center gap-1.5 text-micro text-muted-foreground">
					<MetaIcon className="h-2 w-3 shrink-0 text-[#0866ff]" />O nome em vigor continua valendo até a troca ser concluída.
				</span>
			</div>
		</ResponsiveMenuSection>
	);

	const tracker = pedido ? (
		<ResponsiveMenuSection title="ACOMPANHAMENTO" icon={<Clock3 className="size-3.5" />}>
			<div className="flex flex-col gap-3 rounded-lg border border-border p-3">
				<span className="flex flex-wrap items-center gap-2">
					<b className="text-sm">{pedido.nome}</b>
					<span
						className={cn(
							"inline-flex h-5 items-center rounded-full px-2 text-micro font-bold",
							PILL[WHATSAPP_DISPLAY_NAME_STAGE_LABELS[pedido.etapa].tone],
						)}
					>
						{WHATSAPP_DISPLAY_NAME_STAGE_LABELS[pedido.etapa].label}
					</span>
				</span>
				<DisplayNameTimeline pedido={pedido} />
			</div>
		</ResponsiveMenuSection>
	) : null;

	if (pedido?.etapa === "EM_ANALISE") {
		return (
			<ResponsiveMenu
				mode="read-only"
				menuTitle="NOME DE EXIBIÇÃO"
				menuDescription="A Meta está revisando o nome pedido. Avisamos aqui quando ela decidir."
				stateIsLoading={false}
				stateError={null}
				closeMenu={closeModal}
				dialogVariant="sm"
				drawerVariant="fit"
			>
				{header}
				{tracker}
			</ResponsiveMenu>
		);
	}

	if (awaitingRegistration) {
		return (
			<ResponsiveMenu
				menuTitle="CONCLUIR A TROCA DE NOME"
				menuDescription="A Meta aprovou o nome. Ele só entra em vigor quando o número é registrado de novo."
				menuActionButtonText="CONCLUIR TROCA"
				menuCancelButtonText="DEPOIS"
				actionFunction={handleRegister}
				actionIsLoading={register.isPending}
				menuActionButtonDisabled={pin.length !== 6}
				stateIsLoading={false}
				stateError={null}
				closeMenu={closeModal}
				dialogVariant="sm"
				drawerVariant="fit"
			>
				{header}
				{tracker}
				<ResponsiveMenuSection title="PIN DO NÚMERO" icon={<KeyRound className="size-3.5" />}>
					<TextInput
						label="PIN da confirmação em duas etapas"
						placeholder="6 números"
						inputType="password"
						inputMode="numeric"
						autoComplete="one-time-code"
						maxLength={6}
						value={pin}
						handleChange={(value) => setPin(value.replace(/\D/g, "").slice(0, 6))}
					/>
					<span className="text-micro font-normal text-muted-foreground">
						É o PIN de 6 números do número na Meta (WhatsApp Manager → número → Confirmação em duas etapas). Se o número ainda não tem PIN, o que você
						digitar passa a ser o PIN dele. Ele vai direto para a Meta; não guardamos.
					</span>
				</ResponsiveMenuSection>
			</ResponsiveMenu>
		);
	}

	return (
		<ResponsiveMenu
			menuTitle="PEDIR OUTRO NOME"
			menuDescription="O nome que aparece no WhatsApp dos clientes. A Meta revisa antes de valer."
			menuActionButtonText="ENVIAR PARA REVISÃO"
			menuCancelButtonText="CANCELAR"
			actionFunction={handleRequest}
			actionIsLoading={request.isPending}
			menuActionButtonDisabled={newName.trim().length === 0}
			stateIsLoading={false}
			stateError={null}
			closeMenu={closeModal}
			dialogVariant="sm"
			drawerVariant="fit"
		>
			{header}
			{tracker}
			{pedido?.etapa === "RECUSADO" ? (
				<Callout.Root tone="danger">
					<Callout.Title>A Meta recusou “{pedido.nome}”</Callout.Title>
					<Callout.Description>
						{pedido.motivoRecusa ? `Motivo informado pela Meta: ${pedido.motivoRecusa}. ` : ""}Ajuste o nome seguindo as dicas abaixo e envie de novo.
					</Callout.Description>
				</Callout.Root>
			) : pedido?.etapa === "EXPIRADO" ? (
				<Callout.Root tone="warning">
					<Callout.Description>O prazo de 14 dias para concluir “{pedido.nome}” venceu. Envie o pedido de novo para outra revisão.</Callout.Description>
				</Callout.Root>
			) : null}
			<ResponsiveMenuSection title="NOVO NOME" icon={<Send className="size-3.5" />}>
				<TextInput label="Novo nome de exibição" placeholder={nome.atual} value={newName} handleChange={setNewName} />
				<ul className="flex flex-col gap-1">
					{GUIDELINES.map((line) => (
						<li key={line} className="flex items-start gap-1.5 text-micro font-normal text-muted-foreground">
							<Check className="mt-px size-3 shrink-0 text-success" />
							{line}
						</li>
					))}
				</ul>
				<span className="text-micro font-normal text-muted-foreground">
					A revisão leva de 1 a 3 dias. Depois de aprovado, falta um passo aqui (o PIN do número), em até 14 dias. A Meta aceita até 10 trocas a cada 30
					dias.
				</span>
			</ResponsiveMenuSection>
		</ResponsiveMenu>
	);
}

/** Os três marcos do pedido. Sem data quando o pedido foi feito fora do RecompraCRM. */
function DisplayNameTimeline({ pedido }: { pedido: NonNullable<TWhatsappDisplayNameView["pedido"]> }) {
	const reviewDone = pedido.etapa !== "EM_ANALISE";
	const declined = pedido.etapa === "RECUSADO";
	const concluded = pedido.etapa === "CONCLUIDO";
	return (
		<Timeline.Root>
			<Timeline.Item>
				<Timeline.Icon tone="success" className="text-white">
					<Send />
				</Timeline.Icon>
				<Timeline.Content>
					<Timeline.Header>
						<Timeline.Title>Pedido enviado à Meta</Timeline.Title>
						{pedido.solicitadoEm ? <Timeline.Time>{formatDate(pedido.solicitadoEm)}</Timeline.Time> : null}
					</Timeline.Header>
					{pedido.solicitadoEm ? null : <Timeline.Meta>Feito fora do RecompraCRM (WhatsApp Manager)</Timeline.Meta>}
				</Timeline.Content>
			</Timeline.Item>
			<Timeline.Item>
				<Timeline.Icon tone={declined ? "danger" : reviewDone ? "success" : "info"} className="text-white">
					{declined ? <X /> : reviewDone ? <Check /> : <Clock3 />}
				</Timeline.Icon>
				<Timeline.Content>
					<Timeline.Header>
						<Timeline.Title>{declined ? "Recusado pela Meta" : reviewDone ? "Aprovado pela Meta" : "Em revisão na Meta"}</Timeline.Title>
						{pedido.decididoEm ? <Timeline.Time>{formatDate(pedido.decididoEm)}</Timeline.Time> : null}
					</Timeline.Header>
					{reviewDone ? null : <Timeline.Description>Costuma levar de 1 a 3 dias.</Timeline.Description>}
					{declined && pedido.motivoRecusa ? <Timeline.Description>Motivo: {pedido.motivoRecusa}</Timeline.Description> : null}
				</Timeline.Content>
			</Timeline.Item>
			{declined ? null : (
				<Timeline.Item>
					<Timeline.Icon tone={concluded ? "success" : pedido.etapa === "EXPIRADO" ? "warning" : "neutral"} className="text-white">
						{concluded ? <Check /> : <KeyRound />}
					</Timeline.Icon>
					<Timeline.Content>
						<Timeline.Header>
							<Timeline.Title>
								{concluded ? "Nome em vigor" : pedido.etapa === "EXPIRADO" ? "Prazo para concluir venceu" : "Concluir com o PIN do número"}
							</Timeline.Title>
							{pedido.concluidoEm ? <Timeline.Time>{formatDate(pedido.concluidoEm)}</Timeline.Time> : null}
						</Timeline.Header>
						{pedido.prazoRegistro ? <Timeline.Description>Até {formatDate(pedido.prazoRegistro)}</Timeline.Description> : null}
					</Timeline.Content>
				</Timeline.Item>
			)}
		</Timeline.Root>
	);
}
