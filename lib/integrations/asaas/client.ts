import "server-only";
import type { TAsaasIntegrationConfig } from "@/schemas/integrations";
import { decryptIntegrationSecret } from "@/lib/integrations/secrets";
import { PaymentChargeProviderError } from "@/lib/payment-charges/providers/errors";

export class AsaasRequestError extends PaymentChargeProviderError {
	constructor(public readonly status: number) {
		super(`Solicitação Asaas não concluída (${status}).`, status === 400 || status === 422);
	}
}
export function createAsaasClient(config: Pick<TAsaasIntegrationConfig, "ambiente" | "chaveSecreta">, transport: typeof fetch = fetch) {
	const base = config.ambiente === "SANDBOX" ? "https://api-sandbox.asaas.com/v3" : "https://api.asaas.com/v3";
	async function request(path: string, method = "GET", body?: unknown): Promise<unknown> {
		const response = await transport(`${base}${path}`, {
			method,
			headers: { access_token: decryptIntegrationSecret(config.chaveSecreta), "Content-Type": "application/json", "User-Agent": "RecompraCRM" },
			body: body === undefined ? undefined : JSON.stringify(body),
			cache: "no-store",
			signal: AbortSignal.timeout(20000),
		});
		if (!response.ok) throw new AsaasRequestError(response.status);
		return response.json();
	}
	return { request };
}
