import type { TGetStockRecountOutput, TGetStockRecountOutputDefault } from "@/app/api/products/stock-recount/route";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { useDebounceMemo } from "./../hooks/use-debounce";

export type TStockRecountRowsFilters = {
	page: number;
	pageSize: number;
	search: string;
};

async function fetchStockRecountRows(filters: TStockRecountRowsFilters) {
	const searchParams = new URLSearchParams();
	if (filters.page) searchParams.set("page", filters.page.toString());
	if (filters.pageSize) searchParams.set("pageSize", filters.pageSize.toString());
	if (filters.search) searchParams.set("search", filters.search);

	const { data } = await axios.get<TGetStockRecountOutput>(`/api/products/stock-recount?${searchParams.toString()}`);
	const result = data.data.default;
	if (!result) throw new Error("Linhas de recontagem não encontradas.");
	return result;
}

/** Linhas da recontagem com os filtros recebidos (a página os guarda na URL). */
export function useStockRecountRows({ params }: { params: TStockRecountRowsFilters }) {
	// Apenas a busca é debounced — troca de página aplica imediatamente.
	const debouncedSearch = useDebounceMemo({ search: params.search }, 800);
	const finalParams = { ...params, ...debouncedSearch };
	const queryKey = ["stock-recount-rows", finalParams];

	return {
		...useQuery({
			queryKey,
			queryFn: () => fetchStockRecountRows(finalParams),
		}),
		queryKey,
	};
}
export type TStockRecountRows = TGetStockRecountOutputDefault;

async function fetchStockRecountBalances(entityIds: string[]) {
	const searchParams = new URLSearchParams();
	searchParams.set("entityIds", entityIds.join(","));

	const { data } = await axios.get<TGetStockRecountOutput>(`/api/products/stock-recount?${searchParams.toString()}`);
	const result = data.data.byEntityIds;
	if (!result) throw new Error("Saldos atuais não encontrados.");
	return result;
}

type UseStockRecountBalancesParams = {
	entityIds: string[];
	enabled?: boolean;
};
export function useStockRecountBalances({ entityIds, enabled = true }: UseStockRecountBalancesParams) {
	const queryKey = ["stock-recount-balances", entityIds];
	return {
		...useQuery({
			queryKey,
			queryFn: () => fetchStockRecountBalances(entityIds),
			enabled: enabled && entityIds.length > 0,
			// O passo de confirmação compara contra o saldo mais fresco possível.
			refetchOnMount: "always" as const,
			staleTime: 0,
		}),
		queryKey,
	};
}

async function fetchStockRecountRowsByProductId(productId: string) {
	const { data } = await axios.get<TGetStockRecountOutput>(`/api/products/stock-recount?productId=${productId}`);
	const result = data.data.byProductId;
	if (!result) throw new Error("Linhas de recontagem do produto não encontradas.");
	return result;
}

type UseStockRecountRowsByProductIdParams = {
	productId: string;
	enabled?: boolean;
};
export function useStockRecountRowsByProductId({ productId, enabled = true }: UseStockRecountRowsByProductIdParams) {
	const queryKey = ["stock-recount-rows-by-product", productId];
	return {
		...useQuery({
			queryKey,
			queryFn: () => fetchStockRecountRowsByProductId(productId),
			enabled: enabled && !!productId,
			refetchOnMount: "always" as const,
			staleTime: 0,
		}),
		queryKey,
	};
}
