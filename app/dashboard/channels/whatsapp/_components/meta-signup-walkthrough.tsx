"use client";

import { MetaIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { Check, Lock, Monitor, Smartphone } from "lucide-react";
import type { ReactNode } from "react";
import { META_SIGNUP_STEPS, type TMetaSignupScreen, type TMetaSignupStep } from "./meta-signup-steps";

/*
 * A janela da Meta, tela por tela. Réplicas das telas do cadastro incorporado com os dados da própria
 * loja (nome da empresa, primeiro nome de quem está conectando), para a pessoa reconhecer cada uma
 * quando ela aparecer de verdade. As cores e a tipografia das réplicas são as da Meta e do WhatsApp
 * de propósito: é a cara que a tela vai ter.
 */

type MetaSignupWalkthroughProps = {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	stepIndex: number;
	onStepChange: (index: number) => void;
	storeName: string;
	userFirstName: string;
	onRequestHelp?: () => void;
};

const SURFACE_LABEL = { COMPUTADOR: "No computador", CELULAR: "No celular" } as const;

export function MetaSignupWalkthrough({
	open,
	onOpenChange,
	stepIndex,
	onStepChange,
	storeName,
	userFirstName,
	onRequestHelp,
}: MetaSignupWalkthroughProps) {
	const current = META_SIGNUP_STEPS[stepIndex] ?? META_SIGNUP_STEPS[0];
	const total = META_SIGNUP_STEPS.length;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="flex max-h-[92dvh] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl">
				<div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[240px_minmax(0,1fr)_300px] lg:overflow-hidden">
					<aside className="hidden flex-col gap-4 border-r border-border p-5 lg:flex lg:overflow-y-auto">
						<div className="flex flex-col gap-1 px-1">
							<span className="text-xs font-bold tracking-tight text-muted-foreground uppercase">Passo a passo</span>
							<p aria-hidden className="text-lg leading-tight font-black tracking-tight">
								A janela da Meta, tela por tela
							</p>
						</div>
						<ol className="flex flex-col gap-0.5">
							{META_SIGNUP_STEPS.map((step, index) => {
								const active = index === stepIndex;
								const done = index < stepIndex;
								return (
									<li key={step.tela}>
										<button
											type="button"
											onClick={() => onStepChange(index)}
											aria-current={active ? "step" : undefined}
											className={cn(
												"flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-muted/60",
												active && "bg-muted hover:bg-muted",
											)}
										>
											<span
												aria-hidden
												className={cn(
													"flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold tabular-nums",
													active ? "bg-primary text-primary-foreground" : done ? "bg-success text-white" : "bg-muted text-foreground/70",
												)}
											>
												{done ? <Check className="size-3.5" strokeWidth={3} /> : index + 1}
											</span>
											<span className="flex min-w-0 flex-col">
												<span className="truncate text-sm font-medium">{step.curto}</span>
												<span className={cn("text-micro", step.surface === "CELULAR" ? "text-warning-surface-foreground" : "text-muted-foreground")}>
													{SURFACE_LABEL[step.surface]}
												</span>
											</span>
										</button>
									</li>
								);
							})}
						</ol>
					</aside>

					<section
						aria-label="Tela atual"
						className="flex min-h-[520px] flex-col items-center justify-center gap-5 bg-[#eef1f6] bg-[radial-gradient(rgba(36,84,156,0.08)_1px,transparent_1px)] bg-size-[20px_20px] p-4 sm:p-8"
					>
						<DialogTitle className="sr-only">A janela da Meta, tela por tela</DialogTitle>
						{current.surface === "CELULAR" ? (
							<PhoneFrame>
								<PhoneScreen screen={current.tela} />
							</PhoneFrame>
						) : (
							<BrowserFrame>
								<DesktopScreen screen={current.tela} storeName={storeName} userFirstName={userFirstName} />
							</BrowserFrame>
						)}
						<div className="flex items-center gap-3">
							<Button variant="outline" disabled={stepIndex === 0} onClick={() => onStepChange(stepIndex - 1)}>
								Anterior
							</Button>
							<span className="min-w-16 text-center text-micro text-muted-foreground tabular-nums">
								{stepIndex + 1} de {total}
							</span>
							<Button disabled={stepIndex === total - 1} onClick={() => onStepChange(stepIndex + 1)}>
								Próxima tela
							</Button>
						</div>
					</section>

					<aside aria-label="Orientação" className="flex flex-col gap-4 border-t border-border p-5 lg:overflow-y-auto lg:border-t-0 lg:border-l lg:p-6">
						<SurfaceBadge step={current} />
						<h3 className="text-lg leading-tight font-black tracking-tight">{current.titulo}</h3>
						<DialogDescription className="text-sm leading-relaxed text-foreground/80">{current.dica}</DialogDescription>
						<div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/40 p-3">
							<span className="text-label text-muted-foreground">Se der errado</span>
							<p className="text-sm leading-relaxed text-foreground/80">{current.seDerErrado}</p>
						</div>
						{onRequestHelp ? (
							<div className="mt-auto flex flex-col gap-2 border-t border-border pt-4">
								<p className="text-xs leading-relaxed text-muted-foreground">Ficou travado? Alguém do nosso time faz a conexão com você pelo WhatsApp.</p>
								<Button variant="outline" size="sm" className="self-start" onClick={onRequestHelp}>
									Quero ajuda de alguém
								</Button>
							</div>
						) : null}
					</aside>
				</div>
			</DialogContent>
		</Dialog>
	);
}

function SurfaceBadge({ step }: { step: TMetaSignupStep }) {
	const phone = step.surface === "CELULAR";
	const Icon = phone ? Smartphone : Monitor;
	return (
		<span
			className={cn(
				"inline-flex h-6 items-center gap-1.5 self-start rounded-full px-2.5 text-micro font-bold",
				phone ? "bg-warning-surface text-warning-surface-foreground" : "bg-info-surface text-info-surface-foreground",
			)}
		>
			<Icon className="size-3.5" />
			{SURFACE_LABEL[step.surface]}
		</span>
	);
}

// ------------------------------------------------------------------ molduras

function BrowserFrame({ children }: { children: ReactNode }) {
	return (
		<div className="flex h-[min(600px,70dvh)] w-full max-w-[540px] flex-col overflow-hidden rounded-xl bg-white shadow-[0_30px_60px_-20px_rgba(15,27,46,0.35),0_0_0_1px_rgba(0,0,0,0.06)]">
			<div className="flex h-10 shrink-0 items-center gap-2 border-b border-[#dddfe2] bg-[#f0f2f5] px-3">
				<span className="size-2.5 rounded-full bg-[#ff5f57]" />
				<span className="size-2.5 rounded-full bg-[#febc2e]" />
				<span className="size-2.5 rounded-full bg-[#28c840]" />
				<span className="ml-3 flex h-6 min-w-0 flex-1 items-center gap-1.5 truncate rounded-md bg-white px-2.5 font-[system-ui] text-xs text-[#606770]">
					<Lock className="size-3 shrink-0" />
					facebook.com/dialog/oauth
				</span>
			</div>
			<div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-6 py-6 font-[system-ui] text-[#1c1e21] sm:px-9 sm:py-8">{children}</div>
		</div>
	);
}

function PhoneFrame({ children }: { children: ReactNode }) {
	return (
		<div className="h-[min(600px,70dvh)] w-[290px] rounded-[44px] bg-[#0f1b2e] p-3 shadow-[0_30px_60px_-20px_rgba(15,27,46,0.45)]">
			<div className="flex size-full flex-col overflow-hidden rounded-[34px] bg-white font-[system-ui] text-[#111b21]">{children}</div>
		</div>
	);
}

const fbButton = "inline-flex h-10 items-center justify-center rounded-md bg-[#0866ff] px-4 text-[15px] font-semibold text-white";
const fbButtonGray = "inline-flex h-10 items-center justify-center rounded-md bg-[#e4e6eb] px-4 text-[15px] font-semibold text-[#1c1e21]";
const fbInput = "flex h-10 w-full items-center rounded-md border border-[#ccd0d5] bg-white px-3 text-[15px]";

function FooterButtons({ primary = "Avançar" }: { primary?: string }) {
	return (
		<div className="mt-auto flex justify-between">
			<span className={fbButtonGray}>Voltar</span>
			<span className={fbButton}>{primary}</span>
		</div>
	);
}

// ------------------------------------------------------------------ telas

function DesktopScreen({ screen, storeName, userFirstName }: { screen: TMetaSignupScreen; storeName: string; userFirstName: string }) {
	const initials = userFirstName.slice(0, 2).toUpperCase();
	const header = (
		<div className="flex items-center gap-2.5 text-[13px] text-[#606770]">
			<span className="inline-flex items-center gap-1.5 font-bold text-[#1c1e21]">
				<MetaIcon className="h-3 w-[18px] text-[#0866ff]" />
				Meta
			</span>
			<span>·</span>
			<span>RecompraCRM</span>
		</div>
	);

	switch (screen) {
		case "ENTRAR":
			return (
				<>
					{header}
					<div className="flex flex-col items-center gap-4 pt-8 text-center">
						<div className="flex size-20 items-center justify-center rounded-full bg-[#e4e6eb] text-3xl font-bold text-[#65676b]">{initials}</div>
						<p className="text-[22px] font-bold">Continuar como {userFirstName}?</p>
						<p className="max-w-sm text-sm text-[#606770]">O RecompraCRM receberá seu nome e foto do perfil.</p>
						<span className={cn(fbButton, "mt-2 w-full max-w-xs")}>Continuar como {userFirstName}</span>
						<span className="text-sm text-[#0866ff]">Não é você? Entrar com outra conta</span>
					</div>
				</>
			);
		case "INTRODUCAO":
			return (
				<>
					{header}
					<p className="text-[22px] leading-tight font-bold">Conecte sua conta ao RecompraCRM</p>
					<p className="text-sm leading-snug text-[#606770]">
						O RecompraCRM usará estas informações para enviar mensagens e gerenciar sua conta do WhatsApp Business.
					</p>
					<div className="flex flex-col gap-3 rounded-lg border border-[#dddfe2] px-4 py-3.5 text-sm">
						{["Seu portfólio empresarial da Meta", "Sua conta do WhatsApp Business", "O número e o perfil comercial"].map((item, index) => (
							<div key={item} className="flex gap-2.5">
								<span className="font-bold text-[#0866ff]">{index + 1}</span>
								{item}
							</div>
						))}
					</div>
					<div className="mt-auto flex justify-end">
						<span className={fbButton}>Começar</span>
					</div>
				</>
			);
		case "PORTFOLIO":
			return (
				<>
					{header}
					<p className="text-[22px] font-bold">Informações da empresa</p>
					<p className="text-sm text-[#606770]">Escolha o portfólio empresarial que vai ser dono desta conta.</p>
					<FbField label="Portfólio empresarial">
						<span className={cn(fbInput, "justify-between")}>
							{storeName}
							<span className="text-[#606770]">▾</span>
						</span>
					</FbField>
					<FbField label="Nome da empresa">
						<span className={fbInput}>{storeName}</span>
					</FbField>
					<FbField label="País">
						<span className={fbInput}>Brasil</span>
					</FbField>
					<FooterButtons />
				</>
			);
		case "APP_EXISTENTE":
			return (
				<>
					{header}
					<p className="text-[22px] font-bold">Configurar o WhatsApp Business</p>
					<div className="flex gap-3 rounded-lg border-2 border-[#0866ff] p-4">
						<span className="mt-0.5 size-[18px] shrink-0 rounded-full border-[5px] border-[#0866ff]" />
						<span className="flex flex-col gap-1">
							<b className="text-[15px]">Conectar seu app WhatsApp Business existente</b>
							<span className="text-[13.5px] leading-snug text-[#606770]">
								Continue usando o app no celular. Seus contatos e conversas podem ser compartilhados.
							</span>
						</span>
					</div>
					<div className="flex gap-3 rounded-lg border border-[#dddfe2] p-4">
						<span className="mt-0.5 size-[18px] shrink-0 rounded-full border-[1.5px] border-[#8a8d91]" />
						<span className="flex flex-col gap-1">
							<b className="text-[15px]">Criar uma nova conta do WhatsApp Business</b>
							<span className="text-[13.5px] leading-snug text-[#606770]">Use um número que não está em nenhum app do WhatsApp.</span>
						</span>
					</div>
					<FooterButtons />
				</>
			);
		case "NUMERO":
			return (
				<>
					{header}
					<p className="text-[22px] font-bold">Insira o número do app</p>
					<p className="text-sm leading-snug text-[#606770]">Use o número que está no app WhatsApp Business. Vamos enviar uma mensagem para ele.</p>
					<div className="grid grid-cols-[100px_minmax(0,1fr)] gap-2.5">
						<span className={cn(fbInput, "justify-between")}>
							BR +55<span className="text-[#606770]">▾</span>
						</span>
						<span className={cn(fbInput, "border-[#0866ff] text-[#606770] shadow-[0_0_0_2px_rgba(8,102,255,.2)]")}>DDD + número</span>
					</div>
					<FooterButtons />
				</>
			);
		case "CODIGO":
			return (
				<>
					{header}
					<div className="flex flex-col items-center gap-4 text-center">
						<p className="text-[22px] font-bold">Abra o WhatsApp Business no celular</p>
						<p className="max-w-sm text-sm leading-snug text-[#606770]">Toque na mensagem do Facebook Business e insira este código no app.</p>
						<span className="mt-2 rounded-lg bg-[#f0f2f5] px-7 py-4 text-[40px] font-bold tracking-[0.18em] tabular-nums">482 913</span>
						<span className="text-[13px] text-[#606770]">
							O código vale por 10 minutos · <span className="text-[#0866ff]">Usar QR code</span>
						</span>
						<span className="mt-6 flex items-center gap-2.5 text-[13.5px] text-[#606770]">
							<span className="size-4 animate-spin rounded-full border-2 border-[#0866ff] border-r-transparent motion-reduce:animate-none" />
							Aguardando a confirmação no app…
						</span>
					</div>
				</>
			);
		case "REVISAR":
			return (
				<>
					{header}
					<p className="text-[22px] font-bold">Revise as permissões</p>
					<p className="text-sm text-[#606770]">O RecompraCRM está solicitando acesso para:</p>
					<div className="overflow-hidden rounded-lg border border-[#dddfe2] text-sm">
						{["Gerenciar sua conta do WhatsApp Business", "Enviar e receber mensagens", `Ler o portfólio ${storeName}`].map((item) => (
							<div key={item} className="flex justify-between gap-3 border-b border-[#dddfe2] px-4 py-3 last:border-b-0">
								<span className="min-w-0 truncate">{item}</span>
								<span className="text-[#0866ff]">✓</span>
							</div>
						))}
					</div>
					<p className="text-[13px] leading-snug text-[#606770]">
						Nome de exibição: <b className="text-[#1c1e21]">{storeName}</b> · Fuso: <b className="text-[#1c1e21]">América/São Paulo</b>
					</p>
					<FooterButtons primary="Confirmar" />
				</>
			);
		default:
			return (
				<>
					{header}
					<div className="flex flex-col items-center gap-4 pt-14 text-center">
						<span className="flex size-[72px] items-center justify-center rounded-full bg-[#e7f3ff]">
							<Check className="size-8 text-[#0866ff]" strokeWidth={2.6} />
						</span>
						<p className="text-[22px] font-bold">Tudo certo!</p>
						<p className="max-w-sm text-sm leading-snug text-[#606770]">Sua conta do WhatsApp Business foi conectada ao RecompraCRM.</p>
						<span className={cn(fbButton, "mt-2")}>Concluir</span>
					</div>
				</>
			);
	}
}

function FbField({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex flex-col gap-1.5 text-[13px] font-semibold">
			{label}
			{children}
		</div>
	);
}

function PhoneScreen({ screen }: { screen: TMetaSignupScreen }) {
	if (screen === "MENSAGEM_META") {
		return (
			<>
				<div className="flex items-center gap-2.5 border-b border-[#e4e6eb] bg-[#f0f2f5] px-4 pt-10 pb-3">
					<span className="flex size-[34px] items-center justify-center rounded-full bg-[#0866ff]">
						<MetaIcon className="h-2.5 w-[15px] text-white" />
					</span>
					<span className="flex flex-col">
						<b className="text-sm">Facebook Business</b>
						<span className="text-[11px] text-[#667781]">Conta oficial</span>
					</span>
				</div>
				<div className="flex flex-1 flex-col gap-2.5 bg-[#efeae2] p-3.5">
					<div className="rounded-[10px] bg-white p-3 text-[13px] leading-snug shadow-[0_1px_1px_rgba(0,0,0,.08)]">
						O <b>RecompraCRM</b> quer se conectar à sua conta do WhatsApp Business para enviar mensagens em seu nome.
						<div className="mt-2.5 border-t border-[#eee] pt-2.5 text-center font-semibold text-[#0a7cff]">Conectar</div>
					</div>
					<div className="mt-4 flex flex-col gap-2.5 rounded-xl bg-white p-3.5 text-[13px] shadow-[0_8px_20px_rgba(0,0,0,.12)]">
						<b className="text-sm">Compartilhar histórico de conversas?</b>
						<span className="leading-snug text-[#667781]">As conversas dos últimos 6 meses ficam disponíveis no RecompraCRM.</span>
						<div className="flex items-center justify-between">
							<span>Compartilhar</span>
							<span className="relative h-[22px] w-[38px] rounded-full bg-[#00a884]">
								<span className="absolute top-0.5 right-0.5 size-[18px] rounded-full bg-white" />
							</span>
						</div>
						<span className="flex h-[38px] items-center justify-center rounded-full bg-[#00a884] font-semibold text-white">Avançar</span>
					</div>
				</div>
			</>
		);
	}
	return (
		<div className="flex flex-1 flex-col items-center gap-4 px-5 pt-14 pb-5 text-center">
			<b className="text-[17px]">Insira o código</b>
			<span className="text-[13px] leading-snug text-[#667781]">Digite o código mostrado no computador.</span>
			<div className="mt-2 flex gap-1.5">
				{["4", "8", "2", null, "9", "1", ""].map((digit, index) =>
					digit === null ? (
						<span key={index} className="w-3" />
					) : (
						<span
							key={index}
							className={cn(
								"flex h-10 w-7 items-center justify-center border-b-2 text-[22px] tabular-nums",
								digit ? "border-[#00a884]" : "border-[#8696a0]",
							)}
						>
							{digit}
						</span>
					),
				)}
			</div>
			<span className="mt-1 text-[13px] font-semibold text-[#00a884]">Escanear QR code</span>
			<span className="mt-auto text-[11.5px] leading-snug text-[#667781]">Você continua usando este app normalmente depois de conectar.</span>
		</div>
	);
}
