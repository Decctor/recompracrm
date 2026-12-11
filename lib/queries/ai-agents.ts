import type { TGetAiAgentHandoffRecipientsOutput } from "@/app/api/ai-agents/handoff-recipients/route";
import type { TGetAiAgentKnowledgeGapsOutput } from "@/app/api/ai-agents/knowledge-gaps/route";
import type { TGetAiAgentModelsOutput } from "@/app/api/ai-agents/models/route";
import type { TGetAiAgentOutput } from "@/app/api/ai-agents/route";
import type { TGetPlaygroundOutput } from "@/app/api/ai-agents/playground/route";
import type { TGetAiAgentRunsOutput } from "@/app/api/ai-agents/runs/route";
import type { TGetAiAgentSpendOutput } from "@/app/api/ai-agents/spend/route";
import type { TAiAgentRunTriggerEnum, TAiAgentRunStatusEnum } from "@/schemas/enums";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";

// ============================================================================
// AGENTE
// ============================================================================

async function fetchOrganizationAiAgent() {
	const { data } = await axios.get<TGetAiAgentOutput>("/api/ai-agents");
	return data.data;
}

export const AI_AGENT_QUERY_KEY = ["ai-agent"] as const;

/** O GET provisiona o agente no primeiro acesso — não existe estado "sem agente" na UI. */
export function useOrganizationAiAgent({ enabled = true }: { enabled?: boolean } = {}) {
	return {
		...useQuery({ queryKey: AI_AGENT_QUERY_KEY, queryFn: fetchOrganizationAiAgent, enabled }),
		queryKey: AI_AGENT_QUERY_KEY,
	};
}

// ============================================================================
// EQUIPE (para quem o agente transfere)
// ============================================================================

async function fetchAiAgentHandoffRecipients() {
	const { data } = await axios.get<TGetAiAgentHandoffRecipientsOutput>("/api/ai-agents/handoff-recipients");
	return data.data.usuarios;
}

export const AI_AGENT_HANDOFF_RECIPIENTS_QUERY_KEY = ["ai-agent-handoff-recipients"] as const;

export function useAiAgentHandoffRecipients({ enabled = true }: { enabled?: boolean } = {}) {
	return {
		...useQuery({ queryKey: AI_AGENT_HANDOFF_RECIPIENTS_QUERY_KEY, queryFn: fetchAiAgentHandoffRecipients, enabled }),
		queryKey: AI_AGENT_HANDOFF_RECIPIENTS_QUERY_KEY,
	};
}

// ============================================================================
// O QUE FALTA ELE SABER
// ============================================================================

async function fetchAiAgentKnowledgeGaps() {
	const { data } = await axios.get<TGetAiAgentKnowledgeGapsOutput>("/api/ai-agents/knowledge-gaps");
	return data.data;
}

export const AI_AGENT_KNOWLEDGE_GAPS_QUERY_KEY = ["ai-agent-knowledge-gaps"] as const;

/** Assuntos que o agente passou para a equipe por não saber. Muda devagar: cache de alguns minutos. */
export function useAiAgentKnowledgeGaps({ enabled = true }: { enabled?: boolean } = {}) {
	return {
		...useQuery({ queryKey: AI_AGENT_KNOWLEDGE_GAPS_QUERY_KEY, queryFn: fetchAiAgentKnowledgeGaps, enabled, staleTime: 1000 * 60 * 5 }),
		queryKey: AI_AGENT_KNOWLEDGE_GAPS_QUERY_KEY,
	};
}

// ============================================================================
// MODELOS
// ============================================================================

async function fetchAiAgentModels() {
	const { data } = await axios.get<TGetAiAgentModelsOutput>("/api/ai-agents/models");
	return data.data;
}

export const AI_AGENT_MODELS_QUERY_KEY = ["ai-agent-models"] as const;

/** Catálogo curado + preços correntes do AI Gateway. Muda pouco: cache longo. */
export function useAiAgentModels({ enabled = true }: { enabled?: boolean } = {}) {
	return {
		...useQuery({ queryKey: AI_AGENT_MODELS_QUERY_KEY, queryFn: fetchAiAgentModels, enabled, staleTime: 1000 * 60 * 60 }),
		queryKey: AI_AGENT_MODELS_QUERY_KEY,
	};
}

// ============================================================================
// EXECUÇÕES
// ============================================================================

export type TAiAgentRunsFilters = {
	page: number;
	trigger: TAiAgentRunTriggerEnum | null;
	status: TAiAgentRunStatusEnum | null;
	/** Histórico por atendimento: só as runs deste chat. */
	chatId?: string | null;
};

async function fetchAiAgentRuns(filters: TAiAgentRunsFilters) {
	const searchParams = new URLSearchParams();
	searchParams.set("page", String(filters.page));
	if (filters.trigger) searchParams.set("trigger", filters.trigger);
	if (filters.status) searchParams.set("status", filters.status);
	if (filters.chatId) searchParams.set("chatId", filters.chatId);

	const { data } = await axios.get<TGetAiAgentRunsOutput>(`/api/ai-agents/runs?${searchParams.toString()}`);
	const result = data.data.default;
	if (!result) throw new Error("Não foi possível carregar as execuções do agente.");
	return result;
}

export const AI_AGENT_RUNS_QUERY_KEY_ROOT = "ai-agent-runs";

export function getAiAgentRunsQueryKey(filters: TAiAgentRunsFilters) {
	return [AI_AGENT_RUNS_QUERY_KEY_ROOT, filters.page, filters.trigger, filters.status, filters.chatId ?? null] as const;
}

export function useAiAgentRuns({ filters, enabled = true, staleTime }: { filters: TAiAgentRunsFilters; enabled?: boolean; staleTime?: number }) {
	const queryKey = getAiAgentRunsQueryKey(filters);
	return {
		...useQuery({ queryKey, queryFn: () => fetchAiAgentRuns(filters), enabled, staleTime }),
		queryKey,
	};
}

async function fetchAiAgentRunById(runId: string) {
	const { data } = await axios.get<TGetAiAgentRunsOutput>(`/api/ai-agents/runs?id=${runId}`);
	const result = data.data.byId;
	if (!result) throw new Error("Execução não encontrada.");
	return result;
}

export function useAiAgentRunById({ runId, enabled = true }: { runId: string | null; enabled?: boolean }) {
	const queryKey = ["ai-agent-run-by-id", runId] as const;
	return {
		...useQuery({ queryKey, queryFn: () => fetchAiAgentRunById(runId as string), enabled: enabled && !!runId }),
		queryKey,
	};
}

// ============================================================================
// GASTO
// ============================================================================

async function fetchAiAgentSpend() {
	const { data } = await axios.get<TGetAiAgentSpendOutput>("/api/ai-agents/spend");
	return data.data;
}

export const AI_AGENT_SPEND_QUERY_KEY = ["ai-agent-spend"] as const;

/** Gasto estimado do mês e limite. Muda a cada run; a lista de execuções o invalida ao recarregar. */
export function useAiAgentSpend({ enabled = true }: { enabled?: boolean } = {}) {
	return {
		...useQuery({ queryKey: AI_AGENT_SPEND_QUERY_KEY, queryFn: fetchAiAgentSpend, enabled, staleTime: 1000 * 60 }),
		queryKey: AI_AGENT_SPEND_QUERY_KEY,
	};
}

// ============================================================================
// PLAYGROUND
// ============================================================================

async function fetchPlaygroundState() {
	const { data } = await axios.get<TGetPlaygroundOutput>("/api/ai-agents/playground");
	return data.data;
}

export const AI_AGENT_PLAYGROUND_QUERY_KEY = ["ai-agent-playground"] as const;

/**
 * Enquanto uma execução está aberta a UI faz polling: o turno roda dentro do POST da
 * mensagem, mas o polling cobre recarga de página e abas simultâneas.
 */
export function usePlaygroundState({ enabled = true }: { enabled?: boolean } = {}) {
	return {
		...useQuery({
			queryKey: AI_AGENT_PLAYGROUND_QUERY_KEY,
			queryFn: fetchPlaygroundState,
			enabled,
			refetchInterval: (query) => (query.state.data?.estado?.execucaoAtiva ? 1500 : false),
		}),
		queryKey: AI_AGENT_PLAYGROUND_QUERY_KEY,
	};
}
