import type { TOrganizationSubscriptionAccess } from "@/schemas/subscription-access";
import { useCallback, useState } from "react";

/**
 * Acesso e cobrança de uma organização, no admin (isenção, cortesia, forma de cobrança). Os
 * pagamentos manuais não fazem parte deste estado: cada um é salvo na hora, pelo próprio modal.
 */
export type TOrganizationSubscriptionAccessState = {
	access: TOrganizationSubscriptionAccess;
};

const DEFAULT_ACCESS: TOrganizationSubscriptionAccess = {
	assinaturaCobranca: "STRIPE",
	assinaturaIsenta: false,
	assinaturaCortesiaFim: null,
	assinaturaConcessaoMotivo: null,
};

export function useInternalOrganizationSubscriptionAccessState({ initialState }: { initialState?: Partial<TOrganizationSubscriptionAccessState> } = {}) {
	const [state, setState] = useState<TOrganizationSubscriptionAccessState>({
		access: { ...DEFAULT_ACCESS, ...initialState?.access },
	});

	const updateAccess = useCallback((access: Partial<TOrganizationSubscriptionAccess>) => {
		setState((prev) => ({ ...prev, access: { ...prev.access, ...access } }));
	}, []);

	const redefineState = useCallback((nextState: TOrganizationSubscriptionAccessState) => {
		setState(nextState);
	}, []);

	const resetState = useCallback(() => {
		setState({ access: DEFAULT_ACCESS });
	}, []);

	return { state, updateAccess, redefineState, resetState };
}
export type TUseInternalOrganizationSubscriptionAccessState = ReturnType<typeof useInternalOrganizationSubscriptionAccessState>;
