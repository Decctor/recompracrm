"use client";

import { PageHeader } from "@/components/Layouts/PageHeader";
import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import { LoadingButton } from "@/components/loading-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { countConfigChanges } from "@/lib/ai/agent/config-diff";
import { KNOWLEDGE_SUBJECTS, pickKnowledgeGaps } from "@/lib/ai/agent/knowledge-subjects";
import { getErrorMessage } from "@/lib/errors";
import { formatToPhone } from "@/lib/formatting";
import { updateAiAgent } from "@/lib/mutations/ai-agents";
import { appRoutes } from "@/lib/navigation/routes";
import { AI_AGENT_QUERY_KEY, useAiAgentHandoffRecipients, useAiAgentKnowledgeGaps, useOrganizationAiAgent } from "@/lib/queries/ai-agents";
import { useWhatsappConnections } from "@/lib/queries/whatsapp-connections";
import { cn } from "@/lib/utils";
import type { TAiKnowledgeSubjectEnum } from "@/schemas/enums";
import { type TUseInternalAiAgentState, useInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ban, Pause, Play, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";
import AgentResultsBlock from "./AgentResultsBlock";
import { AgentIconTile, type TAgentTone } from "./design/agent-ui";
import { KNOWLEDGE_SUBJECT_ICONS, resolveShownKnowledgeSubject } from "./design/knowledge-subject-icons";
import {
	BookIcon,
	ChatSmileIcon,
	CheckCircleIcon,
	ClockFastIcon,
	PeopleIcon,
	PersonRouteIcon,
	RetryIcon,
	SlidersIcon,
	type TAgentIcon,
	ToolboxIcon,
} from "./design/icons";
import { AdvancedEditor, describeCreativity } from "./Editors/AdvancedEditor";
import { CapabilitiesEditor } from "./Editors/CapabilitiesEditor";
import { FollowUpsEditor } from "./Editors/FollowUpsEditor";
import { describeHandoffTargets, resolveHandoffList } from "./Editors/handoff-summary";
import { KnowledgeEditor } from "./Editors/KnowledgeEditor";
import { ADDRESS_FORM_LABEL, PersonalityEditor, VOICE_TONE_LABEL } from "./Editors/PersonalityEditor";
import { ResponsesEditor } from "./Editors/ResponsesEditor";
import { ScopeEditor } from "./Editors/ScopeEditor";
import { excerptInstructions, plural, summarizeResponses } from "./Editors/summaries";
import { TransfersEditor } from "./Editors/TransfersEditor";

type TAgentState = TUseInternalAiAgentState["state"];
type TAgentData = NonNullable<ReturnType<typeof useOrganizationAiAgent>["data"]>;
type TEditorKey = "personalidade" | "conhecimento" | "capacidades" | "respostas" | "escopo" | "transferencias" | "retomadas" | "avancado";

const WHATSAPP_SETTINGS_HREF = `${appRoutes.settings()}?view=meta-oauth`;

function toEditableState(data: TAgentData): TAgentState {
	return {
		agente: {
			nome: data.agente.nome,
			status: data.agente.status,
			instrucoes: data.agente.instrucoes,
			modeloConfig: data.agente.modeloConfig,
			capacidades: data.agente.capacidades,
			escopo: data.agente.escopo,
		},
		conhecimento: data.conhecimento.map((bloco) => ({
			id: bloco.id,
			titulo: bloco.titulo,
			conteudo: bloco.conteudo,
			ativo: bloco.ativo,
			ordem: bloco.ordem,
			assunto: bloco.assunto,
			assuntoOrigem: bloco.assuntoOrigem,
		})),
	};
}

type AgentWorkspaceProps = {
	/** `empresa.editar`: sem ela os menus abrem só para leitura e não há PAUSAR. */
	canEdit: boolean;
	/** Admin da plataforma: vê e ajusta o bloco Avançado. A loja nunca vê quanto o agente custa. */
	isPlatformAdmin: boolean;
	canViewResults: boolean;
	onTest: () => void;
};

/**
 * A página do agente como no canvas: cabeçalho com estado, o que deixaria o agente melhor, o
 * desempenho e um cartão por parte da configuração, cada um dizendo numa frase o que está valendo.
 *
 * Os menus editam o estado da página, não uma cópia: abrir fotografa o que está salvo para contar
 * as mudanças, cancelar volta ao salvo, salvar grava o agente inteiro (o PUT é do registro todo) e
 * só fecha depois que o GET voltou com o novo estado, para os cartões não piscarem o valor antigo.
 */
export default function AgentWorkspace({ canEdit, isPlatformAdmin, canViewResults, onTest }: AgentWorkspaceProps) {
	const queryClient = useQueryClient();
	const { data, isLoading, isError, error } = useOrganizationAiAgent();
	const { data: recipients } = useAiAgentHandoffRecipients();
	const { data: knowledgeGaps } = useAiAgentKnowledgeGaps();
	const { data: connections } = useWhatsappConnections();
	const agent = useInternalAiAgentState();
	const { state, redefineState } = agent;
	const [editor, setEditor] = useState<TEditorKey | null>(null);
	const [snapshot, setSnapshot] = useState<TAgentState | null>(null);
	const [knowledgeOpenIndex, setKnowledgeOpenIndex] = useState<number | null>(null);

	// Com nenhum menu aberto, a página mostra exatamente o que está salvo. Com um aberto, um refetch
	// (foco na janela) não pode apagar o que a pessoa está editando.
	useEffect(() => {
		if (data && editor === null) redefineState(toEditableState(data));
	}, [data, editor, redefineState]);

	const { mutate, isPending, variables } = useMutation({
		mutationKey: ["update-ai-agent"],
		mutationFn: updateAiAgent,
		onSuccess: async (response) => {
			await queryClient.invalidateQueries({ queryKey: AI_AGENT_QUERY_KEY });
			setEditor(null);
			toast.success(response.message);
		},
		onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
	});

	if (isLoading) return <LoadingComponent />;
	if (isError) return <ErrorComponent msg={getErrorMessage(error)} />;
	if (!data) return <ErrorComponent msg="Não foi possível carregar a configuração do agente." />;

	function openEditor(key: TEditorKey) {
		setSnapshot(state);
		setKnowledgeOpenIndex(null);
		setEditor(key);
	}

	/**
	 * "Ensinar" a partir de uma sugestão: abre o conhecimento com um assunto novo, já com título e
	 * tema, aberto para escrever. A fotografia é tirada antes, então o novo assunto conta como
	 * alteração e cancelar o desfaz. Quem só lê abre o menu como está.
	 */
	function teachSubject(assunto: TAiKnowledgeSubjectEnum) {
		openEditor("conhecimento");
		if (!canEdit) return;
		agent.addKnowledgeBlock({ titulo: KNOWLEDGE_SUBJECTS[assunto].label, assunto, assuntoOrigem: "MANUAL" });
		setKnowledgeOpenIndex(state.conhecimento.length);
	}

	/** Troca de menu sem perder o que já mudou: a fotografia continua a do primeiro. */
	function switchEditor(key: TEditorKey) {
		setEditor(key);
	}

	const controls = {
		changes: snapshot && editor ? countConfigChanges(snapshot, state) : 0,
		saving: isPending,
		canEdit,
		onCancel: () => setEditor(null),
		onSave: () => mutate(state),
	};

	const { capacidades, escopo } = state.agente;
	const paused = state.agente.status === "PAUSADO";
	const togglingStatus = isPending && editor === null && variables?.agente.status !== data.agente.status;

	// Números em que o agente responde: a chave fica em cada número, nas configurações do WhatsApp.
	const aiPhones = (connections ?? []).flatMap((connection) => connection.telefones.filter((telefone) => telefone.permitirAtendimentoIa));
	const handoffOn = capacidades.ferramentas["atendimento.transferir_para_humano"]?.habilitada === true;

	const suggestions: Array<{ key: string; lead: string; text: string; action: ReactNode }> = [];
	if (connections && aiPhones.length === 0)
		suggestions.push({
			key: "numeros",
			lead: "Nenhum número com o agente ligado.",
			text: "Ele só responde nos números do WhatsApp em que o atendimento com IA está ativado.",
			action: <SuggestionLink href={WHATSAPP_SETTINGS_HREF}>ESCOLHER NÚMEROS</SuggestionLink>,
		});
	if (capacidades.ferramentas["produtos.consultar"]?.habilitada && capacidades.comercial.precos.visiveis && data.diagnosticoComercial.semPreco > 0)
		suggestions.push({
			key: "precos",
			lead: `${plural(data.diagnosticoComercial.semPreco, "produto sem preço", "produtos sem preço")}.`,
			text: "Ele não consegue informar valor nem orçar esses itens.",
			action: <SuggestionLink href={appRoutes.catalog.products()}>VER PRODUTOS</SuggestionLink>,
		});
	if (state.conhecimento.filter((bloco) => !bloco.deletar && bloco.ativo).length === 0)
		suggestions.push({
			key: "conhecimento",
			lead: "Nada sobre a loja.",
			text: "Sem horário, pagamento e entrega escritos, ele não tem como responder essas perguntas.",
			action: <SuggestionButton onClick={() => openEditor("conhecimento")}>ADICIONAR</SuggestionButton>,
		});
	// Assuntos que fizeram ele passar conversas por não saber e que nenhum assunto ligado cobre. A
	// cobertura sai do estado da tela, com o palpite pelo título para blocos ainda sem tema.
	const gaps = pickKnowledgeGaps({
		handoffsBySubject: knowledgeGaps?.assuntos ?? [],
		coveredSubjects: state.conhecimento.filter((bloco) => !bloco.deletar && bloco.ativo).map((bloco) => resolveShownKnowledgeSubject(bloco)),
	});
	for (const gap of gaps)
		suggestions.push({
			key: `lacuna-${gap.assunto}`,
			lead: `${KNOWLEDGE_SUBJECTS[gap.assunto].label}:`,
			text: `em ${plural(gap.conversas, "conversa", "conversas")} dos últimos ${knowledgeGaps?.periodoDias ?? 30} dias ele passou para a equipe por não saber responder.`,
			action: <SuggestionButton onClick={() => teachSubject(gap.assunto)}>{canEdit ? "ENSINAR" : "VER"}</SuggestionButton>,
		});
	if (handoffOn && recipients && resolveHandoffList(capacidades.transferencia, recipients).length === 0)
		suggestions.push({
			key: "transferencias",
			lead: "Ninguém recebe as conversas que ele passa.",
			text: "Elas ficam na fila, sem responsável, até alguém da equipe assumir.",
			action: <SuggestionButton onClick={() => openEditor("transferencias")}>AJUSTAR</SuggestionButton>,
		});
	if (escopo.tipo === "INCLUIR" && escopo.clienteIds.length === 0)
		suggestions.push({
			key: "escopo",
			lead: "Ele não está atendendo ninguém.",
			text: "“Só alguns” está escolhido e a lista está vazia.",
			action: <SuggestionButton onClick={() => openEditor("escopo")}>AJUSTAR</SuggestionButton>,
		});

	return (
		<div className="flex w-full flex-col gap-6">
			<PageHeader.Root>
				<PageHeader.Bar className="gap-4">
					<div className="flex min-w-0 items-center gap-3">
						<AgentIconTile icon={ChatSmileIcon} tone="blue" size="md" className="size-10" />
						<PageHeader.Heading className="gap-1">
							<PageHeader.Title className="text-2xl font-black">
								{data.agente.nome}
								<StatusBadge paused={data.agente.status === "PAUSADO"} />
							</PageHeader.Title>
							<PageHeader.Description>
								{data.agente.status === "PAUSADO" ? (
									"Pausado: não responde ninguém até ser ativado."
								) : aiPhones.length > 0 ? (
									<>
										Responde no WhatsApp {aiPhones.map((telefone) => formatToPhone(telefone.numero)).join(", ")} ·{" "}
										<Link href={WHATSAPP_SETTINGS_HREF} className="font-medium text-primary underline-offset-2 hover:underline">
											trocar números
										</Link>
									</>
								) : (
									"Responde seus clientes no WhatsApp e passa a conversa para a equipe quando precisa de uma pessoa."
								)}
							</PageHeader.Description>
						</PageHeader.Heading>
					</div>
					<PageHeader.Actions className="flex-wrap">
						{canEdit ? (
							<LoadingButton
								variant="outline"
								size="sm"
								loading={togglingStatus}
								disabled={isPending}
								onClick={() => mutate({ ...state, agente: { ...state.agente, status: paused ? "ATIVO" : "PAUSADO" } })}
							>
								{paused ? <Play className="size-4" /> : <Pause className="size-4" />}
								{paused ? "ATIVAR" : "PAUSAR"}
							</LoadingButton>
						) : null}
						<Button size="sm" onClick={onTest}>
							<ChatSmileIcon size={16} />
							TESTAR O AGENTE
						</Button>
					</PageHeader.Actions>
				</PageHeader.Bar>
			</PageHeader.Root>

			{suggestions.length > 0 ? (
				<Callout.Root tone="warning">
					<Callout.Title>
						<TriangleAlert className="size-3.5" />
						{suggestions.length === 1 ? "1 ajuste deixaria o agente melhor" : `${suggestions.length} ajustes deixariam o agente melhor`}
					</Callout.Title>
					<Callout.Body>
						{suggestions.map((suggestion) => (
							<div key={suggestion.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
								<span>
									<strong>{suggestion.lead}</strong> {suggestion.text}
								</span>
								{suggestion.action}
							</div>
						))}
					</Callout.Body>
				</Callout.Root>
			) : null}

			{canViewResults ? <AgentResultsBlock /> : null}

			<section className="flex w-full flex-col gap-3" aria-labelledby="agent-work-title">
				<div className="flex flex-col gap-1">
					<h2 id="agent-work-title" className="text-xs font-bold tracking-tight text-muted-foreground uppercase">
						Como o agente trabalha
					</h2>
					<p className="text-sm text-muted-foreground">Cada bloco diz em uma frase o que está valendo. Abra só o que quiser mudar.</p>
				</div>

				<div className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))]">
					<PersonalityCard state={state} canEdit={canEdit} onOpen={() => openEditor("personalidade")} />
					<KnowledgeCard state={state} canEdit={canEdit} onOpen={() => openEditor("conhecimento")} />
					<CapabilitiesCard state={state} canEdit={canEdit} onOpen={() => openEditor("capacidades")} />
					<WorkCard
						icon={ClockFastIcon}
						tone="blue"
						title="Quando ele responde"
						actionLabel={canEdit ? "EDITAR" : "VER"}
						onAction={() => openEditor("respostas")}
					>
						<CardSentence>{summarizeResponses(capacidades.atendimento).sentence}</CardSentence>
						<CardDetail>{summarizeResponses(capacidades.atendimento).detail}</CardDetail>
					</WorkCard>
					<ScopeCard state={state} canEdit={canEdit} onOpen={() => openEditor("escopo")} />
					<WorkCard
						icon={PersonRouteIcon}
						tone="neutral"
						off={!handoffOn}
						title="Para quem ele passa"
						actionLabel={canEdit ? "EDITAR" : "VER"}
						onAction={() => openEditor("transferencias")}
					>
						{handoffOn ? (
							<>
								<CardSentence>{describeHandoffTargets(capacidades.transferencia, recipients).sentence}</CardSentence>
								<CardChips chips={describeHandoffTargets(capacidades.transferencia, recipients).rules.map((rule) => ({ label: rule }))} />
							</>
						) : (
							<>
								<CardSentence muted>Desligado.</CardSentence>
								<CardDetail>Ligue “Passar para a equipe” em O que ele pode fazer para ele entregar conversas a uma pessoa.</CardDetail>
							</>
						)}
					</WorkCard>
					<FollowUpsCard state={state} canEdit={canEdit} onOpen={() => openEditor("retomadas")} />
				</div>

				{isPlatformAdmin ? <AdvancedPanel state={state} onAdjust={() => openEditor("avancado")} /> : null}
			</section>

			{editor === "personalidade" ? <PersonalityEditor agent={agent} controls={controls} /> : null}
			{editor === "conhecimento" ? <KnowledgeEditor agent={agent} controls={controls} initialOpenIndex={knowledgeOpenIndex} /> : null}
			{editor === "capacidades" ? (
				<CapabilitiesEditor
					agent={agent}
					controls={controls}
					catalog={data.diagnosticoComercial}
					recipients={recipients}
					onAdjustHandoff={() => switchEditor("transferencias")}
				/>
			) : null}
			{editor === "respostas" ? <ResponsesEditor agent={agent} controls={controls} /> : null}
			{editor === "escopo" ? <ScopeEditor agent={agent} controls={controls} /> : null}
			{editor === "transferencias" ? <TransfersEditor agent={agent} controls={controls} /> : null}
			{editor === "retomadas" ? <FollowUpsEditor agent={agent} controls={controls} /> : null}
			{editor === "avancado" && isPlatformAdmin ? <AdvancedEditor agent={agent} controls={controls} /> : null}
		</div>
	);
}

function StatusBadge({ paused }: { paused: boolean }) {
	return (
		<Badge
			variant="outline"
			className={cn(
				"gap-1.5 text-[10px] font-bold tracking-wide",
				paused ? "border-border bg-muted text-muted-foreground" : "border-success/25 bg-success-surface text-success-surface-foreground",
			)}
		>
			<span aria-hidden="true" className={cn("size-1.5 rounded-full", paused ? "bg-muted-foreground" : "bg-success")} />
			{paused ? "PAUSADO" : "ATIVO"}
		</Badge>
	);
}

function SuggestionLink({ href, children }: { href: string; children: ReactNode }) {
	return (
		<Button asChild variant="outline" size="sm" className="bg-card">
			<Link href={href}>{children}</Link>
		</Button>
	);
}

function SuggestionButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
	return (
		<Button type="button" variant="outline" size="sm" className="bg-card" onClick={onClick}>
			{children}
		</Button>
	);
}

// ============================================================================
// Cartões de "Como o agente trabalha"
// ============================================================================

function WorkCard({
	icon,
	tone,
	off = false,
	title,
	actionLabel,
	onAction,
	className,
	children,
}: {
	icon: TAgentIcon;
	tone: TAgentTone;
	off?: boolean;
	title: string;
	actionLabel: string;
	onAction: () => void;
	className?: string;
	children: ReactNode;
}) {
	return (
		<article className={cn("flex w-full min-w-0 items-start gap-3 rounded-xl border border-border bg-card px-3 py-4 shadow-xs", className)}>
			<AgentIconTile icon={icon} tone={tone} size="xl" off={off} />
			<div className="flex min-w-0 flex-1 flex-col gap-2">
				<div className="flex items-center justify-between gap-2">
					<h3 className="min-w-0 truncate text-xs font-bold tracking-tight uppercase">{title}</h3>
					<Button type="button" variant="outline" size="sm" onClick={onAction}>
						{actionLabel}
					</Button>
				</div>
				{children}
			</div>
		</article>
	);
}

function CardSentence({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
	return <p className={cn("text-[15px] leading-snug font-bold", muted && "text-muted-foreground")}>{children}</p>;
}

function CardDetail({ children }: { children: ReactNode }) {
	return <p className="text-[13px] leading-relaxed text-muted-foreground">{children}</p>;
}

function CardChips({ chips }: { chips: Array<{ label: string; off?: boolean; icon?: TAgentIcon }> }) {
	if (chips.length === 0) return null;
	return (
		<div className="flex flex-wrap gap-1.5">
			{chips.map((chip, index) => (
				<span
					key={`${chip.label}-${index}`}
					className={cn(
						"flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
						chip.off ? "border border-dashed border-border text-muted-foreground" : "bg-muted text-foreground",
					)}
				>
					{chip.icon ? <chip.icon size={14} className={cn("shrink-0", !chip.off && "text-warning")} /> : null}
					<span className="truncate">{chip.label}</span>
				</span>
			))}
		</div>
	);
}

type TCardProps = { state: TAgentState; canEdit: boolean; onOpen: () => void };

function PersonalityCard({ state, canEdit, onOpen }: TCardProps) {
	const { tom, tratamento } = state.agente.capacidades.personalidade;
	const excerpt = excerptInstructions(state.agente.instrucoes);
	const sentence = tom
		? `${VOICE_TONE_LABEL[tom]}${tratamento ? `, trata o cliente por ${ADDRESS_FORM_LABEL[tratamento]}` : ""}.`
		: tratamento
			? `Trata o cliente por ${ADDRESS_FORM_LABEL[tratamento]}; o tom segue as instruções.`
			: "Tom e tratamento seguem as instruções da loja.";
	return (
		<WorkCard icon={ChatSmileIcon} tone="blue" title="Personalidade" actionLabel={canEdit ? "EDITAR" : "VER"} onAction={onOpen}>
			<CardSentence>{sentence}</CardSentence>
			{excerpt ? (
				<p className="rounded-[10px] bg-muted px-3 py-2 text-[13px] leading-relaxed text-muted-foreground">“{excerpt}”</p>
			) : (
				<CardDetail>Sem instruções próprias: segue só as regras da plataforma.</CardDetail>
			)}
		</WorkCard>
	);
}

function KnowledgeCard({ state, canEdit, onOpen }: TCardProps) {
	const blocks = state.conhecimento.filter((bloco) => !bloco.deletar);
	const active = blocks.filter((bloco) => bloco.ativo);
	const shown = [...active, ...blocks.filter((bloco) => !bloco.ativo)].slice(0, 6);
	const chips: Array<{ label: string; off: boolean; icon?: TAgentIcon }> = shown.map((bloco) => ({
		label: bloco.ativo ? bloco.titulo || "Sem título" : `${bloco.titulo || "Sem título"} · desligado`,
		off: !bloco.ativo,
		icon: KNOWLEDGE_SUBJECT_ICONS[resolveShownKnowledgeSubject(bloco)],
	}));
	if (blocks.length > shown.length) chips.push({ label: `+${blocks.length - shown.length}`, off: false });
	return (
		<WorkCard icon={BookIcon} tone="gold" off={active.length === 0} title="O que ele sabe" actionLabel={canEdit ? "EDITAR" : "VER"} onAction={onOpen}>
			{active.length > 0 ? (
				<CardSentence>{plural(active.length, "assunto", "assuntos")} que ele trata como verdade sobre a loja.</CardSentence>
			) : (
				<CardSentence muted>Nenhum assunto ligado.</CardSentence>
			)}
			{chips.length > 0 ? <CardChips chips={chips} /> : <CardDetail>Horário, pagamento, entrega e trocas entram aqui.</CardDetail>}
		</WorkCard>
	);
}

const CONSULT_LABELS = [
	{ tool: "produtos.consultar", label: "catálogo" },
	{ tool: "clientes.consultar_compras", label: "compras" },
	{ tool: "cashback.consultar", label: "cashback" },
	{ tool: "cupons.consultar", label: "cupons" },
] as const;

const STOCK_PHRASE = {
	OCULTO: "não fala de estoque",
	DISPONIBILIDADE: "diz se tem ou não em estoque",
	QUANTIDADE: "diz a quantidade em estoque",
} as const;

function CapabilitiesCard({ state, canEdit, onOpen }: TCardProps) {
	const { ferramentas, comercial, triagem } = state.agente.capacidades;
	const isOn = (tool: keyof typeof ferramentas) => ferramentas[tool]?.habilitada === true;
	const consults = CONSULT_LABELS.filter((item) => isOn(item.tool)).map((item) => item.label);
	const sentenceParts: string[] = [];
	if (consults.length > 0)
		sentenceParts.push(`Consulta ${consults.length > 1 ? `${consults.slice(0, -1).join(", ")} e ${consults[consults.length - 1]}` : consults[0]}.`);
	if (isOn("orcamentos.criar")) sentenceParts.push("Cria orçamentos.");
	if (isOn("atendimento.transferir_para_humano")) sentenceParts.push("Passa para a equipe quando precisa.");

	const lines: Array<{ on: boolean; text: string }> = [];
	if (isOn("produtos.consultar"))
		lines.push({
			on: true,
			text: `${comercial.precos.visiveis ? "Informa preço" : "Não informa preço"} · ${STOCK_PHRASE[comercial.estoque.visibilidade]}`,
		});
	lines.push({ on: isOn("orcamentos.criar"), text: isOn("orcamentos.criar") ? "Cria orçamentos" : "Não cria orçamentos" });
	if (triagem.habilitada && triagem.handoffDireto) lines.push({ on: true, text: "Reclamações vão direto para a equipe" });

	return (
		<WorkCard
			icon={ToolboxIcon}
			tone="blue"
			off={sentenceParts.length === 0}
			title="O que ele pode fazer"
			actionLabel={canEdit ? "EDITAR" : "VER"}
			onAction={onOpen}
		>
			{sentenceParts.length > 0 ? (
				<CardSentence>{sentenceParts.join(" ")}</CardSentence>
			) : (
				<CardSentence muted>Só conversa: nenhuma consulta ligada.</CardSentence>
			)}
			<div className="flex flex-col gap-1.5 text-[13px]">
				{lines.map((line) => (
					<span key={line.text} className={cn("flex items-center gap-2", !line.on && "text-muted-foreground")}>
						{line.on ? <CheckCircleIcon size={16} className="shrink-0 text-success" /> : <Ban className="size-4 shrink-0" />}
						{line.text}
					</span>
				))}
			</div>
		</WorkCard>
	);
}

function ScopeCard({ state, canEdit, onOpen }: TCardProps) {
	const { tipo, clienteIds } = state.agente.escopo;
	const count = clienteIds.length;
	let sentence = "Todos os clientes.";
	let detail = "Quem escrever num número com o agente ligado.";
	if (tipo === "INCLUIR") {
		sentence = count === 0 ? "Ninguém: a lista está vazia." : `Só ${plural(count, "cliente", "clientes")}.`;
		detail = "Os outros ficam com a equipe.";
	}
	if (tipo === "EXCLUIR") {
		sentence = count === 0 ? "Todos os clientes." : `Todos os clientes, menos ${count}.`;
		detail = count === 0 ? "A lista de quem fica com a equipe está vazia." : "Esses ficam sempre com a equipe.";
	}
	return (
		<WorkCard icon={PeopleIcon} tone="blue" title="Quem ele atende" actionLabel={canEdit ? "EDITAR" : "VER"} onAction={onOpen}>
			<CardSentence muted={tipo === "INCLUIR" && count === 0}>{sentence}</CardSentence>
			<CardDetail>{detail}</CardDetail>
		</WorkCard>
	);
}

function FollowUpsCard({ state, canEdit, onOpen }: TCardProps) {
	const { retomadas } = state.agente.capacidades;
	return (
		<WorkCard
			icon={RetryIcon}
			tone="gold"
			off={!retomadas.habilitadas}
			title="Retomadas"
			actionLabel={!canEdit ? "VER" : retomadas.habilitadas ? "EDITAR" : "LIGAR"}
			onAction={onOpen}
			className="md:col-span-full"
		>
			{retomadas.habilitadas ? (
				<>
					<CardSentence>
						Ligadas: até {plural(retomadas.maxPorAtendimento, "lembrete", "lembretes")} por conversa, das {retomadas.horarioInicio} às{" "}
						{retomadas.horarioFim}.
					</CardSentence>
					<CardDetail>Ele cancela o lembrete se o cliente responder, se alguém da equipe assumir ou se o atendimento for encerrado.</CardDetail>
				</>
			) : (
				<>
					<CardSentence muted>Desligadas.</CardSentence>
					<CardDetail>Ligadas, ele manda um lembrete quando o cliente some depois de receber preço ou orçamento.</CardDetail>
				</>
			)}
		</WorkCard>
	);
}

/** Só para admin da plataforma: modelo, triagem e limites. A loja não vê este bloco. */
function AdvancedPanel({ state, onAdjust }: { state: TAgentState; onAdjust: () => void }) {
	const [open, setOpen] = useState(false);
	const { modeloConfig, capacidades } = state.agente;
	const { triagem, limites } = capacidades;
	const triageText = !triagem.habilitada
		? "Desligada"
		: [triagem.pularSemResposta ? "Ignora “ok” e “obrigado”" : null, triagem.modeloEconomico ? "simples no econômico" : null]
				.filter(Boolean)
				.join(" · ") || "Ligada";
	return (
		<div className="flex w-full flex-col rounded-xl border border-border bg-card shadow-xs">
			<button
				type="button"
				aria-expanded={open}
				onClick={() => setOpen((current) => !current)}
				className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl px-3 py-3.5 text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
			>
				<span className="flex items-center gap-3">
					<AgentIconTile icon={SlidersIcon} tone="neutral" size="lg" />
					<span className="flex flex-col gap-1.5">
						<span className="flex flex-wrap items-center gap-2">
							<span className="text-xs font-bold tracking-tight uppercase">Avançado</span>
							<span className="rounded-full border border-info/25 bg-info-surface px-2 py-0.5 text-[10px] font-bold tracking-wide text-info-surface-foreground">
								SÓ EQUIPE RECOMPRACRM
							</span>
						</span>
						<span className="text-[13px] text-muted-foreground">Modelo, triagem e limites de segurança. A loja não vê este bloco.</span>
					</span>
				</span>
				<span className="inline-flex h-8 items-center rounded-md border border-border px-3 text-xs font-medium">{open ? "FECHAR" : "VER"}</span>
			</button>
			{open ? (
				<div className="flex flex-col gap-4 border-t border-border px-3 pt-3.5 pb-4">
					<div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
						<AdvancedFact
							label="Modelo"
							value={modeloConfig.modelo}
							hint={triagem.habilitada && triagem.modeloEconomico ? "Pedidos simples vão para o econômico." : undefined}
						/>
						<AdvancedFact label="Criatividade" value={describeCreativity(modeloConfig.temperatura ?? 1)} />
						<AdvancedFact label="Triagem" value={triageText} />
						<AdvancedFact
							label="Limites de segurança"
							value={`${limites.maxChamadasFerramentasPorRun} consultas por resposta · ${limites.maxRunsDiarios} respostas por dia`}
							hint={
								<a href="#execucoes" className="font-medium text-primary underline-offset-2 hover:underline">
									Ver consumo em Execuções ↓
								</a>
							}
						/>
					</div>
					<Button type="button" variant="outline" size="sm" className="w-fit" onClick={onAdjust}>
						AJUSTAR
					</Button>
				</div>
			) : null}
		</div>
	);
}

function AdvancedFact({ label, value, hint }: { label: string; value: string; hint?: ReactNode }) {
	return (
		<div className="flex min-w-0 flex-col gap-1.5">
			<span className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">{label}</span>
			<span className="truncate text-sm font-bold">{value}</span>
			{hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
		</div>
	);
}
