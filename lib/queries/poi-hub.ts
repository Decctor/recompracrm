import type { TGetPoiHubClientOutput } from "@/app/api/point-of-interaction/hub/client/route";
import type { TGetPoiHubHistoryOutput } from "@/app/api/point-of-interaction/hub/history/route";
import type { TGetPoiHubSummaryOutput } from "@/app/api/point-of-interaction/hub/summary/route";
import type { TPoiHubEventKindEnum } from "@/schemas/enums";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { useCallback, useState } from "react";

async function fetchPoiHubSummary({ todayAfter, todayBefore }: { todayAfter: Date; todayBefore: Date }) {
	const searchParams = new URLSearchParams();
	searchParams.set("todayAfter", todayAfter.toISOString());
	searchParams.set("todayBefore", todayBefore.toISOString());
	const { data } = await axios.get<TGetPoiHubSummaryOutput>(`/api/point-of-interaction/hub/summary?${searchParams.toString()}`);
	return data.data;
}

/** Atalhos de configuração e operadores do hub. `todayAfter`/`todayBefore` vêm de useDayKey + resolveTodayRange. */
export function usePoiHubSummary({ todayAfter, todayBefore }: { todayAfter: Date; todayBefore: Date }) {
	const queryKey = ["poi-hub-summary", todayAfter.toISOString(), todayBefore.toISOString()];
	return {
		...useQuery({ queryKey, queryFn: () => fetchPoiHubSummary({ todayAfter, todayBefore }) }),
		queryKey,
	};
}

async function fetchPoiHubClient(clientId: string) {
	const { data } = await axios.get<TGetPoiHubClientOutput>(`/api/point-of-interaction/hub/client?clientId=${encodeURIComponent(clientId)}`);
	return data.data;
}

export function usePoiHubClientById({ clientId }: { clientId: string | null }) {
	const queryKey = ["poi-hub-client-by-id", clientId];
	return {
		...useQuery({ queryKey, queryFn: () => fetchPoiHubClient(clientId as string), enabled: !!clientId }),
		queryKey,
	};
}

export type TPoiHubHistoryParams = {
	periodAfter: Date;
	periodBefore: Date;
	kinds: TPoiHubEventKindEnum[];
	operatorIds: string[];
};

async function fetchPoiHubHistory(params: TPoiHubHistoryParams) {
	const searchParams = new URLSearchParams();
	searchParams.set("periodAfter", params.periodAfter.toISOString());
	searchParams.set("periodBefore", params.periodBefore.toISOString());
	if (params.kinds.length > 0) searchParams.set("kinds", params.kinds.join(","));
	if (params.operatorIds.length > 0) searchParams.set("operatorIds", params.operatorIds.join(","));
	const { data } = await axios.get<TGetPoiHubHistoryOutput>(`/api/point-of-interaction/hub/history?${searchParams.toString()}`);
	return data.data;
}

/**
 * Histórico do hub. Os filtros mudam por clique (sem digitação), então não há debounce: cada
 * mudança é uma consulta. Quem chama mantém o período em dia (a página fica aberta o dia todo).
 */
export function usePoiHubHistory({ initialParams, enabled = true }: { initialParams: TPoiHubHistoryParams; enabled?: boolean }) {
	const [params, setParams] = useState<TPoiHubHistoryParams>(initialParams);
	const updateParams = useCallback((next: Partial<TPoiHubHistoryParams>) => setParams((prev) => ({ ...prev, ...next })), []);
	const queryKey = ["poi-hub-history", params.periodAfter.toISOString(), params.periodBefore.toISOString(), params.kinds.join(","), params.operatorIds.join(",")];
	return {
		...useQuery({ queryKey, queryFn: () => fetchPoiHubHistory(params), enabled }),
		queryKey,
		params,
		updateParams,
	};
}
