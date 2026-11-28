import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import type { TGetBradescoIntegrationsOutput } from "@/app/api/integrations/bradesco/route";
export function useBradescoIntegrations(enabled = true) {
	const queryKey = ["bradesco-integrations"];
	return {
		...useQuery({ queryKey, enabled, queryFn: async () => (await axios.get<TGetBradescoIntegrationsOutput>("/api/integrations/bradesco")).data.data }),
		queryKey,
	};
}
