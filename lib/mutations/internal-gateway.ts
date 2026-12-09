import type { TDeleteInternalGatewayOutput } from "@/app/api/whatsapp-connections/internal-gateway/route";
import axios from "axios";

/** Desliga uma conexão antiga por QR Code (descontinuada). Não há mais como criar uma. */
export async function disconnectInternalGateway(connectionId: string) {
	const params = new URLSearchParams({ id: connectionId });
	const { data } = await axios.delete<TDeleteInternalGatewayOutput>(`/api/whatsapp-connections/internal-gateway?${params.toString()}`);
	return data;
}
