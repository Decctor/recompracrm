"use client";
import axios from "axios";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { TGetOrganizationCandidatesInput, TGetOrganizationCandidatesOutput } from "@/app/api/onboarding/research/candidates/route";
import type { TGetCnpjCompanyOutput } from "@/app/api/onboarding/cnpj/route";
import type { TGetBusinessResearchOutput } from "@/app/api/onboarding/research/route";

async function fetchOrganizationCandidates(input: TGetOrganizationCandidatesInput) {
	const params = new URLSearchParams();
	if (input.nome) params.set("nome", input.nome);
	if (input.cidade) params.set("cidade", input.cidade);
	if (input.pais) params.set("pais", input.pais);
	const { data } = await axios.get<TGetOrganizationCandidatesOutput>(`/api/onboarding/research/candidates?${params}`);
	return data.data;
}

/** "É esta a sua empresa?". Só busca com nome e cidade preenchidos. */
export function useOrganizationCandidates(input: TGetOrganizationCandidatesInput) {
	const queryKey = ["organization-candidates", input.nome.trim(), input.cidade.trim(), input.pais ?? null] as const;
	return {
		...useQuery({
			queryKey,
			queryFn: () => fetchOrganizationCandidates(input),
			enabled: input.nome.trim().length >= 2 && input.cidade.trim().length >= 2,
			staleTime: 10 * 60_000,
			// Cada tentativa pode levar ~25 s quando a fonte está lenta; falhar uma vez já mostra o formulário de sempre.
			retry: false,
			// A lista anterior fica na tela enquanto a nova busca carrega (sem piscar).
			placeholderData: keepPreviousData,
		}),
		queryKey,
	};
}

async function fetchBusinessResearchById(id: string) {
	const { data } = await axios.get<TGetBusinessResearchOutput>(`/api/onboarding/research?${new URLSearchParams({ id })}`);
	return data.data;
}

/**
 * Pesquisa da empresa; consulta enquanto a execução está em andamento: a cada 1,5 s na coleta
 * (≈ 20 s), depois a cada 4 s (o modelo do segmento pode demorar mais). Aba em segundo plano não consulta.
 */
export function useBusinessResearchById({ researchId }: { researchId: string | null }) {
	const queryKey = ["business-research-by-id", researchId] as const;
	return {
		...useQuery({
			queryKey,
			queryFn: () => fetchBusinessResearchById(researchId!),
			enabled: !!researchId,
			refetchInterval: (query) => (query.state.data?.emAndamento ? (query.state.dataUpdateCount < 20 ? 1500 : 4000) : false),
		}),
		queryKey,
	};
}

async function fetchCnpjCompany(cnpj: string) {
	const { data } = await axios.get<TGetCnpjCompanyOutput>(`/api/onboarding/cnpj?${new URLSearchParams({ cnpj })}`);
	return data.data;
}

/** Cadastro da Receita para um CNPJ válido (dígitos conferidos antes); `null` desliga a consulta. */
export function useCnpjCompany({ cnpj }: { cnpj: string | null }) {
	const queryKey = ["cnpj-company", cnpj] as const;
	return {
		...useQuery({ queryKey, queryFn: () => fetchCnpjCompany(cnpj!), enabled: !!cnpj, staleTime: Infinity, retry: false }),
		queryKey,
	};
}
