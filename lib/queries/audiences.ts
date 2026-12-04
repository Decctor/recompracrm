import type { TGetAudiencesOutput } from "@/app/api/audiences/route";
import type { TPreviewAudienceInput, TPreviewAudienceOutput } from "@/app/api/audiences/preview/route";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import axios, { isAxiosError } from "axios";

async function fetchAudiences() {
	const { data } = await axios.get<TGetAudiencesOutput>("/api/audiences");
	return data.data.default ?? [];
}

export function useAudiences() {
	const queryKey = ["audiences"];
	return {
		...useQuery({ queryKey, queryFn: fetchAudiences }),
		queryKey,
	};
}

async function fetchAudienceById(id: string) {
	const { data } = await axios.get<TGetAudiencesOutput>(`/api/audiences?id=${id}`);
	const result = data.data.byId;
	if (!result) throw new Error("Público não encontrado.");
	return result;
}

export function useAudienceById({ audienceId }: { audienceId: string }) {
	const queryKey = ["audience-by-id", audienceId];
	return {
		...useQuery({ queryKey, queryFn: () => fetchAudienceById(audienceId), enabled: !!audienceId }),
		queryKey,
	};
}

/** Prévia (contagem) de um público a partir de filtros ainda não salvos. */
export async function previewAudience(input: TPreviewAudienceInput) {
	const { data } = await axios.post<TPreviewAudienceOutput>("/api/audiences/preview", input);
	return data.data;
}

/** Prévia do público no formulário: mantém o número anterior enquanto recalcula e não repete um 400. */
export function useAudiencePreview(input: TPreviewAudienceInput, { enabled }: { enabled: boolean }) {
	return useQuery({
		queryKey: ["audience-preview", input],
		queryFn: () => previewAudience(input),
		enabled,
		placeholderData: keepPreviousData,
		retry: (failureCount, error) => !(isAxiosError(error) && (error.response?.status ?? 500) < 500) && failureCount < 2,
	});
}
