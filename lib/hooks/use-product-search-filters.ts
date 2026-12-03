"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeProductSearchTerms } from "@/lib/products/search-terms";

export function useProductSearchFilters<T extends { search: string[]; page: number }>(initialFilters: T) {
	const [{ filters, queryFilters }, setState] = useState({ filters: initialFilters, queryFilters: initialFilters });
	useEffect(() => {
		const timeout = setTimeout(() => setState((state) => ({ ...state, queryFilters: filters })), 300);
		return () => clearTimeout(timeout);
	}, [filters]);
	const updateFilters = useCallback((changes: Partial<T>, immediate = false) => {
		setState((state) => {
			const filters = { ...state.filters, ...changes, page: changes.page ?? 1 };
			return { filters, queryFilters: immediate ? filters : state.queryFilters };
		});
	}, []);
	return { filters, updateFilters, debouncedFilters: { ...queryFilters, search: normalizeProductSearchTerms(queryFilters.search) } };
}

/**
 * Mesma regra de `useProductSearchFilters` (consulta 300 ms depois da última mudança, ou na hora com
 * `immediate`; toda mudança sem `page` volta à página 1), com os filtros guardados fora — na URL,
 * por exemplo. Voltar/avançar no navegador muda `filters` por fora e segue o mesmo debounce.
 */
export function useControlledProductSearchFilters<T extends { search: string[]; page: number }>(
	filters: T,
	setFilters: (changes: Partial<T>) => void,
) {
	const [queryFilters, setQueryFilters] = useState(filters);
	const filtersKey = JSON.stringify(filters);
	const latestFilters = useRef(filters);
	latestFilters.current = filters;

	// `filtersKey` resume `filters` por valor: a URL devolve objetos novos a cada render.
	useEffect(() => {
		const timeout = setTimeout(() => setQueryFilters(latestFilters.current), 300);
		return () => clearTimeout(timeout);
	}, [filtersKey]);

	const updateFilters = useCallback(
		(changes: Partial<T>, immediate = false) => {
			const resolved = { ...changes, page: changes.page ?? 1 };
			setFilters(resolved);
			if (immediate) setQueryFilters({ ...latestFilters.current, ...resolved });
		},
		[setFilters],
	);
	return { filters, updateFilters, debouncedFilters: { ...queryFilters, search: normalizeProductSearchTerms(queryFilters.search) } };
}
