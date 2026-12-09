"use client";

import { MetaIcon, WhatsappIcon } from "@/components/icons";
import { ControlWhatsappBusinessProfile } from "@/components/Modals/WhatsappConnections/ControlWhatsappBusinessProfile";
import { ControlWhatsappDisplayName } from "@/components/Modals/WhatsappConnections/ControlWhatsappDisplayName";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Section } from "@/components/ui/section";
import { Switch } from "@/components/ui/switch";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { getErrorMessage } from "@/lib/errors";
import { formatToPhone } from "@/lib/formatting";
import {
	deactivateWhatsappPhone,
	deleteWhatsappConnection,
	syncWhatsappContacts,
	syncWhatsappMessageHistory,
	updateConnectionPhoneAiService,
} from "@/lib/mutations/whatsapp-connections";
import { useWhatsappBusinessProfile } from "@/lib/queries/whatsapp-connections";
import { appRoutes } from "@/lib/navigation/routes";
import { cn } from "@/lib/utils";
import { WHATSAPP_BUSINESS_VERTICAL_LABELS } from "@/lib/whatsapp/business-profile";
import { WHATSAPP_DISPLAY_NAME_STAGE_LABELS } from "@/lib/whatsapp/display-name";
import { META_WHATSAPP_MANAGER_URL } from "@/lib/whatsapp/channel-activation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Bot, Building2, ExternalLink, FileText, History, RefreshCw, ShieldCheck, UsersRound } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { TONE_PILL, describeNameStatus, formatCount, formatShortDate, formatShortDateTime } from "./channel-labels";
import type { TWhatsappNumberView, TWhatsappPagePermissions } from "./types";

/** As consultas que mudam quando algo do número muda — invalidadas juntas depois de cada ação. */
export const WHATSAPP_CHANNEL_QUERY_KEYS = [["whatsapp-connection"], ["whatsapp-channel-status"], ["whatsapp-channel-overview"]] as const;

function useInvalidateChannel() {
	const queryClient = useQueryClient();
	return () => {
		for (const queryKey of WHATSAPP_CHANNEL_QUERY_KEYS) queryClient.invalidateQueries({ queryKey: [...queryKey] });
	};
}

function Row({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex min-w-0 flex-col gap-1 border-t border-border px-3 py-2.5 first:border-t-0 sm:flex-row sm:items-start sm:gap-3">
			<span className="shrink-0 pt-px text-micro text-muted-foreground sm:w-36">{label}</span>
			<span className="min-w-0 flex-1 text-sm break-words">{children}</span>
		</div>
	);
}

function Empty({ children }: { children: ReactNode }) {
	return <span className="text-muted-foreground">{children}</span>;
}

// ------------------------------------------------------------------ perfil

export function WhatsappProfileSection({ number, canEdit }: { number: TWhatsappNumberView; canEdit: boolean }) {
	const [editing, setEditing] = useState(false);
	const [editingName, setEditingName] = useState(false);
	const { phone, status } = number;
	const { data, isLoading, error, queryKey } = useWhatsappBusinessProfile({ phoneId: phone.id });
	const profile = data?.perfil ?? null;
	const coexistence = data?.coexistencia === true;
	const nameView = data?.nomeExibicao ?? null;
	const nameStatus = describeNameStatus(nameView?.statusAtual ?? status?.meta?.nomeStatus);
	// Em coexistência a Meta não aceita perfil, foto nem nome pela API: tudo muda pelo app.
	const editable = canEdit && !!data && !coexistence;
	const request = nameView?.pedido ?? null;
	const requestStage = request ? WHATSAPP_DISPLAY_NAME_STAGE_LABELS[request.etapa] : null;

	return (
		<Section.Root>
			<Section.Header>
				<Section.Icon className="text-muted-foreground">
					<Building2 />
				</Section.Icon>
				<Section.Title className="text-muted-foreground">Perfil da empresa</Section.Title>
				<span className="hidden text-xs text-muted-foreground sm:inline">o que o cliente vê ao tocar no nome</span>
				{editable ? (
					<Section.Actions>
						<Button variant="outline" size="sm" onClick={() => setEditing(true)} disabled={!profile}>
							Editar perfil
						</Button>
					</Section.Actions>
				) : null}
			</Section.Header>
			{coexistence ? (
				<Callout.Root tone="info">
					<Callout.Title>
						<WhatsappIcon className="size-3.5" />
						Perfil, foto e nome mudam no app
					</Callout.Title>
					<Callout.Description>
						Este número também está no app WhatsApp Business, e a Meta só aceita essas mudanças por lá: no app, Configurações → Ferramentas comerciais →
						Perfil comercial. O que você mudar aparece aqui em alguns minutos.
					</Callout.Description>
				</Callout.Root>
			) : null}
			<Section.Bleed>
				<Row label="Nome de exibição">
					<span className="flex flex-col gap-1.5">
						<span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
							<b>{nameView?.atual ?? phone.nome}</b>
							{nameStatus ? (
								<span className={cn("inline-flex h-5 items-center rounded-full px-2 text-micro font-bold", TONE_PILL[nameStatus.tone])}>
									{nameStatus.label}
								</span>
							) : null}
							{editable && nameView ? (
								<button
									type="button"
									onClick={() => setEditingName(true)}
									className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
								>
									{request?.etapa === "APROVADO" ? "Concluir troca" : request?.etapa === "EM_ANALISE" ? "Acompanhar pedido" : "Pedir outro nome"}
								</button>
							) : null}
						</span>
						{request && requestStage ? (
							<span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-micro font-normal text-muted-foreground">
								<span className={cn("inline-flex h-[18px] items-center rounded-full px-1.5 font-bold", TONE_PILL[requestStage.tone])}>
									{requestStage.label}
								</span>
								<span>
									Pedido: <b className="font-semibold text-foreground">{request.nome}</b>
									{request.solicitadoEm ? ` · ${formatShortDate(request.solicitadoEm)}` : ""}
									{request.prazoRegistro ? ` · concluir até ${formatShortDate(request.prazoRegistro)}` : ""}
								</span>
							</span>
						) : null}
					</span>
				</Row>
				{isLoading ? (
					<div className="flex flex-col gap-2 border-t border-border px-3 py-3">
						{[0, 1, 2].map((index) => (
							<span key={index} className="h-4 w-2/3 animate-pulse rounded bg-muted" />
						))}
					</div>
				) : profile ? (
					<>
						<Row label="Recado">{profile.sobre || <Empty>Sem recado</Empty>}</Row>
						<Row label="Descrição">{profile.descricao || <Empty>Sem descrição</Empty>}</Row>
						<Row label="Categoria">
							{profile.categoria === "UNDEFINED" ? <Empty>Não definida</Empty> : WHATSAPP_BUSINESS_VERTICAL_LABELS[profile.categoria]}
						</Row>
						<Row label="Endereço">{profile.endereco || <Empty>Sem endereço</Empty>}</Row>
						<Row label="E-mail">{profile.email || <Empty>Sem e-mail</Empty>}</Row>
						<Row label="Sites">
							{profile.sites.length > 0 ? (
								<span className="flex flex-col gap-0.5">
									{profile.sites.map((site) => (
										<a key={site} href={site} target="_blank" rel="noreferrer" className="truncate text-primary hover:underline">
											{site.replace(/^https?:\/\//i, "")}
										</a>
									))}
								</span>
							) : (
								<Empty>Sem site</Empty>
							)}
						</Row>
					</>
				) : error || data?.perfilErro ? (
					<div className="border-t border-border p-3">
						<Callout.Root tone="warning">
							<Callout.Description>Não deu para ler o perfil na Meta agora: {error ? getErrorMessage(error) : data?.perfilErro}</Callout.Description>
						</Callout.Root>
					</div>
				) : null}
			</Section.Bleed>
			{editing ? (
				<ControlWhatsappBusinessProfile
					phoneId={phone.id}
					displayName={nameView?.atual ?? phone.nome}
					phoneNumber={phone.numero}
					closeModal={() => setEditing(false)}
				/>
			) : null}
			{editingName && nameView ? (
				<ControlWhatsappDisplayName phoneId={phone.id} nome={nameView} queryKey={queryKey} closeModal={() => setEditingName(false)} />
			) : null}
		</Section.Root>
	);
}

// ------------------------------------------------------------------ modelos

export function WhatsappTemplatesSection({ number }: { number: TWhatsappNumberView }) {
	const modelos = number.status?.modelos ?? { total: 0, aprovados: 0, rejeitados: 0 };
	const emAnalise = Math.max(0, modelos.total - modelos.aprovados - modelos.rejeitados);
	const href = `${appRoutes.settings()}?view=message-templates`;
	return (
		<Section.Root>
			<Section.Header>
				<Section.Icon className="text-muted-foreground">
					<FileText />
				</Section.Icon>
				<Section.Title className="text-muted-foreground">Modelos de mensagem</Section.Title>
				<Section.Count>{modelos.total}</Section.Count>
				<Section.Actions>
					<Button asChild variant="outline" size="sm">
						<Link href={href}>Ver modelos</Link>
					</Button>
				</Section.Actions>
			</Section.Header>
			{modelos.total > 0 ? (
				<div className="grid grid-cols-3 gap-2 tabular-nums">
					<TemplateCount value={modelos.aprovados} label="Aprovados" className="text-success-surface-foreground" />
					<TemplateCount value={emAnalise} label="Em análise na Meta" className="text-info-surface-foreground" />
					<TemplateCount
						value={modelos.rejeitados}
						label={modelos.rejeitados > 0 ? "Recusados · ver motivo" : "Recusados"}
						className={modelos.rejeitados > 0 ? "text-destructive-surface-foreground" : "text-muted-foreground"}
						href={modelos.rejeitados > 0 ? href : undefined}
					/>
				</div>
			) : (
				<p className="text-sm text-muted-foreground">
					Nenhum modelo enviado à Meta por este número ainda. Campanhas e automações só saem com modelos aprovados.
				</p>
			)}
		</Section.Root>
	);
}

function TemplateCount({ value, label, className, href }: { value: number; label: string; className: string; href?: string }) {
	const content = (
		<>
			<span className="text-xl leading-none font-black">{formatCount(value)}</span>
			<span className={cn("text-micro", className)}>{label}</span>
		</>
	);
	const base = "flex flex-col gap-1.5 rounded-[10px] bg-muted/60 px-3 py-2.5";
	return href ? (
		<Link href={href} className={cn(base, "transition-colors hover:bg-muted")}>
			{content}
		</Link>
	) : (
		<div className={base}>{content}</div>
	);
}

// ------------------------------------------------------------------ contatos e histórico

/**
 * O que veio do app WhatsApp Business (coexistência). A Meta só aceita pedir a agenda e o histórico
 * nas 24 h depois da conexão; depois disso os botões somem e a página só conta o que entrou.
 */
export function WhatsappSyncSection({
	number,
	contatosWhatsapp,
	permissions,
}: {
	number: TWhatsappNumberView;
	contatosWhatsapp: number;
	permissions: TWhatsappPagePermissions;
}) {
	const invalidate = useInvalidateChannel();
	const { phone, overview } = number;
	const sync = overview?.sincronizacao ?? null;
	const deadline = sync ? dayjs(sync.dataLimite) : null;
	const windowOpen = !!deadline && deadline.isAfter(dayjs());
	const canRequest = windowOpen && permissions.hasHub && permissions.canEdit;

	const contacts = useMutation({
		mutationKey: ["sync-whatsapp-contacts", phone.id],
		mutationFn: () => syncWhatsappContacts(phone.id),
		onSuccess: (data) => toast.success(data.message),
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: invalidate,
	});
	const history = useMutation({
		mutationKey: ["sync-whatsapp-message-history", phone.id],
		mutationFn: () => syncWhatsappMessageHistory(phone.id),
		onSuccess: (data) => toast.success(data.message),
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: invalidate,
	});

	const deadlineLabel = deadline
		? deadline.isSame(dayjs(), "day")
			? `hoje, ${deadline.format("HH:mm")}`
			: `amanhã, ${deadline.format("HH:mm")}`
		: null;

	return (
		<Section.Root>
			<Section.Header>
				<Section.Icon className="text-[#1a9e4a]">
					<WhatsappIcon />
				</Section.Icon>
				<Section.Title className="text-muted-foreground">Contatos e histórico do app</Section.Title>
			</Section.Header>
			<Section.Bleed>
				<SyncRow
					icon={<UsersRound className="size-4" />}
					title={contatosWhatsapp > 0 ? `${formatCount(contatosWhatsapp)} clientes vieram do WhatsApp` : "Agenda do app"}
					note={
						sync?.contatosSolicitadosEm
							? `Pedido em ${formatShortDateTime(sync.contatosSolicitadosEm)}. Os contatos entram como clientes conforme a Meta envia.`
							: windowOpen
								? `A Meta libera a agenda até ${deadlineLabel}. Contatos viram clientes, sem duplicar quem já existe.`
								: "Contatos que entram pelas conversas viram clientes sozinhos."
					}
					action={
						canRequest && !sync?.contatosSolicitadosEm ? (
							<Button variant="outline" size="xs" className="gap-1" disabled={contacts.isPending} onClick={() => contacts.mutate()}>
								<RefreshCw className="size-3" />
								{contacts.isPending ? "Pedindo…" : "Importar agenda"}
							</Button>
						) : null
					}
				/>
				<SyncRow
					icon={<History className="size-4" />}
					title={overview && overview.conversas > 0 ? `${formatCount(overview.conversas)} conversas neste número` : "Histórico de conversas"}
					note={
						sync?.historicoSolicitadoEm
							? `Pedido em ${formatShortDateTime(sync.historicoSolicitadoEm)}. Até 6 meses de conversas entram em Conversas.`
							: windowOpen
								? `Até 6 meses de conversas. A Meta só libera o pedido até ${deadlineLabel}.`
								: "As conversas contam a partir da conexão."
					}
					action={
						<span className="flex items-center gap-2">
							{canRequest && !sync?.historicoSolicitadoEm ? (
								<Button variant="outline" size="xs" className="gap-1" disabled={history.isPending} onClick={() => history.mutate()}>
									<History className="size-3" />
									{history.isPending ? "Pedindo…" : "Importar histórico"}
								</Button>
							) : null}
							{permissions.canViewConversations && overview && overview.conversas > 0 ? (
								<Button asChild variant="outline" size="xs">
									<Link href={appRoutes.conversations.inbox()}>Abrir conversas</Link>
								</Button>
							) : null}
						</span>
					}
				/>
				<SyncRow
					icon={<RefreshCw className="size-4" />}
					title="Atualizações contínuas"
					note="Com o número também no app, contatos criados no celular chegam sozinhos e as respostas dadas pelo app aparecem nas conversas."
				/>
			</Section.Bleed>
			{windowOpen && !permissions.hasHub ? (
				<p className="text-micro font-normal text-muted-foreground">Importar a agenda e o histórico faz parte do Hub de atendimentos.</p>
			) : null}
		</Section.Root>
	);
}

function SyncRow({ icon, title, note, action }: { icon: ReactNode; title: string; note: string; action?: ReactNode }) {
	return (
		<div className="flex min-w-0 flex-wrap items-center gap-3 border-t border-border px-3 py-2.5 first:border-t-0">
			<span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-info-surface text-info-surface-foreground">{icon}</span>
			<span className="flex min-w-0 flex-1 basis-52 flex-col">
				<b className="text-sm leading-tight tabular-nums">{title}</b>
				<span className="text-micro font-normal text-muted-foreground">{note}</span>
			</span>
			{action}
		</div>
	);
}

// ------------------------------------------------------------------ acesso e segurança

export function WhatsappAccessSection({ number, permissions }: { number: TWhatsappNumberView; permissions: TWhatsappPagePermissions }) {
	const invalidate = useInvalidateChannel();
	const [confirming, setConfirming] = useState<"deactivate" | "disconnect" | null>(null);
	const { phone, connection, numerosNaConexao } = number;

	const aiToggle = useMutation({
		mutationKey: ["update-connection-phone-ai-service", phone.id],
		mutationFn: updateConnectionPhoneAiService,
		onSuccess: (data) => toast.success(data.message),
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: invalidate,
	});
	const deactivate = useMutation({
		mutationKey: ["deactivate-whatsapp-phone", phone.id],
		mutationFn: () => deactivateWhatsappPhone({ phoneId: phone.id }),
		onSuccess: (data) => {
			toast.success(data.message);
			setConfirming(null);
		},
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: invalidate,
	});
	const disconnect = useMutation({
		mutationKey: ["delete-whatsapp-connection", connection.id],
		mutationFn: () => deleteWhatsappConnection(connection.id),
		onSuccess: (data) => {
			toast.success(data.message);
			setConfirming(null);
		},
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: invalidate,
	});

	const others = numerosNaConexao - 1;

	return (
		<Section.Root>
			<Section.Header>
				<Section.Icon className="text-muted-foreground">
					<ShieldCheck />
				</Section.Icon>
				<Section.Title className="text-muted-foreground">Acesso e segurança</Section.Title>
			</Section.Header>
			<Section.Bleed>
				<AccessRow
					icon={<MetaIcon className="h-2.5 w-[15px] text-[#0866ff]" />}
					iconClassName="bg-[#e8f0ff]"
					title="Conta na Meta"
					note={`Conectada em ${formatShortDate(connection.dataInsercao)}${numerosNaConexao > 1 ? ` · ${numerosNaConexao} números nesta conta` : ""}`}
					action={
						<Button asChild variant="outline" size="xs" className="gap-1">
							<a href={META_WHATSAPP_MANAGER_URL} target="_blank" rel="noreferrer">
								Abrir na Meta
								<ExternalLink className="size-3" />
							</a>
						</Button>
					}
				/>
				{permissions.hasAiAgent ? (
					<AccessRow
						icon={<Bot className="size-4" />}
						iconClassName="bg-info-surface text-info-surface-foreground"
						title="Atendimento com IA neste número"
						note="O agente responde às mensagens recebidas e recua assim que alguém da equipe assume a conversa."
						action={
							<Switch
								checked={phone.permitirAtendimentoIa}
								disabled={!permissions.canManage || aiToggle.isPending}
								onCheckedChange={(checked) => aiToggle.mutate({ phoneId: phone.id, permitirAtendimentoIa: checked })}
								aria-label="Atendimento com IA neste número"
							/>
						}
					/>
				) : null}
				{permissions.canManage ? (
					<>
						<AccessRow
							title="Desativar número"
							note={
								numerosNaConexao > 1
									? "Para de enviar por ele; as conversas ficam. Os outros números seguem."
									: "Para de enviar por ele e os alertas de conexão param; as conversas ficam."
							}
							action={
								<Button variant="outline" size="xs" onClick={() => setConfirming("deactivate")}>
									Desativar
								</Button>
							}
						/>
						<AccessRow
							title="Desconectar da Meta"
							titleClassName="text-destructive-surface-foreground"
							note={
								others > 0
									? `Tira o acesso do RecompraCRM à conta inteira, com os ${numerosNaConexao} números. O app no celular segue funcionando.`
									: "Tira o acesso do RecompraCRM. O app no celular segue funcionando."
							}
							action={
								<Button
									variant="outline"
									size="xs"
									className="border-destructive/30 text-destructive-surface-foreground hover:bg-destructive-surface"
									onClick={() => setConfirming("disconnect")}
								>
									Desconectar
								</Button>
							}
						/>
					</>
				) : null}
			</Section.Bleed>

			{confirming === "deactivate" ? (
				<ResponsiveMenu
					menuTitle="DESATIVAR NÚMERO"
					menuDescription={`${phone.nome} · ${formatToPhone(phone.numero)}`}
					menuActionButtonText="DESATIVAR"
					menuCancelButtonText="CANCELAR"
					actionFunction={() => deactivate.mutate()}
					actionIsLoading={deactivate.isPending}
					stateIsLoading={false}
					closeMenu={() => setConfirming(null)}
					dialogVariant="sm"
					drawerVariant="sm"
				>
					<p className="text-sm leading-relaxed text-foreground/80">
						O número sai dos envios, das campanhas, do atendimento com IA e da checagem da Meta. As conversas continuam em Conversas. Para voltar, use
						“Reativar” nesta página ou reconecte o número pela Meta.
					</p>
				</ResponsiveMenu>
			) : null}
			{confirming === "disconnect" ? (
				<ResponsiveMenu
					menuTitle="DESCONECTAR DA META"
					menuDescription={others > 0 ? `Os ${numerosNaConexao} números desta conta saem juntos.` : `${phone.nome} · ${formatToPhone(phone.numero)}`}
					menuActionButtonText="DESCONECTAR"
					menuActionButtonVariant="destructive"
					menuCancelButtonText="CANCELAR"
					actionFunction={() => disconnect.mutate()}
					actionIsLoading={disconnect.isPending}
					stateIsLoading={false}
					closeMenu={() => setConfirming(null)}
					dialogVariant="sm"
					drawerVariant="sm"
				>
					<Callout.Root tone="danger">
						<Callout.Description>
							Campanhas, automações e modelos que dependem {others > 0 ? "destes números" : "deste número"} param de enviar. O app WhatsApp Business no
							celular segue funcionando. Para voltar, conecte de novo pela Meta.
						</Callout.Description>
					</Callout.Root>
				</ResponsiveMenu>
			) : null}
		</Section.Root>
	);
}

function AccessRow({
	icon,
	iconClassName,
	title,
	titleClassName,
	note,
	action,
}: {
	icon?: ReactNode;
	iconClassName?: string;
	title: string;
	titleClassName?: string;
	note: string;
	action: ReactNode;
}) {
	return (
		<div className="flex min-w-0 items-center gap-3 border-t border-border px-3 py-2.5 first:border-t-0">
			{icon ? <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-[10px]", iconClassName)}>{icon}</span> : null}
			<span className="flex min-w-0 flex-1 flex-col">
				<b className={cn("text-sm leading-tight", titleClassName)}>{title}</b>
				<span className="text-micro font-normal text-muted-foreground">{note}</span>
			</span>
			<span className="shrink-0">{action}</span>
		</div>
	);
}
