import type { TCreateSellerInput, TCreateSellerOutput, TUpdateSellerInput, TUpdateSellerOutput } from "@/app/api/sellers/route";
import type { TSendOperatorAccessInput, TSendOperatorAccessOutput } from "@/app/api/sellers/operator-access/route";
import type { TRegenerateOperatorPasswordInput, TRegenerateOperatorPasswordOutput } from "@/app/api/sellers/operator-password/route";
import axios from "axios";

export async function updateSeller(info: TUpdateSellerInput) {
	try {
		const { data } = await axios.put<TUpdateSellerOutput>("/api/sellers", info);

		return data;
	} catch (error) {
		console.log("Error running updateSeller", error);
		throw error;
	}
}

export async function createSeller(info: TCreateSellerInput) {
	try {
		const { data } = await axios.post<TCreateSellerOutput>("/api/sellers", info);

		return data;
	} catch (error) {
		console.log("Error running createSeller", error);
		throw error;
	}
}

export async function sendSellerOperatorAccess(info: TSendOperatorAccessInput) {
	const { data } = await axios.post<TSendOperatorAccessOutput>("/api/sellers/operator-access", info);
	return data;
}

export async function regenerateSellerOperatorPassword(info: TRegenerateOperatorPasswordInput) {
	const { data } = await axios.post<TRegenerateOperatorPasswordOutput>("/api/sellers/operator-password", info);
	return data;
}
