import { TGetPurchasesByIdInput, TGetPurchasesDefaultInput, TGetPurchasesOutput } from "@/app/api/purchases/route";
import type { TGetPurchaseDestinationAccountsOutput } from "@/app/api/purchases/destination-accounts/route";
import axios from "axios";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { useDebounceMemo } from "../hooks/use-debounce";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

async function fetchPurchases(input: TGetPurchasesDefaultInput) {
	const searchParams = new URLSearchParams();
	if (input.page) searchParams.set("page", input.page.toString());
	if (input.pageSize) searchParams.set("pageSize", input.pageSize.toString());
	if (input.search) searchParams.set("search", input.search);
	if (input.status.length > 0) searchParams.set("status", input.status.join(","));
	if (input.periodAfter) searchParams.set("periodAfter", input.periodAfter.toISOString());
	if (input.periodBefore) searchParams.set("periodBefore", input.periodBefore.toISOString());
	if (input.supplierIds.length > 0) searchParams.set("supplierIds", input.supplierIds.join(","));
	if (input.origins.length > 0) searchParams.set("origins", input.origins.join(","));
	if (input.valueMin != null) searchParams.set("valueMin", input.valueMin.toString());
	if (input.valueMax != null) searchParams.set("valueMax", input.valueMax.toString());
	if (input.orderByField) searchParams.set("orderByField", input.orderByField);
	if (input.orderByDirection) searchParams.set("orderByDirection", input.orderByDirection);
	const { data } = await axios.get<TGetPurchasesOutput>(`/api/purchases?${searchParams.toString()}`);
	const result = data.data.default;
	if (!result) throw new Error("Oops, houve um erro ao buscar as compras.");
	return result;
}

export const DEFAULT_PURCHASES_FILTERS: TGetPurchasesDefaultInput = {
	page: 1,
	pageSize: DEFAULT_PAGE_SIZE,
	search: "",
	status: [],
	periodAfter: null,
	periodBefore: null,
	supplierIds: [],
	origins: [],
	valueMin: null,
	valueMax: null,
	orderByField: "dataInsercao",
	orderByDirection: "desc",
};

/** Compras com os filtros recebidos (a página os guarda na URL); a busca chega com debounce. */
export function usePurchases({ params }: { params: TGetPurchasesDefaultInput }) {
	const debouncedSearch = useDebounceMemo({ search: params.search }, 500);
	const finalParams = { ...params, ...debouncedSearch };
	const queryKey = ["purchases", finalParams];
	return {
		...useQuery({
			queryKey,
			queryFn: () => fetchPurchases(finalParams),
			placeholderData: keepPreviousData,
		}),
		queryKey,
	};
}

async function fetchPurchaseById(input: TGetPurchasesByIdInput) {
	const { data } = await axios.get<TGetPurchasesOutput>(`/api/purchases?id=${input.id}`);
	const result = data.data.byId;
	if (!result) throw new Error("Oops, houve um erro ao buscar a compra.");
	return result;
}

export function usePurchaseById({ id }: TGetPurchasesByIdInput) {
	return {
		...useQuery({
			queryKey: ["purchase-by-id", id],
			queryFn: () => fetchPurchaseById({ id }),
		}),
		queryKey: ["purchase-by-id", id],
	};
}

async function fetchPurchaseDestinationAccounts() {
	const { data } = await axios.get<TGetPurchaseDestinationAccountsOutput>("/api/purchases/destination-accounts");
	return data.data;
}

/** Contas que podem receber o custo de um item de compra, com a conta de estoque (destino padrão). */
export function usePurchaseDestinationAccounts({ enabled = true }: { enabled?: boolean } = {}) {
	return {
		...useQuery({
			queryKey: ["purchase-destination-accounts"],
			queryFn: fetchPurchaseDestinationAccounts,
			enabled,
			staleTime: 5 * 60 * 1000,
		}),
		queryKey: ["purchase-destination-accounts"],
	};
}
