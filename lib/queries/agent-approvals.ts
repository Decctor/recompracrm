import type { TGetActionApprovalsInput, TGetActionApprovalsOutput } from "@/app/api/action-approvals/route";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";

export type TAgentApproval = NonNullable<TGetActionApprovalsOutput["data"]["default"]>[number];
export type TAgentApprovalFilters = Pick<TGetActionApprovalsInput, "tipo" | "page" | "search"> & { history: boolean };

export const agentApprovalsKey = (orgId: string) => ["agent-approvals", orgId] as const;

async function fetchPendingCount() {
	const params = new URLSearchParams({ scope: "AGENT_COUNT" });
	const { data } = await axios.get<TGetActionApprovalsOutput>(`/api/action-approvals?${params}`);
	if (data.data.total == null) throw new Error("Contagem de solicitações indisponível.");
	return data.data.total;
}

export function usePendingAgentCount(orgId: string) {
	const queryKey = [...agentApprovalsKey(orgId), "count"];
	return { ...useQuery({ queryKey, queryFn: fetchPendingCount, staleTime: 15000, refetchInterval: 60000 }), queryKey };
}

async function fetchAgentApprovals({ history, tipo, search, page }: TAgentApprovalFilters) {
	const params = new URLSearchParams({ agents: "true", scope: history ? "HISTORY" : "QUEUE", page: String(page) });
	if (tipo) params.set("tipo", tipo);
	if (search) params.set("search", search);
	const { data } = await axios.get<TGetActionApprovalsOutput>(`/api/action-approvals?${params}`);
	if (!data.data.default) throw new Error("Fila de aprovações indisponível.");
	return { requests: data.data.default, hasMore: data.data.hasMore };
}

export function useAgentApprovals(orgId: string, filters: TAgentApprovalFilters) {
	const queryKey = [...agentApprovalsKey(orgId), "list", filters];
	return {
		...useQuery({ queryKey, queryFn: () => fetchAgentApprovals(filters), refetchInterval: filters.history ? 30000 : 15000 }),
		queryKey,
	};
}
