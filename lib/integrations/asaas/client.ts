import "server-only";
import type { TAsaasIntegrationConfig } from "@/schemas/integrations";
import { decryptIntegrationSecret } from "@/lib/integrations/secrets";
import { PaymentChargeProviderError } from "@/lib/payment-charges/providers/errors";

export class AsaasRequestError extends PaymentChargeProviderError {
	constructor(
		public readonly status: number,
		public readonly codes: string[] = [],
		operation?: string,
	) {
		super(`Solicitação Asaas não concluída (${operation ? `${operation} · ` : ""}${[status, ...codes].join(": ")}).`, status === 400 || status === 422);
	}
}
// Only Asaas's machine codes (e.g. invalid_billingType) are kept; descriptions may echo payer data.
async function readAsaasErrorCodes(response: Response) {
	try {
		const body = (await response.json()) as { errors?: { code?: unknown }[] };
		return (body.errors ?? [])
			.map((error) => error.code)
			.filter((code): code is string => typeof code === "string" && /^[A-Za-z0-9_.]{1,64}$/.test(code))
			.slice(0, 3);
	} catch {
		return [];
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
		// The query string can carry the payer's document, so only the path is named.
		if (!response.ok) throw new AsaasRequestError(response.status, await readAsaasErrorCodes(response), `${method} ${path.split("?")[0]}`);
		return response.json();
	}
	return { request };
}
