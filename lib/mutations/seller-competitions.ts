import type { TCreateSellerRankingAccessInput, TCreateSellerRankingAccessOutput } from "@/app/api/seller-ranking/access/route";
import type { TCancelSellerCompetitionInput, TCancelSellerCompetitionOutput } from "@/app/api/seller-competitions/cancel/route";
import type { TUpdatePrizeDeliveryInput, TUpdatePrizeDeliveryOutput } from "@/app/api/seller-competitions/prize-delivery/route";
import type { TPublishSellerCompetitionInput, TPublishSellerCompetitionOutput } from "@/app/api/seller-competitions/publish/route";
import type {
	TCreateSellerCompetitionInput,
	TCreateSellerCompetitionOutput,
	TDeleteSellerCompetitionOutput,
	TUpdateSellerCompetitionInput,
	TUpdateSellerCompetitionOutput,
} from "@/app/api/seller-competitions/route";
import type { TSettleSellerCompetitionPeriodInput, TSettleSellerCompetitionPeriodOutput } from "@/app/api/seller-competitions/settle/route";
import axios from "axios";

export async function createSellerCompetition(input: TCreateSellerCompetitionInput) {
	const { data } = await axios.post<TCreateSellerCompetitionOutput>("/api/seller-competitions", input);
	return data;
}

export async function updateSellerCompetition(input: TUpdateSellerCompetitionInput) {
	const { data } = await axios.put<TUpdateSellerCompetitionOutput>("/api/seller-competitions", input);
	return data;
}

export async function deleteSellerCompetition(id: string) {
	const { data } = await axios.delete<TDeleteSellerCompetitionOutput>(`/api/seller-competitions?id=${encodeURIComponent(id)}`);
	return data;
}

export async function publishSellerCompetition(input: TPublishSellerCompetitionInput) {
	const { data } = await axios.post<TPublishSellerCompetitionOutput>("/api/seller-competitions/publish", input);
	return data;
}

export async function cancelSellerCompetition(input: TCancelSellerCompetitionInput) {
	const { data } = await axios.post<TCancelSellerCompetitionOutput>("/api/seller-competitions/cancel", input);
	return data;
}

export async function settleSellerCompetitionPeriod(input: TSettleSellerCompetitionPeriodInput) {
	const { data } = await axios.post<TSettleSellerCompetitionPeriodOutput>("/api/seller-competitions/settle", input);
	return data;
}

export async function updateSellerCompetitionPrizeDelivery(input: TUpdatePrizeDeliveryInput) {
	const { data } = await axios.post<TUpdatePrizeDeliveryOutput>("/api/seller-competitions/prize-delivery", input);
	return data;
}

export async function createSellerRankingAccess(input: TCreateSellerRankingAccessInput) {
	const { data } = await axios.post<TCreateSellerRankingAccessOutput>("/api/seller-ranking/access", input);
	return data;
}
