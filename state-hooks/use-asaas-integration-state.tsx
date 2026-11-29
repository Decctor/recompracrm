import { useCallback, useState } from "react";
import type { TCreateAsaasIntegrationInput } from "@/app/api/integrations/asaas/route";

export function useAsaasIntegrationState() {
	const [state, setState] = useState<TCreateAsaasIntegrationInput>({
		chaveSecreta: "",

		ambiente: "SANDBOX",
		apelido: "Asaas",
		cobranca: { prazoVencimentoDias: 3, metodos: ["PIX", "CARTAO_CREDITO", "BOLETO"] },
	});
	const updateIntegration = useCallback((updates: Partial<TCreateAsaasIntegrationInput>) => setState((current) => ({ ...current, ...updates })), []);
	return { state, updateIntegration };
}
