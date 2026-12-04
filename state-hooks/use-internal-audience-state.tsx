import {
	addConditionToFilterTree,
	addGroupToFilterTree,
	createEmptyFiltersTree,
	mapFilterTreeAt,
	setFilterGroupOperator,
	type TFilterTreePath,
} from "@/lib/campaigns/filter-tree";
import type { TCampaignFilterCondition, TCampaignFilterLogicOperatorEnum, TCampaignFilters, TCampaignFiltersTree } from "@/schemas/campaigns";
import type { TAudienceState } from "@/schemas/audiences";
import { useCallback, useState } from "react";

export { createEmptyFiltersTree, type TFilterTreePath };

/** In state we keep a root GRUPO (even empty). Collapse empty trees to `null` before submit. */
export function normalizeAudienceFiltersForSubmit(filtros: TCampaignFiltersTree): TCampaignFilters | null {
	if (!filtros || filtros.itens.length === 0) return null;
	return filtros as unknown as TCampaignFilters;
}

type UseInternalAudienceStateProps = {
	initialState: Partial<TAudienceState>;
};
export function useInternalAudienceState({ initialState }: UseInternalAudienceStateProps) {
	const [state, setState] = useState<TAudienceState>({
		audience: {
			nome: initialState.audience?.nome ?? "",
			descricao: initialState.audience?.descricao ?? null,
		},
		segmentacoes: initialState.segmentacoes ?? [],
		filtros: initialState.filtros ?? createEmptyFiltersTree(),
	});

	const updateAudience = useCallback((audience: Partial<TAudienceState["audience"]>) => {
		setState((prev) => ({ ...prev, audience: { ...prev.audience, ...audience } }));
	}, []);

	const toggleSegmentacao = useCallback((segmentacao: string) => {
		setState((prev) => ({
			...prev,
			segmentacoes: prev.segmentacoes.includes(segmentacao)
				? prev.segmentacoes.filter((item) => item !== segmentacao)
				: [...prev.segmentacoes, segmentacao],
		}));
	}, []);

	// ------- Filters tree helpers -------

	const addFilterCondition = useCallback((path: TFilterTreePath, condicao: TCampaignFilterCondition) => {
		setState((prev) => ({ ...prev, filtros: addConditionToFilterTree(prev.filtros, path, condicao) }));
	}, []);

	const updateFilterCondition = useCallback((path: TFilterTreePath, condicao: TCampaignFilterCondition) => {
		if (path.length === 0) return; // root is always a GRUPO
		setState((prev) => ({
			...prev,
			filtros: mapFilterTreeAt(prev.filtros, path, (node) => {
				if (!node || node.tipo !== "CONDICAO") return node;
				return { tipo: "CONDICAO", condicao };
			}),
		}));
	}, []);

	const addFilterGroup = useCallback((path: TFilterTreePath, operador: TCampaignFilterLogicOperatorEnum) => {
		setState((prev) => ({ ...prev, filtros: addGroupToFilterTree(prev.filtros, path, operador) }));
	}, []);

	const updateFilterGroupOperator = useCallback((path: TFilterTreePath, operador: TCampaignFilterLogicOperatorEnum) => {
		setState((prev) => ({ ...prev, filtros: setFilterGroupOperator(prev.filtros, path, operador) }));
	}, []);

	const removeFilterNode = useCallback((path: TFilterTreePath) => {
		if (path.length === 0) return; // never remove the root
		setState((prev) => ({ ...prev, filtros: mapFilterTreeAt(prev.filtros, path, () => null) }));
	}, []);

	const resetFilters = useCallback(() => {
		setState((prev) => ({ ...prev, filtros: createEmptyFiltersTree() }));
	}, []);

	const redefineState = useCallback((next: TAudienceState) => {
		setState({ ...next, filtros: next.filtros ?? createEmptyFiltersTree() });
	}, []);

	const resetState = useCallback(() => {
		setState({ audience: { nome: "", descricao: null }, segmentacoes: [], filtros: createEmptyFiltersTree() });
	}, []);

	return {
		state,
		updateAudience,
		toggleSegmentacao,
		addFilterCondition,
		updateFilterCondition,
		addFilterGroup,
		updateFilterGroupOperator,
		removeFilterNode,
		resetFilters,
		redefineState,
		resetState,
	};
}
export type TUseInternalAudienceState = ReturnType<typeof useInternalAudienceState>;
