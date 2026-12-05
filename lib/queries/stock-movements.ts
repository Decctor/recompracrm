import type { TGetStockMovementContextOutput } from "@/app/api/inventory/movements/context/route";
import type { TGetStockMovementItemsOutput } from "@/app/api/inventory/movements/items/route";
import type { TGetStockMovementSuggestionsOutput } from "@/app/api/inventory/movements/suggestions/route";
import { stockEntityKey, type TStockEntityKey } from "@/lib/stock/stock-entity-key";
import type { TStockMovementDirectionEnum } from "@/schemas/enums";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import axios from "axios";
import { useMemo, useState } from "react";
import { useDebounceMemo } from "../hooks/use-debounce";

type TStockMovementItemsParams = { search: string; group: string | null };

async function fetchStockMovementItems({ search, group, page }: TStockMovementItemsParams & { page: number }) {
	const searchParams = new URLSearchParams();
	if (search.trim()) searchParams.set("search", search.trim());
	if (group) searchParams.set("group", group);
	searchParams.set("page", String(page));
	const { data } = await axios.get<TGetStockMovementItemsOutput>(`/api/inventory/movements/items?${searchParams.toString()}`);
	const result = data.data.default;
	if (!result) throw new Error("Itens não encontrados.");
	return result;
}

/** Grade de itens do fluxo de movimentação: busca e grupo com debounce, páginas acumuladas ("Ver mais"). */
export function useStockMovementItems({ enabled = true }: { enabled?: boolean } = {}) {
	const [params, setParams] = useState<TStockMovementItemsParams>({ search: "", group: null });
	const debouncedParams = useDebounceMemo(params, 350);
	const queryKey = ["stock-movement-items", debouncedParams];
	const query = useInfiniteQuery({
		queryKey,
		queryFn: ({ pageParam }) => fetchStockMovementItems({ ...debouncedParams, page: pageParam }),
		initialPageParam: 1,
		getNextPageParam: (lastPage, allPages) => (allPages.length < lastPage.totalPages ? allPages.length + 1 : undefined),
		placeholderData: keepPreviousData,
		refetchOnWindowFocus: false,
		enabled,
	});
	const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data?.pages]);
	const firstPage = query.data?.pages[0];
	return {
		...query,
		queryKey,
		items,
		itemsMatched: firstPage?.itemsMatched ?? 0,
		grupos: firstPage?.grupos ?? [],
		params,
		updateParams: (changes: Partial<TStockMovementItemsParams>) => setParams((prev) => ({ ...prev, ...changes })),
	};
}

async function fetchStockMovementItemsByIds(ids: string[]) {
	const { data } = await axios.get<TGetStockMovementItemsOutput>(`/api/inventory/movements/items?ids=${encodeURIComponent(ids.join(","))}`);
	return data.data.byIds ?? [];
}

export function useStockMovementItemsByIds({ ids }: { ids: string[] }) {
	const queryKey = ["stock-movement-items-by-ids", ids];
	return {
		...useQuery({ queryKey, queryFn: () => fetchStockMovementItemsByIds(ids), enabled: ids.length > 0 }),
		queryKey,
	};
}

async function fetchStockMovementSuggestions(direction: TStockMovementDirectionEnum) {
	const { data } = await axios.get<TGetStockMovementSuggestionsOutput>(`/api/inventory/movements/suggestions?direction=${direction}`);
	return data.data;
}

export function useStockMovementSuggestions({ direction }: { direction: TStockMovementDirectionEnum }) {
	const queryKey = ["stock-movement-suggestions", direction];
	return {
		...useQuery({ queryKey, queryFn: () => fetchStockMovementSuggestions(direction), refetchOnWindowFocus: false }),
		queryKey,
	};
}

async function fetchStockMovementContext({ entities, movementDate }: { entities: TStockEntityKey[]; movementDate: Date | null }) {
	const searchParams = new URLSearchParams();
	searchParams.set("items", entities.map(stockEntityKey).join(","));
	if (movementDate) searchParams.set("movementDate", movementDate.toISOString());
	const { data } = await axios.get<TGetStockMovementContextOutput>(`/api/inventory/movements/context?${searchParams.toString()}`);
	return data.data.itens;
}

/** Saldo atual e na data, última recontagem, baixa pelo PDV e lotes dos itens escolhidos. */
export function useStockMovementContext({
	entities,
	movementDate,
	enabled = true,
}: {
	entities: TStockEntityKey[];
	movementDate: Date | null;
	enabled?: boolean;
}) {
	const keys = useMemo(() => entities.map(stockEntityKey).sort(), [entities]);
	const queryKey = ["stock-movement-context", keys, movementDate?.toISOString() ?? null];
	return {
		...useQuery({
			queryKey,
			queryFn: () => fetchStockMovementContext({ entities, movementDate }),
			enabled: enabled && entities.length > 0,
			placeholderData: keepPreviousData,
		}),
		queryKey,
	};
}
