import { useCallback, useState } from "react";
import type { TCreatePagarmeIntegrationInput } from "@/app/api/integrations/pagarme/route";

export function usePagarmeIntegrationState() {
	const [state, setState] = useState<TCreatePagarmeIntegrationInput>({
		chaveSecreta: "",
		contaPagarmeId: "",
		ambiente: "SANDBOX",
		apelido: "Pagar.me",
		cobranca: { metodos: ["PIX", "CARTAO_CREDITO"], parcelasMaximas: 1, parcelasSemJuros: 1, validadeRegistroMinutos: 60, validadeLinkHoras: null },
	});
	const updateIntegration = useCallback((updates: Partial<TCreatePagarmeIntegrationInput>) => setState((current) => ({ ...current, ...updates })), []);
	return { state, updateIntegration };
}
