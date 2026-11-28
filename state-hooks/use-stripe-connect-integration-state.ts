import { useCallback, useState } from "react";
import type { TUpdateStripeConnectIntegrationInput } from "@/app/api/integrations/stripe-connect/route";

export function useStripeConnectIntegrationState(initialState: TUpdateStripeConnectIntegrationInput) {
	const [state, setState] = useState(initialState);
	const updateIntegration = useCallback(
		(patch: Partial<TUpdateStripeConnectIntegrationInput>) => setState((current) => ({ ...current, ...patch })),
		[],
	);
	const redefineState = useCallback((value: TUpdateStripeConnectIntegrationInput) => setState(value), []);
	return { state, updateIntegration, redefineState };
}
