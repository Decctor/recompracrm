"use client";

import { WhatsappIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { formatToPhone } from "@/lib/formatting";
import { cn } from "@/lib/utils";
import { Archive } from "lucide-react";
import {
	TONE_PILL,
	TONE_TEXT,
	describeLimit,
	describePayment,
	describePhoneStatus,
	describeQuality,
	formatCount,
	formatShortDate,
} from "./channel-labels";
import { NumberAvatar } from "./whatsapp-number-summary";
import type { TWhatsappNumberView, TWhatsappPhoneRow } from "./types";

/*
 * Os números lado a lado, quando há mais de um. Cada linha é um botão que escolhe o número que o
 * resto da página detalha; as colunas são as mesmas dos indicadores lá embaixo, em miniatura, para a
 * loja ver de relance qual número precisa de atenção.
 */

type WhatsappNumbersTableProps = {
	numbers: TWhatsappNumberView[];
	selectedId: string | null;
	onSelect: (phoneId: string) => void;
	deactivated: TWhatsappPhoneRow[];
	canManage: boolean;
	onReactivate: (phoneId: string) => void;
	reactivatingId: string | null;
};

const GRID = "grid grid-cols-[minmax(0,1fr)_auto] gap-3 md:grid-cols-[minmax(0,2.4fr)_repeat(4,minmax(0,1fr))_136px]";

export function WhatsappNumbersTable({
	numbers,
	selectedId,
	onSelect,
	deactivated,
	canManage,
	onReactivate,
	reactivatingId,
}: WhatsappNumbersTableProps) {
	return (
		<Section.Root className="tabular-nums">
			<Section.Header>
				<Section.Icon className="text-[#1a9e4a]">
					<WhatsappIcon />
				</Section.Icon>
				<Section.Title className="text-muted-foreground">Números</Section.Title>
				<Section.Count>{numbers.length}</Section.Count>
			</Section.Header>
			<Section.Bleed>
				<div className={cn(GRID, "hidden bg-sidebar px-3 py-2 text-micro text-muted-foreground md:grid")}>
					<span>Número</span>
					<span>Qualidade</span>
					<span>Limite / 24h</span>
					<span>Pagamento</span>
					<span>Envios 30 dias</span>
					<span />
				</div>
				{numbers.map((number) => {
					const selected = number.phone.id === selectedId;
					const status = number.status ? describePhoneStatus(number.status) : null;
					const quality = describeQuality(number.status?.meta?.qualidade);
					const limit = describeLimit(number.status?.meta?.limiteEnvio);
					const payment = number.status ? describePayment(number.status) : null;
					const sends = number.overview?.envios.total ?? 0;
					return (
						<button
							key={number.phone.id}
							type="button"
							aria-pressed={selected}
							onClick={() => onSelect(number.phone.id)}
							className={cn(
								GRID,
								"items-center border-t border-border px-3 py-2.5 text-left transition-colors md:border-t",
								selected ? "bg-primary/6" : "bg-card hover:bg-muted/40",
							)}
						>
							<span className="flex min-w-0 items-center gap-3">
								<NumberAvatar phoneId={number.phone.id} name={number.phone.nome} statusTone={status?.tone ?? "neutral"} />
								<span className="flex min-w-0 flex-col gap-0.5">
									<b className="truncate text-sm leading-tight">{number.phone.nome}</b>
									<span className="text-micro text-muted-foreground">{formatToPhone(number.phone.numero)}</span>
								</span>
							</span>
							<span className={cn("hidden text-sm font-bold md:block", TONE_TEXT[quality.tone])}>{quality.label}</span>
							<span className="hidden text-sm font-bold md:block">{limit.valor}</span>
							<span className={cn("hidden text-sm font-bold md:block", payment ? TONE_TEXT[payment.tone] : "text-muted-foreground")}>
								{payment?.label ?? "—"}
							</span>
							<span className="hidden text-sm font-bold md:block">{sends > 0 ? formatCount(sends) : "—"}</span>
							{status ? (
								<span
									className={cn(
										"inline-flex h-[22px] items-center justify-self-end rounded-full px-2.5 text-micro font-bold whitespace-nowrap",
										TONE_PILL[status.tone],
									)}
								>
									{status.label}
								</span>
							) : (
								<span />
							)}
						</button>
					);
				})}
				{deactivated.length > 0 ? (
					<DeactivatedRow phones={deactivated} canManage={canManage} onReactivate={onReactivate} reactivatingId={reactivatingId} />
				) : null}
			</Section.Bleed>
		</Section.Root>
	);
}

/** Números que a loja não usa mais: a linha fica para as conversas manterem o número. */
export function DeactivatedRow({
	phones,
	canManage,
	onReactivate,
	reactivatingId,
}: {
	phones: TWhatsappPhoneRow[];
	canManage: boolean;
	onReactivate: (phoneId: string) => void;
	reactivatingId: string | null;
}) {
	return (
		<div className="flex flex-col border-t border-border bg-sidebar first:border-t-0">
			{phones.map((phone) => (
				<div key={phone.id} className="flex min-w-0 items-center gap-3 px-3 py-2.5">
					<span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-muted text-muted-foreground">
						<Archive className="size-4" />
					</span>
					<span className="flex min-w-0 flex-1 flex-col gap-0.5">
						<span className="truncate text-sm font-medium text-foreground/80">
							{phone.nome} · {formatToPhone(phone.numero)}
						</span>
						<span className="text-micro text-muted-foreground">
							Desativado{phone.dataDesativacao ? ` em ${formatShortDate(phone.dataDesativacao)}` : ""} · as conversas continuam em Conversas
						</span>
					</span>
					{canManage ? (
						<Button variant="outline" size="xs" disabled={reactivatingId === phone.id} onClick={() => onReactivate(phone.id)}>
							{reactivatingId === phone.id ? "Reativando…" : "Reativar"}
						</Button>
					) : null}
				</div>
			))}
		</div>
	);
}
