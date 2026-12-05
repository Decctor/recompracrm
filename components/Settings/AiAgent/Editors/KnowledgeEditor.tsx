"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { KNOWLEDGE_SUBJECTS, KNOWLEDGE_SUBJECT_GROUPS } from "@/lib/ai/agent/knowledge-subjects";
import { cn } from "@/lib/utils";
import type { TUpdateAiAgentKnowledge } from "@/schemas/ai-agents";
import { AiKnowledgeSubjectEnum, type TAiKnowledgeSubjectEnum } from "@/schemas/enums";
import type { TUseInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import { ChevronDown, Plus } from "lucide-react";
import { useState } from "react";
import { AgentEditDialog, AgentIconTile, AgentSection, type TAgentEditDialogControls } from "../design/agent-ui";
import { BookIcon } from "../design/icons";
import { KNOWLEDGE_SUBJECT_ICONS, resolveShownKnowledgeSubject } from "../design/knowledge-subject-icons";
import { plural } from "./summaries";

/** Valor do seletor para "o sistema escolhe": o tema fica para o Jev classificar ao salvar. */
const AUTO_SUBJECT = "AUTO";

const SUBJECTS_BY_GROUP = KNOWLEDGE_SUBJECT_GROUPS.map((grupo) => ({
	grupo,
	assuntos: AiKnowledgeSubjectEnum.options.filter((assunto) => KNOWLEDGE_SUBJECTS[assunto].grupo === grupo),
}));

/**
 * "O que ele sabe": blocos de texto injetados no prompt. Um assunto desligado continua salvo, mas
 * sai do contexto — é o caminho para promoções sazonais e políticas temporárias.
 *
 * O ícone de cada assunto vem do tema (`assunto`), que o sistema identifica ao salvar; enquanto
 * não há um, a lista mostra um palpite pelo título.
 */
export function KnowledgeEditor({
	agent,
	controls,
	initialOpenIndex = null,
}: {
	agent: TUseInternalAiAgentState;
	controls: TAgentEditDialogControls;
	/** Abre um assunto ao montar: o que a sugestão "ensinar" acabou de criar. */
	initialOpenIndex?: number | null;
}) {
	const { state, addKnowledgeBlock, updateKnowledgeBlock, removeKnowledgeBlock } = agent;
	// Assuntos marcados para remoção seguem no estado (para o backend apagá-los), mas somem daqui.
	const visible = state.conhecimento.map((block, index) => ({ block, index })).filter(({ block }) => !block.deletar);
	const activeCount = visible.filter(({ block }) => block.ativo).length;
	const [openIndex, setOpenIndex] = useState<number | null>(initialOpenIndex);

	function addSubject() {
		addKnowledgeBlock();
		// O novo assunto entra no fim do array: abre-o para escrever.
		setOpenIndex(state.conhecimento.length);
	}

	return (
		<AgentEditDialog
			icon={BookIcon}
			tone="gold"
			title="O que o agente sabe"
			description="Assuntos que ele trata como verdade sobre a loja. Escreva como explicaria a um funcionário novo, um assunto por vez."
			{...controls}
		>
			<AgentSection label="ASSUNTOS" aside={visible.length > 0 ? plural(activeCount, "ligado", "ligados") : undefined}>
				{visible.length === 0 ? (
					<div className="flex flex-col items-center gap-1 rounded-[10px] border border-dashed border-border px-4 py-8 text-center">
						<span className="text-sm font-medium">Nenhum assunto ainda</span>
						<span className="text-xs text-muted-foreground">
							Horário, formas de pagamento, entrega, trocas. Sem isso, ele só sabe o que está nas instruções e no seu sistema.
						</span>
					</div>
				) : (
					<div className="flex flex-col divide-y divide-border rounded-[10px] border border-border">
						{visible.map(({ block, index }) => {
							// Quem só lê vê tudo aberto: o botão de expandir fica travado junto com o resto.
							const open = !controls.canEdit || openIndex === index;
							const contentId = `assunto-${index}`;
							return (
								<div key={block.id ?? `novo-${index}`} className="flex flex-col">
									<div className="flex items-center gap-3 px-4 py-3">
										<AgentIconTile icon={KNOWLEDGE_SUBJECT_ICONS[resolveShownKnowledgeSubject(block)]} tone="gold" size="sm" off={!block.ativo} />
										<button
											type="button"
											aria-expanded={open}
											aria-controls={contentId}
											onClick={() => setOpenIndex(open ? null : index)}
											className="flex min-w-0 grow items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
										>
											<span className="flex min-w-0 grow flex-col">
												<span className={cn("truncate text-sm font-bold tracking-tight", !block.ativo && "text-muted-foreground")}>
													{block.titulo || "Assunto sem título"}
												</span>
												<span className="truncate text-xs text-muted-foreground">{block.ativo ? block.conteudo || "Sem texto ainda." : "Desligado"}</span>
											</span>
											<ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
										</button>
										<Switch
											checked={block.ativo}
											onCheckedChange={(ativo) => updateKnowledgeBlock(index, { ativo })}
											aria-label={`${block.titulo || "Assunto"}: ${block.ativo ? "ligado" : "desligado"}`}
										/>
									</div>
									{open ? (
										<div id={contentId} className="flex flex-col gap-3 bg-muted/30 px-4 py-4">
											<label className="flex flex-col gap-1.5">
												<span className="text-[10px] font-bold tracking-wide text-muted-foreground">TÍTULO</span>
												<Input
													value={block.titulo}
													onChange={(event) => updateKnowledgeBlock(index, { titulo: event.target.value })}
													placeholder="Ex.: Horário de funcionamento"
												/>
											</label>
											<label className="flex flex-col gap-1.5">
												<span className="text-[10px] font-bold tracking-wide text-muted-foreground">O QUE ELE DEVE SABER</span>
												<Textarea
													value={block.conteudo}
													onChange={(event) => updateKnowledgeBlock(index, { conteudo: event.target.value })}
													placeholder="Ex.: Seg a sex, 8h às 19h. Sáb, 8h às 17h. Dom e feriados, 9h às 13h."
													rows={5}
												/>
												<span className="text-xs text-muted-foreground">Ele usa isso quando o cliente pergunta sobre o assunto.</span>
											</label>
											<SubjectPicker block={block} onChange={(assunto) => updateKnowledgeBlock(index, assunto)} />
											<Button
												type="button"
												variant="ghost"
												size="sm"
												className="w-fit text-destructive hover:text-destructive"
												onClick={() => {
													removeKnowledgeBlock(index);
													setOpenIndex(null);
												}}
											>
												REMOVER
											</Button>
										</div>
									) : null}
								</div>
							);
						})}
					</div>
				)}
				<Button type="button" variant="outline" size="sm" className="w-fit" onClick={addSubject}>
					<Plus className="size-4" />
					NOVO ASSUNTO
				</Button>
			</AgentSection>
		</AgentEditDialog>
	);
}

/**
 * Tema do assunto: dá o ícone e é o que a página compara com as conversas passadas à equipe. Por
 * padrão o sistema identifica ao salvar; escolher um tema aqui fixa a escolha da loja.
 */
function SubjectPicker({
	block,
	onChange,
}: {
	block: TUpdateAiAgentKnowledge;
	onChange: (assunto: Pick<TUpdateAiAgentKnowledge, "assunto" | "assuntoOrigem">) => void;
}) {
	const manual = block.assuntoOrigem === "MANUAL" && block.assunto ? block.assunto : null;
	const detected = block.assuntoOrigem === "IA" ? (block.assunto ?? null) : null;

	function describe(option: string | null) {
		const parsed = AiKnowledgeSubjectEnum.safeParse(option);
		if (parsed.success) return <SubjectOption assunto={parsed.data} />;
		return detected ? (
			<span className="flex min-w-0 items-center gap-2">
				<SubjectOption assunto={detected} />
				<span className="shrink-0 text-muted-foreground">· automático</span>
			</span>
		) : (
			<span className="flex min-w-0 items-center gap-2 text-muted-foreground">
				<BookIcon size={16} className="shrink-0" />
				<span className="truncate">Automático, ao salvar</span>
			</span>
		);
	}

	return (
		<div className="flex flex-col gap-1.5">
			<span className="text-[10px] font-bold tracking-wide text-muted-foreground">TEMA</span>
			<Select
				value={manual ?? AUTO_SUBJECT}
				onValueChange={(next) => {
					const parsed = AiKnowledgeSubjectEnum.safeParse(next);
					onChange(parsed.success ? { assunto: parsed.data, assuntoOrigem: "MANUAL" } : { assunto: null, assuntoOrigem: null });
				}}
			>
				<SelectTrigger aria-label="Tema do assunto" className="w-full bg-card sm:w-80">
					<SelectValue>{(current: string | null) => describe(current)}</SelectValue>
				</SelectTrigger>
				<SelectContent align="start" alignItemWithTrigger={false}>
					<SelectItem value={AUTO_SUBJECT}>Automático: o sistema identifica ao salvar</SelectItem>
					<SelectSeparator />
					{SUBJECTS_BY_GROUP.map(({ grupo, assuntos }) => (
						<SelectGroup key={grupo}>
							<SelectLabel>{grupo}</SelectLabel>
							{assuntos.map((assunto) => (
								<SelectItem key={assunto} value={assunto}>
									<SubjectOption assunto={assunto} />
								</SelectItem>
							))}
						</SelectGroup>
					))}
				</SelectContent>
			</Select>
			<span className="text-xs text-muted-foreground">Define o ícone e ajuda a página a apontar o que ele ainda não sabe.</span>
		</div>
	);
}

function SubjectOption({ assunto }: { assunto: TAiKnowledgeSubjectEnum }) {
	const Icon = KNOWLEDGE_SUBJECT_ICONS[assunto];
	return (
		<span className="flex min-w-0 items-center gap-2">
			<Icon size={16} className="shrink-0 text-warning" />
			<span className="truncate">{KNOWLEDGE_SUBJECTS[assunto].label}</span>
		</span>
	);
}
