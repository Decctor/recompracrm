"use client";

import { MetaIcon, WhatsappIcon } from "@/components/icons";
import { Section } from "@/components/ui/section";
import type { TTone } from "@/components/ui/tone";
import { WhatsappChannelSteps } from "@/components/WhatsappConnections/WhatsappChannelSteps";
import { formatNameAsInitials, formatToPhone } from "@/lib/formatting";
import { useWhatsappBusinessProfile } from "@/lib/queries/whatsapp-connections";
import { cn } from "@/lib/utils";
import dayjs from "dayjs";
import type { ReactNode } from "react";
import { TONE_PILL, TONE_TEXT, describeLimit, describePayment, describePhoneStatus, describeQuality, formatCount, percent } from "./channel-labels";
import type { TWhatsappNumberView } from "./types";

/*
 * O número escolhido: quem é, se está pronto para campanha e como está indo. Pronto, os cinco passos
 * viram uma barra fina (já não pedem nada); com algo pendente, aparecem inteiros, com a ação de cada um.
 */

const STATUS_DOT: Record<TTone, string> = {
	success: "bg-success",
	warning: "bg-brand",
	danger: "bg-destructive",
	info: "bg-info",
	neutral: "bg-muted-foreground",
	plain: "bg-muted-foreground",
};

/** Foto do perfil comercial quando a Meta tem uma; iniciais do nome enquanto carrega ou sem foto. */
export function NumberAvatar({ phoneId, name, statusTone, size = "md" }: { phoneId: string; name: string; statusTone?: TTone; size?: "md" | "lg" }) {
	const { data } = useWhatsappBusinessProfile({ phoneId });
	const photoUrl = data?.perfil?.fotoUrl ?? null;
	const initials = (formatNameAsInitials(name.trim()) || "W").toUpperCase();
	return (
		<span className="relative shrink-0">
			{photoUrl ? (
				<img
					src={photoUrl}
					alt=""
					className={cn("rounded-[10px] object-cover", size === "lg" ? "size-14 rounded-xl" : "size-9")}
					referrerPolicy="no-referrer"
				/>
			) : (
				<span
					className={cn(
						"flex items-center justify-center rounded-[10px] bg-brand font-black text-brand-foreground",
						size === "lg" ? "size-14 rounded-xl text-lg" : "size-9 text-[13px]",
					)}
				>
					{initials}
				</span>
			)}
			{statusTone ? (
				<span aria-hidden className={cn("absolute -right-1 -bottom-1 size-3 rounded-full border-2 border-card", STATUS_DOT[statusTone])} />
			) : null}
		</span>
	);
}

function relativeFromNow(value: string) {
	const minutes = dayjs().diff(dayjs(value), "minute");
	if (minutes < 1) return "agora há pouco";
	if (minutes < 60) return `há ${minutes} min`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `há ${hours} h`;
	const days = Math.floor(hours / 24);
	return days === 1 ? "ontem" : `há ${days} dias`;
}

type WhatsappNumberSummaryProps = {
	number: TWhatsappNumberView;
	isOnlyNumber: boolean;
	destinoSugerido: string | null;
	connectHref: string;
	headerActions?: ReactNode;
};

export function WhatsappNumberSummary({ number, isOnlyNumber, destinoSugerido, connectHref, headerActions }: WhatsappNumberSummaryProps) {
	const { phone, status } = number;
	const pill = status ? describePhoneStatus(status) : null;
	const verifiedAt = status?.meta?.verificadoEm ?? null;

	return (
		<Section.Root>
			<Section.Header>
				<Section.Icon className="text-[#1a9e4a]">
					<WhatsappIcon />
				</Section.Icon>
				<Section.Title className="text-muted-foreground">{isOnlyNumber ? "Número conectado" : "Número selecionado"}</Section.Title>
				{headerActions ? <Section.Actions>{headerActions}</Section.Actions> : null}
			</Section.Header>
			<Section.Body className="gap-5">
				<div className="flex min-w-0 flex-wrap items-center gap-4">
					<div className="relative">
						<NumberAvatar phoneId={phone.id} name={phone.nome} size="lg" />
						<span className="absolute -right-1.5 -bottom-1.5 flex size-6 items-center justify-center rounded-full border-2 border-card bg-whatsapp text-white">
							<WhatsappIcon className="size-3" />
						</span>
					</div>
					<div className="flex min-w-0 flex-1 flex-col gap-1.5">
						<div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
							<span className="truncate text-lg font-black tracking-tight">{phone.nome}</span>
							<span className="text-sm font-medium text-foreground/80 tabular-nums">{formatToPhone(phone.numero)}</span>
						</div>
						<div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
							{pill ? (
								<span className={cn("inline-flex h-[22px] items-center gap-1.5 rounded-full px-2.5 text-micro font-bold", TONE_PILL[pill.tone])}>
									<span aria-hidden className={cn("size-1.5 rounded-full", STATUS_DOT[pill.tone])} />
									{pill.label}
								</span>
							) : null}
							<span className="inline-flex items-center gap-1.5 text-micro text-muted-foreground">
								<MetaIcon className="h-2 w-3 text-[#0866ff]" />
								API oficial da Meta
							</span>
							{verifiedAt ? <span className="text-micro text-muted-foreground">Verificado {relativeFromNow(verifiedAt)}</span> : null}
						</div>
					</div>
				</div>

				{status ? (
					status.canal.pronto ? (
						<ReadinessBar steps={status.canal.passos.map((step) => step.titulo)} />
					) : (
						<WhatsappChannelSteps embedded phone={status} destinoSugerido={destinoSugerido} connectHref={connectHref} />
					)
				) : null}
			</Section.Body>
		</Section.Root>
	);
}

/** Os cinco passos cumpridos, em uma linha: o número não pede nada, então não ocupa espaço. */
function ReadinessBar({ steps }: { steps: string[] }) {
	return (
		<div className="flex flex-col gap-2 rounded-lg bg-success-surface/60 p-3">
			<div className="flex items-center justify-between gap-3">
				<span className="text-label text-success-surface-foreground">Pronto para campanhas</span>
				<span className="text-micro text-success-surface-foreground tabular-nums">
					{steps.length} de {steps.length} passos
				</span>
			</div>
			<div aria-hidden className="grid gap-1" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
				{steps.map((step) => (
					<span key={step} className="h-1.5 rounded-full bg-success" />
				))}
			</div>
			<div
				className="grid gap-1 text-micro font-normal text-success-surface-foreground/90"
				style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
			>
				{steps.map((step) => (
					<span key={step} className="truncate">
						{step}
					</span>
				))}
			</div>
		</div>
	);
}

/** Qualidade, limite, pagamento e envios do número escolhido. */
export function WhatsappNumberStats({ number, windowDays }: { number: TWhatsappNumberView; windowDays: number }) {
	const { status, overview } = number;
	const quality = describeQuality(status?.meta?.qualidade);
	const limit = describeLimit(status?.meta?.limiteEnvio);
	const payment = status ? describePayment(status) : { label: "—", tone: "neutral" as const, note: "Sem dados da Meta ainda" };
	const sends = overview?.envios;
	const delivered = sends ? percent(sends.entregues, sends.total) : null;
	const read = sends ? percent(sends.lidos, sends.total) : null;

	return (
		<div className="grid grid-cols-2 gap-3 tabular-nums xl:grid-cols-4">
			<StatTile icon={<WhatsappIcon className="size-3 text-[#1a9e4a]" />} label="Qualidade" caption={quality.note}>
				<span className={TONE_TEXT[quality.tone]}>{quality.label}</span>
			</StatTile>
			<StatTile icon={<WhatsappIcon className="size-3 text-[#1a9e4a]" />} label="Limite de envio" caption={limit.note}>
				{limit.valor}
				{limit.unidade ? <span className="ml-1.5 text-xs font-bold tracking-normal text-muted-foreground">{limit.unidade}</span> : null}
			</StatTile>
			<StatTile icon={<MetaIcon className="h-2 w-3 text-[#0866ff]" />} label="Pagamento na Meta" caption={payment.note}>
				<span className={TONE_TEXT[payment.tone]}>{payment.label}</span>
			</StatTile>
			<StatTile
				label={`Envios em ${windowDays} dias`}
				caption={
					sends && sends.total > 0
						? [
								delivered !== null ? `${delivered}% entregues` : null,
								read !== null ? `${read}% lidas` : null,
								sends.falhas > 0 ? `${formatCount(sends.falhas)} falharam` : null,
							]
								.filter(Boolean)
								.join(" · ")
						: "Nenhuma campanha enviada por este número ainda"
				}
			>
				{sends && sends.total > 0 ? formatCount(sends.total) : "—"}
			</StatTile>
		</div>
	);
}

function StatTile({ icon, label, caption, children }: { icon?: ReactNode; label: string; caption: string; children: ReactNode }) {
	return (
		<Section.Root className="gap-2 py-3.5">
			<span className="flex items-center gap-1.5 text-label text-muted-foreground">
				{icon}
				{label}
			</span>
			<span className="text-2xl leading-none font-black tracking-tight">{children}</span>
			<span className="text-micro font-normal text-muted-foreground">{caption}</span>
		</Section.Root>
	);
}
