import type { TGetCampaignConversionsInput, TGetCampaignConversionsOutput } from "@/app/api/campaigns/conversions/route";
import type { TGetCampaignDispatchesInput, TGetCampaignDispatchesOutput } from "@/app/api/campaigns/dispatches/route";
import type { TGetCampaignNextDispatchOutput } from "@/app/api/campaigns/dispatches/next/route";
import type { TGetCampaignDispatchRecipientsInput, TGetCampaignDispatchRecipientsOutput } from "@/app/api/campaigns/dispatches/recipients/route";
import type { TGetCampaignInteractionsInput, TGetCampaignInteractionsOutput } from "@/app/api/campaigns/interactions/route";
import type { TGetCampaignsInput, TGetCampaignsOutput } from "@/app/api/campaigns/route";
import type { TGetCampaignStatsInput, TGetCampaignStatsOutput } from "@/app/api/campaigns/stats/by-campaign/route";
import type { TGetStatsBySegmentationInput, TGetStatsBySegmentationOutput } from "@/app/api/campaigns/stats/by-segmentation/route";
import type { TGetConversionQualityInput, TGetConversionQualityOutput } from "@/app/api/campaigns/stats/conversion-quality/route";
import type { TGetCampaignFunnelInput, TGetCampaignFunnelOutput } from "@/app/api/campaigns/stats/funnel/route";
import type { TGetCampaignGraphInput, TGetCampaignGraphOutput } from "@/app/api/campaigns/stats/graph/route";
import type { TGetCampaignStatsOverallInput, TGetCampaignStatsOverallOutput } from "@/app/api/campaigns/stats/overall/route";
import type { TGetCampaignSurveyResultsOutput } from "@/app/api/campaigns/surveys/results/route";
import type { TGetCampaignRankingInput, TGetCampaignRankingOutput } from "@/app/api/campaigns/stats/ranking/route";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import axios, { isAxiosError } from "axios";
import { useState } from "react";
import { useDebounceMemo } from "../hooks/use-debounce";
import type { TPreviewSegmentationAudienceOutput } from "@/app/api/campaigns/utils/preview-segmentation-audience/route";
import { TPreviewWorstSalesDayOutput } from "@/app/api/campaigns/utils/preview-worst-sales-day/route";
import type { TPreviewAudienceInput, TPreviewAudienceOutput } from "@/app/api/campaigns/utils/preview-audience/route";

async function fetchCampaigns(input: Omit<TGetCampaignsInput, "id">) {
	try {
		const searchParams = new URLSearchParams();
		if (input.search) searchParams.set("search", input.search);
		if (input.triggerTypes && input.triggerTypes.length > 0) searchParams.set("triggerTypes", input.triggerTypes.join(","));
		if (typeof input.actionWhatsappOnly === "boolean") searchParams.set("actionWhatsappOnly", input.actionWhatsappOnly.toString());
		if (typeof input.cashbackGenerationOnly === "boolean") searchParams.set("cashbackGenerationOnly", input.cashbackGenerationOnly.toString());
		if (input.activeOnly) searchParams.set("activeOnly", input.activeOnly.toString());
		if (input.statsPeriodAfter) searchParams.set("statsPeriodAfter", input.statsPeriodAfter.toISOString());
		if (input.statsPeriodBefore) searchParams.set("statsPeriodBefore", input.statsPeriodBefore.toISOString());
		const { data } = await axios.get<TGetCampaignsOutput>(`/api/campaigns?${searchParams.toString()}`);
		if (!data.data.default) throw new Error("Campanhas não encontradas.");
		return data.data.default;
	} catch (error) {
		console.log("Error running fetchCampaigns", error);
		throw error;
	}
}

type UseCampaignsParams = {
	initialFilters: Omit<TGetCampaignsInput, "id">;
};
export function useCampaigns({ initialFilters }: UseCampaignsParams) {
	const [filters, setFilters] = useState<Omit<TGetCampaignsInput, "id">>(initialFilters);
	function updateFilters(newFilters: Partial<Omit<TGetCampaignsInput, "id">>) {
		setFilters((prevFilters) => ({ ...prevFilters, ...newFilters }));
	}
	const debouncedFilters = useDebounceMemo(filters, 500);
	return {
		...useQuery({
			queryKey: ["campaigns", debouncedFilters],
			queryFn: async () => await fetchCampaigns(debouncedFilters),
		}),
		queryKey: ["campaigns", debouncedFilters],
		filters,
		updateFilters,
	};
}

async function fetchCampaignById(id: string) {
	try {
		const { data } = await axios.get<TGetCampaignsOutput>(`/api/campaigns?id=${id}`);
		if (!data.data.byId) throw new Error("Campanha não encontrada.");
		return data.data.byId;
	} catch (error) {
		console.log("Error running fetchCampaignById", error);
		throw error;
	}
}

type UseCampaignByIdParams = {
	id: string;
	enabled?: boolean;
};
export function useCampaignById({ id }: UseCampaignByIdParams) {
	return {
		...useQuery({
			queryKey: ["campaign-by-id", id],
			queryFn: async () => await fetchCampaignById(id),
		}),
		queryKey: ["campaign-by-id", id],
	};
}

async function fetchCampaignInteractionsLogs(input: TGetCampaignInteractionsInput) {
	try {
		const searchParams = new URLSearchParams();
		if (input.page) searchParams.set("page", input.page.toString());
		if (input.pageSize) searchParams.set("pageSize", input.pageSize.toString());
		if (input.search) searchParams.set("search", input.search);
		if (input.status && input.status.length > 0) searchParams.set("status", input.status.join(","));
		if (input.orderByField) searchParams.set("orderByField", input.orderByField);
		if (input.orderByDirection) searchParams.set("orderByDirection", input.orderByDirection);
		if (input.campanhaId) searchParams.set("campanhaId", input.campanhaId);
		const { data } = await axios.get<TGetCampaignInteractionsOutput>(`/api/campaigns/interactions?${searchParams.toString()}`);
		return data.data;
	} catch (error) {
		console.log("Error running fetchCampaignInteractionsLogs", error);
		throw error;
	}
}

type UseCampaignInteractionsLogsParams = {
	initialFilters: TGetCampaignInteractionsInput;
};
export function useCampaignInteractionsLogs({ initialFilters }: UseCampaignInteractionsLogsParams) {
	const [filters, setFilters] = useState<TGetCampaignInteractionsInput>(initialFilters);
	function updateFilters(newFilters: Partial<TGetCampaignInteractionsInput>) {
		setFilters((prevFilters) => ({ ...prevFilters, ...newFilters }));
	}
	const debouncedFilters = useDebounceMemo(filters, 500);
	return {
		...useQuery({
			queryKey: ["campaign-interactions-logs", debouncedFilters],
			queryFn: async () => await fetchCampaignInteractionsLogs(debouncedFilters),
		}),
		queryKey: ["campaign-interactions-logs", debouncedFilters],
		filters,
		updateFilters,
	};
}

async function fetchCampaignStatsOverall(input: TGetCampaignStatsOverallInput) {
	try {
		const searchParams = new URLSearchParams();
		if (input.startDate) searchParams.set("startDate", input.startDate.toISOString());
		if (input.endDate) searchParams.set("endDate", input.endDate.toISOString());
		const { data } = await axios.get<TGetCampaignStatsOverallOutput>(`/api/campaigns/stats/overall?${searchParams.toString()}`);
		return data.data;
	} catch (error) {
		console.log("Error running fetchCampaignStatsOverall", error);
		throw error;
	}
}

export function useCampaignStatsOverall(input: TGetCampaignStatsOverallInput) {
	return useQuery({
		queryKey: ["campaign-stats-overall", input],
		queryFn: async () => await fetchCampaignStatsOverall(input),
	});
}

async function fetchCampaignGraph(input: TGetCampaignGraphInput & { campaignId?: string }) {
	try {
		const searchParams = new URLSearchParams();
		searchParams.set("graphType", input.graphType);
		if (input.startDate) searchParams.set("startDate", input.startDate.toISOString());
		if (input.endDate) searchParams.set("endDate", input.endDate.toISOString());
		if (input.comparingStartDate) searchParams.set("comparingStartDate", input.comparingStartDate.toISOString());
		if (input.comparingEndDate) searchParams.set("comparingEndDate", input.comparingEndDate.toISOString());
		if (input.campaignId) searchParams.set("campanhaId", input.campaignId);
		const { data } = await axios.get<TGetCampaignGraphOutput>(`/api/campaigns/stats/graph?${searchParams.toString()}`);
		return data.data;
	} catch (error) {
		console.log("Error running fetchCampaignGraph", error);
		throw error;
	}
}

export function useCampaignGraph(input: TGetCampaignGraphInput & { campaignId?: string }) {
	return useQuery({
		queryKey: ["campaign-graph", input],
		queryFn: async () => await fetchCampaignGraph(input),
	});
}

async function fetchCampaignRanking(input: TGetCampaignRankingInput) {
	try {
		const searchParams = new URLSearchParams();
		if (input.rankingBy) searchParams.set("rankingBy", input.rankingBy);
		if (input.startDate) searchParams.set("startDate", input.startDate.toISOString());
		if (input.endDate) searchParams.set("endDate", input.endDate.toISOString());
		if (input.comparingStartDate) searchParams.set("comparingStartDate", input.comparingStartDate.toISOString());
		if (input.comparingEndDate) searchParams.set("comparingEndDate", input.comparingEndDate.toISOString());
		const { data } = await axios.get<TGetCampaignRankingOutput>(`/api/campaigns/stats/ranking?${searchParams.toString()}`);
		return data.data;
	} catch (error) {
		console.log("Error running fetchCampaignRanking", error);
		throw error;
	}
}

export function useCampaignRanking(input: TGetCampaignRankingInput) {
	return useQuery({
		queryKey: ["campaign-ranking", input],
		queryFn: async () => await fetchCampaignRanking(input),
	});
}

async function fetchCampaignFunnel(input: TGetCampaignFunnelInput) {
	try {
		const searchParams = new URLSearchParams();
		if (input.startDate) searchParams.set("startDate", input.startDate.toISOString());
		if (input.endDate) searchParams.set("endDate", input.endDate.toISOString());
		const { data } = await axios.get<TGetCampaignFunnelOutput>(`/api/campaigns/stats/funnel?${searchParams.toString()}`);
		return data.data;
	} catch (error) {
		console.log("Error running fetchCampaignFunnel", error);
		throw error;
	}
}

export function useCampaignFunnel(input: TGetCampaignFunnelInput) {
	return useQuery({
		queryKey: ["campaign-funnel", input],
		queryFn: async () => await fetchCampaignFunnel(input),
	});
}

async function fetchStatsBySegmentation(input: TGetStatsBySegmentationInput) {
	try {
		const searchParams = new URLSearchParams();
		if (input.startDate) searchParams.set("startDate", input.startDate.toISOString());
		if (input.endDate) searchParams.set("endDate", input.endDate.toISOString());
		const { data } = await axios.get<TGetStatsBySegmentationOutput>(`/api/campaigns/stats/by-segmentation?${searchParams.toString()}`);
		return data.data;
	} catch (error) {
		console.log("Error running fetchStatsBySegmentation", error);
		throw error;
	}
}

export function useStatsBySegmentation(input: TGetStatsBySegmentationInput) {
	return useQuery({
		queryKey: ["campaign-stats-by-segmentation", input],
		queryFn: async () => await fetchStatsBySegmentation(input),
	});
}

async function fetchConversionQuality(input: TGetConversionQualityInput) {
	try {
		const searchParams = new URLSearchParams();
		if (input.startDate) searchParams.set("startDate", input.startDate.toISOString());
		if (input.endDate) searchParams.set("endDate", input.endDate.toISOString());
		if (input.campanhaId) searchParams.set("campanhaId", input.campanhaId);
		const { data } = await axios.get<TGetConversionQualityOutput>(`/api/campaigns/stats/conversion-quality?${searchParams.toString()}`);
		return data.data;
	} catch (error) {
		console.log("Error running fetchConversionQuality", error);
		throw error;
	}
}

export function useConversionQuality(input: TGetConversionQualityInput) {
	return useQuery({
		queryKey: ["campaign-conversion-quality", input],
		queryFn: async () => await fetchConversionQuality(input),
	});
}

async function fetchCampaignStats(input: TGetCampaignStatsInput) {
	try {
		const searchParams = new URLSearchParams();
		if (input.campaignId) searchParams.set("campaignId", input.campaignId);
		if (input.startDate) searchParams.set("startDate", input.startDate.toISOString());
		if (input.endDate) searchParams.set("endDate", input.endDate.toISOString());
		const { data } = await axios.get<TGetCampaignStatsOutput>(`/api/campaigns/stats/by-campaign?${searchParams.toString()}`);
		return data.data;
	} catch (error) {
		console.log("Error running fetchCampaignStats", error);
		throw error;
	}
}

export function useCampaignStats(input: TGetCampaignStatsInput) {
	return {
		...useQuery({
			queryKey: ["campaign-stats", input],
			queryFn: async () => await fetchCampaignStats(input),
		}),
		queryKey: ["campaign-stats", input] as const,
	};
}

async function fetchCampaignsConversions({ input }: { input: TGetCampaignConversionsInput }) {
	try {
		const searchParams = new URLSearchParams();
		if (input.campaignId) searchParams.set("campaignId", input.campaignId);
		if (input.page) searchParams.set("page", input.page.toString());
		if (input.pageSize) searchParams.set("pageSize", input.pageSize.toString());
		if (input.search) searchParams.set("search", input.search);
		if (input.types && input.types.length > 0) searchParams.set("types", input.types.join(","));
		if (input.benefits && input.benefits.length > 0) searchParams.set("benefits", input.benefits.join(","));
		if (input.periodAfter) searchParams.set("periodAfter", input.periodAfter.toISOString());
		if (input.periodBefore) searchParams.set("periodBefore", input.periodBefore.toISOString());
		const { data } = await axios.get<TGetCampaignConversionsOutput>(`/api/campaigns/conversions?${searchParams.toString()}`);
		return data.data;
	} catch (error) {
		console.log("Error running fetchCampaignsConversions", error);
		throw error;
	}
}

type UseCampaignConversionsParams = {
	initialFilters: TGetCampaignConversionsInput;
};
export function useCampaignsConversions({ initialFilters }: UseCampaignConversionsParams) {
	const [filters, setFilters] = useState<TGetCampaignConversionsInput>(initialFilters);
	function updateFilters(newFilters: Partial<TGetCampaignConversionsInput>) {
		setFilters((prev) => ({ ...prev, ...newFilters }));
	}

	const debouncedSearch = useDebounceMemo(
		{
			search: filters.search,
		},
		1200,
	);
	const finalFilters = { ...filters, ...debouncedSearch };
	return {
		...useQuery({
			queryKey: ["campaign-conversions", finalFilters],
			queryFn: async () => await fetchCampaignsConversions({ input: finalFilters }),
		}),
		queryKey: ["campaign-conversions", finalFilters] as const,
		filters,
		updateFilters,
	};
}

async function fetchCampaignUtilPreviewWorstSalesDay() {
	try {
		const { data } = await axios.get<TPreviewWorstSalesDayOutput>("/api/campaigns/utils/preview-worst-sales-day");
		return data.data;
	} catch (error) {
		console.log("Error running fetcCampaignUtilPreviewWorstSalesDay", error);
		throw error;
	}
}

export function useCampaignUtilPreviewWorstSalesDay() {
	return useQuery({
		queryKey: ["campaign-util-preview-worst-sales-day"],
		queryFn: async () => await fetchCampaignUtilPreviewWorstSalesDay(),
	});
}

async function fetchCampaignUtilPreviewSegmentationAudience() {
	try {
		const { data } = await axios.get<TPreviewSegmentationAudienceOutput>("/api/campaigns/utils/preview-segmentation-audience");
		return data.data;
	} catch (error) {
		console.log("Error running fetchCampaignUtilPreviewSegmentationAudience", error);
		throw error;
	}
}

export type TCampaignUtilPreviewSegmentationAudience = Awaited<ReturnType<typeof fetchCampaignUtilPreviewSegmentationAudience>>;

export function useCampaignUtilPreviewSegmentationAudience() {
	return useQuery({
		queryKey: ["campaign-util-preview-segmentation-audience"],
		queryFn: async () => await fetchCampaignUtilPreviewSegmentationAudience(),
		staleTime: 60_000,
	});
}

async function fetchCampaignUtilPreviewAudience(input: TPreviewAudienceInput) {
	try {
		const { data } = await axios.post<TPreviewAudienceOutput>("/api/campaigns/utils/preview-audience", input);
		return data.data;
	} catch (error) {
		console.log("Error running fetchCampaignUtilPreviewAudience", error);
		throw error;
	}
}

export type TCampaignUtilPreviewAudience = Awaited<ReturnType<typeof fetchCampaignUtilPreviewAudience>>;

export function useCampaignUtilPreviewAudience(input: TPreviewAudienceInput) {
	return useQuery({
		queryKey: ["campaign-util-preview-audience", input],
		queryFn: async () => await fetchCampaignUtilPreviewAudience(input),
		staleTime: 30_000,
		// Mantém o número anterior enquanto recalcula: a cada filtro, a prévia não pisca em "carregando".
		placeholderData: keepPreviousData,
		// Árvore recusada (400) não melhora com nova tentativa; só erro de rede/servidor tenta de novo.
		retry: (failureCount, error) => !(isAxiosError(error) && (error.response?.status ?? 500) < 500) && failureCount < 2,
	});
}

async function fetchCampaignDispatches(input: TGetCampaignDispatchesInput) {
	try {
		const searchParams = new URLSearchParams();
		searchParams.set("campaignId", input.campaignId);
		if (input.page) searchParams.set("page", input.page.toString());
		const { data } = await axios.get<TGetCampaignDispatchesOutput>(`/api/campaigns/dispatches?${searchParams.toString()}`);
		return data.data;
	} catch (error) {
		console.log("Error running fetchCampaignDispatches", error);
		throw error;
	}
}

export function useCampaignDispatches(input: TGetCampaignDispatchesInput) {
	const queryKey = ["campaign-dispatches", input] as const;
	return {
		...useQuery({ queryKey, queryFn: async () => await fetchCampaignDispatches(input), refetchInterval: 30_000 }),
		queryKey,
	};
}

async function fetchCampaignDispatchRecipients(input: TGetCampaignDispatchRecipientsInput) {
	const searchParams = new URLSearchParams();
	searchParams.set("dispatchId", input.dispatchId);
	if (input.situation) searchParams.set("situation", input.situation);
	if (input.search) searchParams.set("search", input.search);
	if (input.page && input.page > 1) searchParams.set("page", input.page.toString());
	const { data } = await axios.get<TGetCampaignDispatchRecipientsOutput>(`/api/campaigns/dispatches/recipients?${searchParams.toString()}`);
	return data.data;
}

export function useCampaignDispatchRecipients({ dispatchId, enabled = true }: { dispatchId: string; enabled?: boolean }) {
	const [params, setParams] = useState<Omit<TGetCampaignDispatchRecipientsInput, "dispatchId">>({ situation: null, search: null, page: 1 });
	function updateParams(newParams: Partial<Omit<TGetCampaignDispatchRecipientsInput, "dispatchId">>) {
		// Changing the tab or the search goes back to the first page.
		setParams((prev) => ({ ...prev, page: 1, ...newParams }));
	}
	const debouncedParams = useDebounceMemo(params, 500);
	const queryKey = ["campaign-dispatch-recipients", dispatchId, debouncedParams] as const;
	return {
		...useQuery({
			queryKey,
			queryFn: async () => await fetchCampaignDispatchRecipients({ dispatchId, ...debouncedParams }),
			enabled,
			placeholderData: (previous) => previous,
		}),
		queryKey,
		params,
		updateParams,
	};
}

async function fetchCampaignNextDispatch(campaignId: string) {
	const { data } = await axios.get<TGetCampaignNextDispatchOutput>(`/api/campaigns/dispatches/next?campaignId=${campaignId}`);
	return data.data;
}

export function useCampaignNextDispatch({ campaignId }: { campaignId: string }) {
	const queryKey = ["campaign-next-dispatch", campaignId] as const;
	return {
		...useQuery({ queryKey, queryFn: async () => await fetchCampaignNextDispatch(campaignId) }),
		queryKey,
	};
}

async function fetchCampaignSurveyResults(campaignId: string) {
	const { data } = await axios.get<TGetCampaignSurveyResultsOutput>(`/api/campaigns/surveys/results?campaignId=${campaignId}`);
	return data.data;
}

export function useCampaignSurveyResults({ campaignId, enabled = true }: { campaignId: string; enabled?: boolean }) {
	const queryKey = ["campaign-survey-results", campaignId] as const;
	return {
		...useQuery({
			queryKey,
			queryFn: async () => await fetchCampaignSurveyResults(campaignId),
			enabled,
		}),
		queryKey,
	};
}
