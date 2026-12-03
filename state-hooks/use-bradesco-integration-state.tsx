import { useCallback, useState } from "react";
import type { TCreateBradescoIntegrationInput } from "@/app/api/integrations/bradesco/route";
export function useBradescoIntegrationState() {
	const [state, setState] = useState<TCreateBradescoIntegrationInput>({
		apelido: "Bradesco",
		ambiente: "SANDBOX",
		clientId: "",
		clientSecret: "",
		certificado: "",
		certificadoSenha: "",
		certificadoValidade: "",
		agencia: "",
		conta: "",
		carteira: "",
		negociacao: "",
		documentoBeneficiario: "",
		chavePix: "",
		contaFinanceiraId: "",
		baixarAposPagamentoPix: false,
		cobranca: {
			prazoVencimentoDias: 7,
			diasLimitePagamentoAposVencimento: 30,
			juros: { tipo: "NENHUM", percentual: 0 },
			multaPercentual: 0,
			diasAposVencimentoParaEncargos: 0,
			instrucoes: null,
			tarifaPorBoleto: null,
		},
	});
	const updateIntegration = useCallback(
		(updates: Partial<TCreateBradescoIntegrationInput>) => setState((current) => ({ ...current, ...updates })),
		[],
	);
	return { state, updateIntegration };
}
