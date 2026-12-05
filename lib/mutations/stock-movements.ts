import type { TCreateStockMovementInput, TCreateStockMovementOutput } from "@/app/api/inventory/movements/route";
import axios from "axios";

export async function createStockMovement(input: TCreateStockMovementInput) {
	const { data } = await axios.post<TCreateStockMovementOutput>("/api/inventory/movements", input);
	return data;
}
