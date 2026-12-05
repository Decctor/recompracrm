import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/errors";
import { updateAiAgent } from "@/lib/mutations/ai-agents";
import { AI_AGENT_QUERY_KEY, useOrganizationAiAgent } from "@/lib/queries/ai-agents";
import { type TUseInternalAiAgentState, useInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Filter, MessageSquareText, RotateCcw, Save, Search, SlidersHorizontal, UserRoundCheck, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import AgentConfigSection from "./AgentConfigSection";
import FollowUpsBlock from "./Blocks/FollowUpsBlock";
import GeneralBlock from "./Blocks/GeneralBlock";
import HandoffBlock from "./Blocks/HandoffBlock";
import InstructionsBlock from "./Blocks/InstructionsBlock";
import KnowledgeBlock from "./Blocks/KnowledgeBlock";
import ModelBlock from "./Blocks/ModelBlock";
import ScopeBlock from "./Blocks/ScopeBlock";
import ToolsBlock from "./Blocks/ToolsBlock";
import TriageBlock from "./Blocks/TriageBlock";

type TAgentState = TUseInternalAiAgentState["state"];

const SCOPE_SUMMARY: Record<TAgentState["agente"]["escopo"]["tipo"], string> = {
	TODOS: "Todos os clientes",
	INCLUIR: "Só os clientes selecionados",
	EXCLUIR: "Todos, menos os clientes selecionados",
};

const DISTRIBUTION_SUMMARY: Record<TAgentState["agente"]["capacidades"]["transferencia"]["distribuicao"], string> = {
	MENOS_ABERTOS: "quem tem menos conversas abertas",
	RODIZIO: "rodízio",
};

function plural(count: number, singular: string, pluralForm: string) {
	return `${count} ${count === 1 ? singular : pluralForm}`;
}

function summarizeInstructions(instrucoes: string) {
	const firstLine = instrucoes.trim().split("\n")[0]?.trim();
	if (!firstLine) return "Sem instruções: o agente segue só o padrão da plataforma.";
	return firstLine.length > 90 ? `${firstLine.slice(0, 90)}…` : firstLine;
}

function summarizeHandoff(capacidades: TAgentState["agente"]["capacidades"]) {
	if (capacidades.ferramentas["atendimento.transferir_para_humano"]?.habilitada !== true)
		return "Transferência desligada: o agente não passa conversas.";
	const { transferencia } = capacidades;
	const parts = [`Divide por ${DISTRIBUTION_SUMMARY[transferencia.distribuicao]}`];
	if (transferencia.usuarioIdsExcluidos.length > 0)
		parts.push(`${plural(transferencia.usuarioIdsExcluidos.length, "pessoa", "pessoas")} fora da lista`);
	if (transferencia.regras.length > 0) parts.push(plural(transferencia.regras.length, "regra por assunto", "regras por assunto"));
	return parts.join(" · ");
}

type AgentConfigFormProps = {
	/** `empresa.editar`: sem ela a página é de leitura e o salvar não aparece. */
	canEdit: boolean;
	/** Admin da plataforma: escolhe o modelo (a lista mostra preço por token). */
	canChooseModel: boolean;
};

/**
 * Formulário do agente. Registro singleton por organização, então é uma tela de edição direta
 * — não o par New/Control de modais usado nas entidades de lista.
 *
 * O estado e o nome ficam sempre à vista; o resto vem em seções recolhidas, cada uma com o que
 * está valendo numa linha. Um único salvar para tudo, preso ao rodapé enquanto houver mudança.
 */
export default function AgentConfigForm({ canEdit, canChooseModel }: AgentConfigFormProps) {
	const queryClient = useQueryClient();
	const { data, isLoading, isError, error } = useOrganizationAiAgent();
	const {
		state,
		updateAgent,
		updateModelConfig,
		updateLimits,
		updateAttendanceSettings,
		updateFollowUpSettings,
		updateTriageSettings,
		updateHandoffSettings,
		updateScope,
		updatePrices,
		updateQuotes,
		updateStock,
		toggleTool,
		addKnowledgeBlock,
		updateKnowledgeBlock,
		removeKnowledgeBlock,
		redefineState,
	} = useInternalAiAgentState();

	// Fotografia do que está salvo, para saber se há mudança pendente. Tirada do estado já
	// hidratado (no render seguinte ao `redefineState`), não do payload, para comparar igual com igual.
	const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
	const hydratingRef = useRef(false);

	// Hidrata o formulário quando o agente chega (o GET o provisiona no primeiro acesso).
	useEffect(() => {
		if (!data) return;
		hydratingRef.current = true;
		redefineState({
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
			})),
		});
	}, [data, redefineState]);

	useEffect(() => {
		if (!hydratingRef.current) return;
		hydratingRef.current = false;
		setSavedSnapshot(JSON.stringify(state));
	}, [state]);

	const isDirty = savedSnapshot !== null && savedSnapshot !== JSON.stringify(state);

	const { mutate, isPending } = useMutation({
		mutationKey: ["update-ai-agent"],
		mutationFn: updateAiAgent,
		onSuccess: (response) => {
			toast.success(response.message);
			queryClient.invalidateQueries({ queryKey: AI_AGENT_QUERY_KEY });
		},
		onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
	});

	if (isLoading) return <LoadingComponent />;
	if (isError) return <ErrorComponent msg={getErrorMessage(error)} />;
	if (!data) return <ErrorComponent msg="Não foi possível carregar a configuração do agente." />;

	const { capacidades, escopo } = state.agente;
	const enabledTools = Object.values(capacidades.ferramentas).filter((tool) => tool?.habilitada === true).length;
	const activeKnowledge = state.conhecimento.filter((bloco) => !bloco.deletar && bloco.ativo).length;

	return (
		<div className="flex w-full flex-col gap-3">
			{!canEdit ? <p className="text-xs text-muted-foreground">Você pode ver a configuração, mas só quem edita a empresa pode alterá-la.</p> : null}

			{/* `fieldset` desliga todos os campos de uma vez para quem não edita; os gatilhos das
			    seções ficam fora dele para que dê para abrir e ler. */}
			<fieldset disabled={!canEdit} className="flex w-full min-w-0 flex-col gap-3">
				<GeneralBlock state={state} updateAgent={updateAgent} />
			</fieldset>

			<AgentConfigSection
				id="personalidade"
				icon={MessageSquareText}
				tone="primary"
				title="Personalidade e regras"
				summary={summarizeInstructions(state.agente.instrucoes)}
			>
				<fieldset disabled={!canEdit} className="min-w-0">
					<InstructionsBlock state={state} updateAgent={updateAgent} />
				</fieldset>
			</AgentConfigSection>

			<AgentConfigSection
				id="consultas"
				icon={Search}
				tone="info"
				title="O que o agente pode fazer"
				summary={enabledTools > 0 ? `${plural(enabledTools, "recurso ligado", "recursos ligados")}` : "Nenhum recurso ligado: o agente só conversa."}
			>
				<fieldset disabled={!canEdit} className="min-w-0">
					<ToolsBlock
						state={state}
						diagnosticoComercial={data.diagnosticoComercial}
						toggleTool={toggleTool}
						updateLimits={updateLimits}
						updateAttendanceSettings={updateAttendanceSettings}
						updatePrices={updatePrices}
						updateQuotes={updateQuotes}
						updateStock={updateStock}
					/>
				</fieldset>
			</AgentConfigSection>

			<AgentConfigSection
				id="transferencia"
				icon={UserRoundCheck}
				tone="warning"
				title="Para quem o agente transfere"
				summary={summarizeHandoff(capacidades)}
			>
				<fieldset disabled={!canEdit} className="min-w-0">
					<HandoffBlock state={state} updateHandoffSettings={updateHandoffSettings} />
				</fieldset>
			</AgentConfigSection>

			<AgentConfigSection
				id="publico"
				icon={Users}
				tone="success"
				title="Quem o agente atende"
				summary={escopo.tipo === "TODOS" ? SCOPE_SUMMARY.TODOS : `${SCOPE_SUMMARY[escopo.tipo]} (${escopo.clienteIds.length})`}
			>
				<fieldset disabled={!canEdit} className="min-w-0">
					<ScopeBlock state={state} updateScope={updateScope} />
				</fieldset>
			</AgentConfigSection>

			<AgentConfigSection
				id="conhecimento"
				icon={BookOpen}
				tone="primary"
				title="Base de conhecimento"
				summary={
					activeKnowledge > 0
						? plural(activeKnowledge, "bloco ativo", "blocos ativos")
						: "Nenhum bloco: horários, políticas e dúvidas frequentes entram aqui."
				}
			>
				<fieldset disabled={!canEdit} className="min-w-0">
					<KnowledgeBlock
						state={state}
						addKnowledgeBlock={addKnowledgeBlock}
						updateKnowledgeBlock={updateKnowledgeBlock}
						removeKnowledgeBlock={removeKnowledgeBlock}
					/>
				</fieldset>
			</AgentConfigSection>

			<AgentConfigSection
				id="retomadas"
				icon={RotateCcw}
				tone="success"
				title="Retomadas"
				summary={capacidades.retomadas.habilitadas ? "Ligadas: o agente lembra o cliente que sumiu." : "Desligadas"}
			>
				<fieldset disabled={!canEdit} className="min-w-0">
					<FollowUpsBlock state={state} updateFollowUpSettings={updateFollowUpSettings} />
				</fieldset>
			</AgentConfigSection>

			<AgentConfigSection
				id="triagem"
				icon={Filter}
				tone="info"
				title="Triagem"
				summary={capacidades.triagem.habilitada ? "Ligada: mensagens simples e reclamações são filtradas antes do agente." : "Desligada"}
			>
				<fieldset disabled={!canEdit} className="min-w-0">
					<TriageBlock state={state} updateTriageSettings={updateTriageSettings} />
				</fieldset>
			</AgentConfigSection>

			<AgentConfigSection
				id="avancado"
				icon={SlidersHorizontal}
				tone="neutral"
				title="Avançado"
				summary={`Criatividade ${(state.agente.modeloConfig.temperatura ?? 1).toFixed(1).replace(".", ",")}`}
			>
				<fieldset disabled={!canEdit} className="min-w-0">
					<ModelBlock state={state} updateModelConfig={updateModelConfig} canChooseModel={canChooseModel} />
				</fieldset>
			</AgentConfigSection>

			{canEdit ? (
				<div className="sticky bottom-0 z-10 -mx-1 flex w-[calc(100%+0.5rem)] items-center justify-end gap-3 border-t border-border bg-background/95 px-1 py-3 backdrop-blur">
					{isDirty ? <span className="text-xs text-muted-foreground">Alterações não salvas</span> : null}
					<Button size="sm" className="flex items-center gap-2" disabled={isPending || !isDirty} onClick={() => mutate(state)}>
						<Save className="h-4 w-4" />
						{isPending ? "SALVANDO..." : "SALVAR ALTERAÇÕES"}
					</Button>
				</div>
			) : null}
		</div>
	);
}
