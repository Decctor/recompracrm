import {
	addRegistrationField,
	moveRegistrationField,
	removeRegistrationField,
	setRegistrationFieldRequired,
	type TPoiRegistrationSurfaceKey,
	type TPoiRules,
} from "@/lib/point-of-interaction/rules";
import type { TPoiRegistrationSurfaceConfig } from "@/schemas/organizations";
import { useCallback, useState } from "react";

/**
 * Rascunho das regras do ponto de interação. Parte das regras resolvidas (`resolvePoiRules`) e só
 * vai para o servidor no "salvar" do painel — ver `lib/point-of-interaction/rules.ts`.
 */
export function useInternalPoiRulesState({ initialState }: { initialState: TPoiRules }) {
	const [state, setState] = useState<TPoiRules>(initialState);

	const updateSales = useCallback((changes: Partial<TPoiRules["vendas"]>) => {
		setState((prev) => ({ ...prev, vendas: { ...prev.vendas, ...changes } }));
	}, []);

	const updateValueConfirmation = useCallback((poiConfirmacaoValorObrigatoria: boolean) => {
		setState((prev) => ({ ...prev, poiConfirmacaoValorObrigatoria }));
	}, []);

	const updateIdentification = useCallback((changes: Partial<TPoiRules["identificacao"]>) => {
		setState((prev) => ({ ...prev, identificacao: { ...prev.identificacao, ...changes } }));
	}, []);

	const updateSurface = useCallback(
		(surface: TPoiRegistrationSurfaceKey, update: (config: TPoiRegistrationSurfaceConfig) => TPoiRegistrationSurfaceConfig) => {
			setState((prev) => ({ ...prev, cadastro: { ...prev.cadastro, [surface]: update(prev.cadastro[surface]) } }));
		},
		[],
	);

	const updateSurfaceFlow = useCallback(
		(surface: TPoiRegistrationSurfaceKey, fluxo: TPoiRegistrationSurfaceConfig["fluxo"]) => updateSurface(surface, (config) => ({ ...config, fluxo })),
		[updateSurface],
	);

	const addRegistrationFieldToSurface = useCallback(
		(surface: TPoiRegistrationSurfaceKey, campoId: string) => updateSurface(surface, (config) => addRegistrationField(config, campoId)),
		[updateSurface],
	);

	const removeRegistrationFieldFromSurface = useCallback(
		(surface: TPoiRegistrationSurfaceKey, campoId: string) => updateSurface(surface, (config) => removeRegistrationField(config, campoId)),
		[updateSurface],
	);

	const setRegistrationFieldRequiredInSurface = useCallback(
		(surface: TPoiRegistrationSurfaceKey, campoId: string, obrigatorio: boolean) =>
			updateSurface(surface, (config) => setRegistrationFieldRequired(config, campoId, obrigatorio)),
		[updateSurface],
	);

	const moveRegistrationFieldInSurface = useCallback(
		(surface: TPoiRegistrationSurfaceKey, index: number, direction: -1 | 1) =>
			updateSurface(surface, (config) => moveRegistrationField(config, index, direction)),
		[updateSurface],
	);

	/** Copia o cadastro de uma superfície para a outra (fluxo e campos, na mesma ordem). */
	const copySurface = useCallback((from: TPoiRegistrationSurfaceKey, to: TPoiRegistrationSurfaceKey) => {
		setState((prev) => ({ ...prev, cadastro: { ...prev.cadastro, [to]: prev.cadastro[from] } }));
	}, []);

	const redefineState = useCallback((next: TPoiRules) => setState(next), []);
	const resetState = useCallback(() => setState(initialState), [initialState]);

	return {
		state,
		updateSales,
		updateValueConfirmation,
		updateIdentification,
		updateSurfaceFlow,
		addRegistrationFieldToSurface,
		removeRegistrationFieldFromSurface,
		setRegistrationFieldRequiredInSurface,
		moveRegistrationFieldInSurface,
		copySurface,
		redefineState,
		resetState,
	};
}
export type TUseInternalPoiRulesState = ReturnType<typeof useInternalPoiRulesState>;
