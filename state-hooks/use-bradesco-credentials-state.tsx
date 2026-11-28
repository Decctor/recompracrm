import { useCallback, useState } from "react";
import type { TUpdateBradescoCredentialsInput } from "@/app/api/integrations/bradesco/route";
export function useBradescoCredentialsState(integrationId: string, clientId: string) {
	const [state, setState] = useState<TUpdateBradescoCredentialsInput>({
		integrationId,
		clientId,
		clientSecret: "",
		certificado: "",
		certificadoSenha: "",
		certificadoValidade: "",
	});
	const updateCredentials = useCallback(
		(updates: Partial<TUpdateBradescoCredentialsInput>) => setState((current) => ({ ...current, ...updates })),
		[],
	);
	return { state, updateCredentials };
}
