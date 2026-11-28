import { useCallback, useState } from "react";
import type { TManualPaymentChargeRefund } from "@/schemas/payment-charge-refunds";
export function useManualChargeRefundsState() {
	const [state, setState] = useState<Record<string, TManualPaymentChargeRefund>>({});
	const updateRefund = useCallback(
		(id: string, updates: Partial<TManualPaymentChargeRefund>) =>
			setState((current) => ({
				...current,
				[id]: { ...(current[id] ?? { cobrancaId: id, contaFinanceiraId: "", metodo: "PIX", comprovante: "" }), ...updates },
			})),
		[],
	);
	return { state, updateRefund };
}
