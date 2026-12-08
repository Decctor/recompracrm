import type { TGetSellerCompetitionsOutput } from "@/app/api/seller-competitions/route";
import type { TGetSellerCompetitionHistoryOutput } from "@/app/api/seller-competitions/history/route";
import type { TGetSellerCompetitionStandingsOutput } from "@/app/api/seller-competitions/standings/route";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";

async function fetchSellerCompetitions({ page }: { page: number }) {
	const searchParams = new URLSearchParams();
	searchParams.set("page", page.toString());
	const { data } = await axios.get<TGetSellerCompetitionsOutput>(`/api/seller-competitions?${searchParams.toString()}`);
	if (!data.data.default) throw new Error("Não foi possível buscar as competições.");
	return data.data.default;
}

async function fetchSellerCompetitionById(id: string) {
	const searchParams = new URLSearchParams();
	searchParams.set("id", id);
	const { data } = await axios.get<TGetSellerCompetitionsOutput>(`/api/seller-competitions?${searchParams.toString()}`);
	if (!data.data.byId) throw new Error("Não foi possível buscar a competição.");
	return data.data.byId;
}

async function fetchSellerCompetitionStandings({ competitionId, periodId }: { competitionId: string | null; periodId: string | null }) {
	const searchParams = new URLSearchParams();
	if (competitionId) searchParams.set("competitionId", competitionId);
	if (periodId) searchParams.set("periodId", periodId);
	const { data } = await axios.get<TGetSellerCompetitionStandingsOutput>(`/api/seller-competitions/standings?${searchParams.toString()}`);
	return data.data;
}

async function fetchSellerCompetitionHistory(competitionId: string) {
	const searchParams = new URLSearchParams();
	searchParams.set("competitionId", competitionId);
	const { data } = await axios.get<TGetSellerCompetitionHistoryOutput>(`/api/seller-competitions/history?${searchParams.toString()}`);
	return data.data;
}

export function useSellerCompetitions({ page = 1, enabled = true }: { page?: number; enabled?: boolean } = {}) {
	const queryKey = ["seller-competitions", page];
	return {
		...useQuery({ queryKey, queryFn: () => fetchSellerCompetitions({ page }), enabled }),
		queryKey,
	};
}

export function useSellerCompetitionById({ id }: { id: string }) {
	const queryKey = ["seller-competition-by-id", id];
	return {
		...useQuery({ queryKey, queryFn: () => fetchSellerCompetitionById(id) }),
		queryKey,
	};
}

/** Sem `competitionId`, o servidor escolhe a vigente (ou a mais recente). Sem `periodId`, o período corrente. */
export function useSellerCompetitionStandings({ competitionId, periodId }: { competitionId: string | null; periodId: string | null }) {
	const queryKey = ["seller-competition-standings", competitionId, periodId];
	return {
		// O ranking ao vivo muda a cada venda: revalida ao voltar para a aba e a cada minuto.
		...useQuery({ queryKey, queryFn: () => fetchSellerCompetitionStandings({ competitionId, periodId }), refetchInterval: 60_000 }),
		queryKey,
	};
}

export function useSellerCompetitionHistory({ competitionId, enabled = true }: { competitionId: string | null; enabled?: boolean }) {
	const queryKey = ["seller-competition-history", competitionId];
	return {
		...useQuery({
			queryKey,
			queryFn: () => fetchSellerCompetitionHistory(competitionId as string),
			enabled: enabled && !!competitionId,
		}),
		queryKey,
	};
}
