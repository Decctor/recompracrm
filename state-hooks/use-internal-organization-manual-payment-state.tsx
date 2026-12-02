import type { TOrganizationManualPayment } from "@/schemas/subscription-access";
import { useCallback, useState } from "react";

/** Pagamento manual da assinatura (boleto, PIX), lançado no admin — ver lib/subscriptions/manual-billing.ts. */
export type TOrganizationManualPaymentState = {
	payment: TOrganizationManualPayment;
};

export function useInternalOrganizationManualPaymentState({ initialState }: { initialState: TOrganizationManualPaymentState }) {
	const [state, setState] = useState<TOrganizationManualPaymentState>(initialState);

	const updatePayment = useCallback((payment: Partial<TOrganizationManualPayment>) => {
		setState((prev) => ({ ...prev, payment: { ...prev.payment, ...payment } }));
	}, []);

	const redefineState = useCallback((nextState: TOrganizationManualPaymentState) => {
		setState(nextState);
	}, []);

	const resetState = useCallback(() => {
		setState(initialState);
	}, [initialState]);

	return { state, updatePayment, redefineState, resetState };
}
export type TUseInternalOrganizationManualPaymentState = ReturnType<typeof useInternalOrganizationManualPaymentState>;
