"use client";

import { MetaIcon, WhatsappIcon } from "@/components/icons";
import { ChoiceTiles, type TChoiceTileOption } from "@/components/Inputs/ChoiceTiles";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Section } from "@/components/ui/section";
import { formatNameAsInitials } from "@/lib/formatting";
import { cn } from "@/lib/utils";
import {
	Building2,
	Check,
	CircleUserRound,
	Clock3,
	CreditCard,
	Headset,
	Megaphone,
	Monitor,
	Plus,
	Smartphone,
	Sparkles,
	UsersRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { META_SIGNUP_TIMELINE } from "./meta-signup-steps";

/*
 * O canal sem número. A conexão acontece fora do RecompraCRM (Facebook no computador, app WhatsApp
 * Business no celular) e costuma travar por falta de algo que a pessoa não sabia que precisava. Aqui
 * ela descobre antes: onde o número está, o que ter em mãos, o que ganha e quais telas vêm.
 */

type TNumberOrigin = "BUSINESS" | "PESSOAL" | "NOVO";

const ORIGIN_OPTIONS: TChoiceTileOption<TNumberOrigin>[] = [
	{ value: "BUSINESS", label: "App WhatsApp Business", description: "Pronto para conectar", icon: WhatsappIcon as unknown as LucideIcon },
	{ value: "PESSOAL", label: "WhatsApp comum", description: "Passe o número para o Business antes", icon: CircleUserRound },
	{ value: "NOVO", label: "Número novo", description: "Ative no app e use alguns dias", icon: Plus },
];

const ORIGIN_GUIDANCE: Record<Exclude<TNumberOrigin, "BUSINESS">, string> = {
	PESSOAL:
		"A conexão oficial só funciona com o app WhatsApp Business. Instale o WhatsApp Business no mesmo celular e transfira o número para ele: o app traz as conversas junto. Depois volte aqui.",
	NOVO: "Ative o número no app WhatsApp Business primeiro e use-o por alguns dias com os clientes. Com o número no app, a conexão leva uns 5 minutos.",
};

type TListItem = { icon: ReactNode; tone: string; title: string; sub: string };

const PREREQUISITES: TListItem[] = [
	{
		icon: <Smartphone className="size-4" />,
		tone: "bg-muted text-foreground/80",
		title: "O celular com o número",
		sub: "Você confirma a conexão dentro do app WhatsApp Business",
	},
	{
		icon: <WhatsappIcon className="size-4" />,
		tone: "bg-[#e6f7ec] text-[#1a9e4a]",
		title: "App atualizado",
		sub: "WhatsApp Business 2.24.17 ou mais novo",
	},
	{
		icon: <MetaIcon className="h-2.5 w-[15px]" />,
		tone: "bg-[#e8f0ff] text-[#0866ff]",
		title: "O Facebook de quem administra a empresa",
		sub: "Com controle total do portfólio empresarial na Meta",
	},
	{
		icon: <CreditCard className="size-4" />,
		tone: "bg-muted text-foreground/80",
		title: "Um cartão para cadastrar na Meta",
		sub: "A Meta cobra cada mensagem de campanha direto de você, sem passar por nós",
	},
];

const BENEFITS: TListItem[] = [
	{
		icon: <Megaphone className="size-4" />,
		tone: "bg-info-surface text-info-surface-foreground",
		title: "Campanhas e automações",
		sub: "Modelos aprovados pela Meta para cashback, aniversário e cliente sumido",
	},
	{
		icon: <WhatsappIcon className="size-4" />,
		tone: "bg-[#e6f7ec] text-[#1a9e4a]",
		title: "Conversas aqui e no celular",
		sub: "A equipe e o agente de IA respondem pelo RecompraCRM; o app segue funcionando",
	},
	{
		icon: <UsersRound className="size-4" />,
		tone: "bg-info-surface text-info-surface-foreground",
		title: "Agenda e histórico importados",
		sub: "Contatos viram clientes; conversas de até 6 meses entram nas Conversas",
	},
	{
		icon: <Building2 className="size-4" />,
		tone: "bg-info-surface text-info-surface-foreground",
		title: "Perfil da empresa à vista",
		sub: "Nome, recado e sites aqui; quem usa o app segue editando por lá",
	},
];

type WhatsappEmptyStateProps = {
	connectHref: string;
	canConnect: boolean;
	storeName: string;
	onOpenWalkthrough: (stepIndex?: number) => void;
	onRequestHelp: () => void;
	helpState: "idle" | "pending" | "sent";
};

export function WhatsappEmptyState({ connectHref, canConnect, storeName, onOpenWalkthrough, onRequestHelp, helpState }: WhatsappEmptyStateProps) {
	const [origin, setOrigin] = useState<TNumberOrigin>("BUSINESS");

	return (
		<>
			<Section.Root className="gap-0 p-0 shadow-[0_12px_32px_-12px_rgba(36,84,156,0.18),0_4px_8px_rgba(0,0,0,0.04)] md:flex-row">
				<div className="flex min-w-0 flex-1 flex-col gap-5 p-4 sm:p-6">
					<div className="flex flex-col gap-2.5">
						<span className="inline-flex h-6 items-center gap-1.5 self-start rounded-full bg-info-surface px-2.5 text-micro font-bold text-info-surface-foreground">
							<MetaIcon className="h-2.5 w-[15px] text-[#0866ff]" />
							API oficial da Meta · cerca de 5 minutos
						</span>
						<h2 className="max-w-xl text-2xl leading-tight font-black tracking-tight text-balance sm:text-[28px]">
							Conecte o WhatsApp da loja sem largar o app do celular
						</h2>
						<p className="max-w-xl text-sm leading-relaxed text-foreground/80">
							O número passa a funcionar aqui e no app WhatsApp Business ao mesmo tempo. A agenda e até 6 meses de conversas vêm junto.
						</p>
					</div>

					<div className="flex flex-col gap-2">
						<span className="text-sm font-medium tracking-tight text-foreground/80">Onde o número da loja está hoje?</span>
						<ChoiceTiles
							aria-label="Onde o número da loja está hoje"
							value={origin}
							options={ORIGIN_OPTIONS}
							onChange={setOrigin}
							className="sm:grid-cols-3"
						/>
						{origin !== "BUSINESS" ? (
							<Callout.Root tone="info">
								<Callout.Description>{ORIGIN_GUIDANCE[origin]}</Callout.Description>
							</Callout.Root>
						) : null}
					</div>

					<div className="flex flex-wrap items-center gap-2">
						{canConnect ? (
							<Button asChild size="lg" className="gap-2 shadow-sm">
								<a href={connectHref}>
									<MetaIcon className="h-[11px] w-[17px]" />
									Conectar com a Meta
								</a>
							</Button>
						) : null}
						<Button variant="outline" size="lg" onClick={() => onOpenWalkthrough(0)}>
							Ver o passo a passo
						</Button>
						<HelpButton state={helpState} onRequest={onRequestHelp} />
					</div>
					{canConnect ? null : (
						<p className="text-xs text-muted-foreground">Quem conecta o número é alguém com permissão para editar os dados da empresa.</p>
					)}
				</div>

				<ChatPreview storeName={storeName} />
			</Section.Root>

			<div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
				<ListSection icon={<Check />} title="Tenha à mão" items={PREREQUISITES} />
				<ListSection icon={<Sparkles />} title="Depois de conectar" items={BENEFITS} />
			</div>

			<MetaWindowTimeline onOpenStep={onOpenWalkthrough} onRequestHelp={onRequestHelp} />
		</>
	);
}

export function HelpButton({ state, onRequest, size = "lg" }: { state: "idle" | "pending" | "sent"; onRequest: () => void; size?: "lg" | "sm" }) {
	if (state === "sent") {
		return (
			<span className="inline-flex items-center gap-1.5 px-2 text-sm font-semibold text-success">
				<Check className="size-4" />
				Pedido recebido: vamos te chamar em até 1 dia útil.
			</span>
		);
	}
	return (
		<Button variant="ghost" size={size} className="gap-1.5 text-foreground/80" disabled={state === "pending"} onClick={onRequest}>
			<Headset className="size-4" />
			{state === "pending" ? "Enviando…" : "Quero ajuda de alguém"}
		</Button>
	);
}

/** Como a primeira campanha chega no celular do cliente, com o nome da própria loja. */
function ChatPreview({ storeName }: { storeName: string }) {
	const initials = formatNameAsInitials(storeName) || "RC";
	return (
		<div
			aria-hidden
			className="relative hidden min-h-[380px] items-center justify-center border-l border-border bg-[#f4f7fb] bg-[radial-gradient(rgba(36,84,156,0.10)_1px,transparent_1px)] bg-size-[16px_16px] p-6 md:flex md:w-[340px] md:shrink-0"
		>
			<div className="h-[360px] w-[220px] rounded-[32px] bg-[#0f1b2e] p-2 shadow-[0_24px_48px_-20px_rgba(15,27,46,0.45)]">
				<div className="flex size-full flex-col overflow-hidden rounded-[25px] bg-[#efeae2] font-[system-ui]">
					<div className="flex items-center gap-2 bg-[#075e54] px-3 pt-6 pb-2.5 text-white">
						<span className="flex size-7 items-center justify-center rounded-full bg-brand text-[11px] font-extrabold text-brand-foreground">
							{initials}
						</span>
						<span className="flex min-w-0 flex-col">
							<b className="truncate text-xs">{storeName}</b>
							<span className="text-[10px] opacity-80">Conta comercial</span>
						</span>
					</div>
					<div className="flex flex-1 flex-col gap-1.5 px-2 py-3 text-[11px] leading-snug text-[#111b21]">
						<div className="max-w-[170px] self-start rounded-[9px] bg-white px-2.5 py-2">
							Oi, Ana! Você tem <b>R$ 18,40</b> de cashback aqui na loja. Vale até sexta.
						</div>
						<div className="w-[170px] self-start rounded-[9px] bg-white px-2.5 py-2 text-center font-semibold text-[#0a7cff]">Ver meu saldo</div>
						<div className="max-w-[150px] self-end rounded-[9px] bg-[#d9fdd3] px-2.5 py-2">Passo aí amanhã!</div>
					</div>
				</div>
			</div>
			<div className="absolute bottom-5 left-5 flex items-center gap-2.5 rounded-xl border border-border bg-card py-2 pr-3 pl-2 shadow-[0_12px_24px_rgba(0,0,0,0.08),0_4px_8px_rgba(0,0,0,0.04)]">
				<span className="flex size-8 items-center justify-center rounded-[10px] bg-success-surface text-success-surface-foreground">
					<UsersRound className="size-4" />
				</span>
				<span className="flex flex-col">
					<b className="text-[13px]">A agenda vem junto</b>
					<span className="text-micro font-normal text-muted-foreground">e as conversas de 6 meses</span>
				</span>
			</div>
		</div>
	);
}

function ListSection({ icon, title, items }: { icon: ReactNode; title: string; items: TListItem[] }) {
	return (
		<Section.Root>
			<Section.Header>
				<Section.Icon className="text-muted-foreground">{icon}</Section.Icon>
				<Section.Title className="text-muted-foreground">{title}</Section.Title>
			</Section.Header>
			<Section.Bleed>
				{items.map((item) => (
					<div key={item.title} className="flex min-w-0 items-center gap-3 border-t border-border px-3 py-2.5 first:border-t-0">
						<span className={cn("flex size-8 shrink-0 items-center justify-center rounded-[10px]", item.tone)}>{item.icon}</span>
						<span className="flex min-w-0 flex-col">
							<b className="text-sm leading-tight">{item.title}</b>
							<span className="text-micro font-normal text-muted-foreground">{item.sub}</span>
						</span>
					</div>
				))}
			</Section.Bleed>
		</Section.Root>
	);
}

/**
 * As oito telas em duas faixas: o que acontece no computador em cima, no celular embaixo. A pessoa
 * entende antes de começar que vai precisar trocar de aparelho no meio — o ponto em que mais trava.
 * Abaixo de `xl` as faixas viram uma lista, cada tela com o aparelho ao lado.
 */
function MetaWindowTimeline({ onOpenStep, onRequestHelp }: { onOpenStep: (index: number) => void; onRequestHelp: () => void }) {
	const desktopCount = META_SIGNUP_TIMELINE.filter((step) => step.surface === "COMPUTADOR").length;
	const phoneCount = META_SIGNUP_TIMELINE.length - desktopCount;
	return (
		<Section.Root className="gap-5">
			<Section.Header>
				<Section.Icon>
					<MetaIcon className="h-[11px]! w-[17px]! text-[#0866ff]" />
				</Section.Icon>
				<Section.Title className="text-muted-foreground">O que acontece na janela da Meta</Section.Title>
				<span className="inline-flex h-[22px] items-center gap-1.5 rounded-full bg-muted px-2.5 text-micro text-foreground/80">
					<Clock3 className="size-3" />
					cerca de 5 min
				</span>
				<Section.Actions>
					<Button variant="outline" size="sm" onClick={() => onOpenStep(0)}>
						Ver cada tela
					</Button>
				</Section.Actions>
			</Section.Header>

			{/* Duas faixas, a partir de xl. */}
			<ol
				aria-label="Telas da conexão, em ordem"
				className="hidden grid-cols-[112px_repeat(8,minmax(0,1fr))] grid-rows-[auto_36px_auto] gap-x-2 xl:grid"
			>
				<li aria-hidden className="col-start-1 row-start-1 flex flex-col gap-1.5 self-end pb-2.5">
					<span className="flex size-7 items-center justify-center rounded-lg bg-info-surface text-info-surface-foreground">
						<Monitor className="size-4" />
					</span>
					<span className="text-xs font-bold text-info-surface-foreground">No computador</span>
					<span className="flex flex-wrap items-center gap-1 text-micro font-normal text-muted-foreground">
						{desktopCount} telas na janela da <MetaIcon className="h-2 w-3 text-[#0866ff]" />
					</span>
				</li>
				<li aria-hidden className="col-start-1 row-start-3 flex flex-col gap-1.5 self-start pt-2.5">
					<span className="flex size-7 items-center justify-center rounded-lg bg-warning-surface text-warning-surface-foreground">
						<Smartphone className="size-4" />
					</span>
					<span className="text-xs font-bold text-warning-surface-foreground">No celular</span>
					<span className="flex flex-wrap items-center gap-1 text-micro font-normal text-muted-foreground">
						{phoneCount} telas no app <WhatsappIcon className="size-[11px] text-[#1a9e4a]" /> Business
					</span>
				</li>

				{/* O trilho: azul enquanto está no computador, tracejado âmbar no celular. */}
				<li aria-hidden className="relative col-span-8 col-start-2 row-start-2">
					<span className="absolute top-[17px] left-[calc((100%-56px)/16)] h-0.5 w-[calc((100%-56px)/8*4+32px)] rounded-full bg-primary" />
					<span className="absolute top-[17px] left-[calc((100%-56px)/16+(100%-56px)/8*4+32px)] h-0.5 w-[calc((100%-56px)/8*2+16px)] bg-[repeating-linear-gradient(90deg,#e6a700_0_6px,transparent_6px_10px)]" />
					<span className="absolute top-[17px] left-[calc((100%-56px)/16+(100%-56px)/8*6+48px)] h-0.5 w-[calc((100%-56px)/8+8px)] rounded-full bg-primary" />
				</li>

				{META_SIGNUP_TIMELINE.map((step, position) => {
					const column = position + 2;
					const phone = step.surface === "CELULAR";
					return (
						<li key={step.tela} className="contents">
							<span aria-hidden className="row-start-2 grid place-items-center" style={{ gridColumnStart: column }}>
								<span
									className={cn(
										"relative z-10 grid size-6 place-items-center rounded-full text-micro font-extrabold tabular-nums shadow-[0_0_0_4px_var(--card)]",
										phone ? "bg-brand text-brand-foreground" : "bg-primary text-primary-foreground",
									)}
								>
									{position + 1}
								</span>
							</span>
							<span className={cn("flex flex-col items-center", phone ? "row-start-3" : "row-start-1")} style={{ gridColumnStart: column }}>
								{phone ? <span aria-hidden className="h-3 w-0.5 bg-[#f0d68f]" /> : null}
								<TimelineCard step={step} onOpen={() => onOpenStep(step.index)} />
								{phone ? null : <span aria-hidden className="h-3 w-0.5 bg-[#c7d5ea]" />}
							</span>
						</li>
					);
				})}

				<li
					aria-hidden
					className="col-span-2 col-start-7 row-start-1 mb-3 flex items-center gap-2 self-end rounded-[10px] border border-dashed border-border p-2.5 text-micro font-normal text-muted-foreground"
				>
					<span className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-[#c7d5ea] border-r-primary [animation-duration:2.4s] motion-reduce:animate-none" />
					A janela da Meta espera aberta. O código vale 10 minutos.
				</li>
				<li
					aria-hidden
					className="col-span-5 col-start-2 row-start-3 mt-3 flex items-center gap-2 self-start rounded-[10px] border border-dashed border-[#e9dcb8] p-2.5 text-micro font-normal text-warning-surface-foreground"
				>
					<Smartphone className="size-3.5 shrink-0" />
					Deixe o celular por perto, com o app WhatsApp Business aberto. Ele entra no passo 6.
				</li>
			</ol>

			{/* Lista, abaixo de xl. */}
			<ol aria-label="Telas da conexão, em ordem" className="flex flex-col gap-2 xl:hidden">
				{META_SIGNUP_TIMELINE.map((step, position) => {
					const phone = step.surface === "CELULAR";
					return (
						<li key={step.tela} className="flex items-stretch gap-3">
							<span
								aria-hidden
								className={cn(
									"mt-2.5 grid size-6 shrink-0 place-items-center rounded-full text-micro font-extrabold",
									phone ? "bg-brand text-brand-foreground" : "bg-primary text-primary-foreground",
								)}
							>
								{position + 1}
							</span>
							<button
								type="button"
								onClick={() => onOpenStep(step.index)}
								className={cn(
									"flex min-w-0 flex-1 items-center justify-between gap-3 rounded-[10px] border p-2.5 text-left transition-colors",
									phone ? "border-[#f0d68f] bg-[#fffbf0] hover:bg-[#fff6dc]" : "border-border bg-card hover:bg-muted/50",
									step.destaque && "border-primary ring-3 ring-primary/10",
								)}
							>
								<span className="flex min-w-0 flex-col gap-0.5">
									<span className="text-[13px] leading-tight font-bold">{step.curto}</span>
									<span className={cn("text-micro font-normal", step.destaque ? "font-semibold text-info-surface-foreground" : "text-muted-foreground")}>
										{step.resumo}
									</span>
								</span>
								<span className={cn("flex shrink-0 items-center gap-1 text-micro", phone ? "text-warning-surface-foreground" : "text-muted-foreground")}>
									{phone ? <Smartphone className="size-3.5" /> : <Monitor className="size-3.5" />}
									<span className="hidden sm:inline">{phone ? "Celular" : "Computador"}</span>
								</span>
							</button>
						</li>
					);
				})}
			</ol>

			<div className="-mx-3 -mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-sidebar px-3 py-3">
				<span className="hidden items-center gap-1.5 text-xs text-foreground/80 xl:inline-flex">
					<span className="h-0.5 w-2.5 rounded-full bg-primary" />
					Computador
				</span>
				<span className="hidden items-center gap-1.5 text-xs text-foreground/80 xl:inline-flex">
					<span className="h-0.5 w-2.5 bg-[repeating-linear-gradient(90deg,#e6a700_0_4px,transparent_4px_6px)]" />
					Celular
				</span>
				<span className="text-xs text-muted-foreground">Clique numa tela para ver como ela aparece.</span>
				<button type="button" onClick={onRequestHelp} className="ml-auto text-xs font-semibold text-primary hover:underline">
					Travou em alguma? Peça ajuda
				</button>
			</div>
		</Section.Root>
	);
}

function TimelineCard({ step, onOpen }: { step: (typeof META_SIGNUP_TIMELINE)[number]; onOpen: () => void }) {
	const phone = step.surface === "CELULAR";
	return (
		<button
			type="button"
			onClick={onOpen}
			className={cn(
				"flex w-full flex-col gap-1 rounded-[10px] border p-2.5 text-left transition-colors",
				phone ? "border-[#f0d68f] bg-[#fffbf0] hover:bg-[#fff6dc]" : "border-border bg-card shadow-2xs hover:bg-muted/50",
				step.destaque && "border-primary shadow-[0_0_0_3px_rgba(36,84,156,0.10)]",
			)}
		>
			<span className="text-[13px] leading-tight font-bold">{step.curto}</span>
			<span
				className={cn(
					"text-micro leading-snug",
					step.destaque
						? "font-semibold text-info-surface-foreground"
						: phone
							? "font-normal text-warning-surface-foreground"
							: "font-normal text-muted-foreground",
				)}
			>
				{step.resumo}
			</span>
		</button>
	);
}
