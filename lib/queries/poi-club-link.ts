import type { TGetPoiClubLinkOutput } from "@/app/api/point-of-interaction/club-link/route";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";

async function fetchPoiClubLink({ orgId, clientId }: { orgId: string; clientId: string }) {
	const searchParams = new URLSearchParams();
	searchParams.set("orgId", orgId);
	searchParams.set("clientId", clientId);
	const { data } = await axios.get<TGetPoiClubLinkOutput>(`/api/point-of-interaction/club-link?${searchParams.toString()}`);
	return data.data;
}

/** Código do link pessoal do clube do cliente. Estável: o mesmo cliente sempre recebe o mesmo. */
export function usePoiClubLink({ orgId, clientId }: { orgId: string; clientId: string | null }) {
	const queryKey = ["poi-club-link", orgId, clientId ?? ""] as const;
	return {
		...useQuery({
			queryKey,
			queryFn: () => fetchPoiClubLink({ orgId, clientId: clientId as string }),
			enabled: !!clientId,
			staleTime: Number.POSITIVE_INFINITY,
		}),
		queryKey,
	};
}
