import { useState, useCallback } from "react";
import type { TPaymentMethodEnum } from "@/schemas/enums";

export function usePaymentChargeActionState() {
	const [state, setState] = useState(() => ({
		chaveIdempotencia: crypto.randomUUID(),
		integracaoId: "",
		metodosAceitos: ["PIX", "CARTAO_CREDITO"] as TPaymentMethodEnum[],
		metodo: "PIX" as TPaymentMethodEnum,
		contaFinanceiraId: "",
		transacaoFinanceiraId: "",
		dataVencimento: "",
	}));
	const updateCharge = useCallback((updates: Partial<typeof state>) => setState((current) => ({ ...current, ...updates })), []);
	return { state, updateCharge };
}
