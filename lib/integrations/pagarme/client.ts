import "server-only";
import type { TPagarmeIntegrationConfig } from "@/schemas/integrations";
import { decryptIntegrationSecret } from "@/lib/integrations/secrets";
import { PaymentChargeProviderError } from "@/lib/payment-charges/providers/errors";

export class PagarmeRequestError extends PaymentChargeProviderError {
	constructor(public readonly status: number) {
		super(`Pagar.me indisponível ou solicitação recusada (${status}).`, status === 400 || status === 422);
	}
}

/** Transport is injectable for fixture tests. Never include provider bodies/keys in errors. */
export function createPagarmeClient(config: Pick<TPagarmeIntegrationConfig, "ambiente" | "chaveSecreta">, transport: typeof fetch = fetch) {
	const base = config.ambiente === "SANDBOX" ? "https://sdx-api.pagar.me/core/v5" : "https://api.pagar.me/core/v5";
	async function request<T>(path: string, method = "GET", body?: unknown, idempotencyKey?: string): Promise<T> {
		const response = await transport(`${base}${path}`, {
			method,
			headers: {
				Authorization: `Basic ${Buffer.from(`${decryptIntegrationSecret(config.chaveSecreta)}:`).toString("base64")}`,
				"Content-Type": "application/json",
				...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
			},
			body: body === undefined ? undefined : JSON.stringify(body),
			cache: "no-store",
			signal: AbortSignal.timeout(20_000),
		});
		if (!response.ok) throw new PagarmeRequestError(response.status);
		return response.status === 204 ? ({} as T) : response.json();
	}
	return {
		request,
		// Core v5 has no confirmed merchant account-discovery endpoint. Validate the key with a read;
		// account id is supplied from the dashboard and cross-checked on every webhook.
		validateKey: () => request("/orders?size=1"),
		createOrder: <T>(body: unknown, key: string) => request<T>("/orders", "POST", body, key),
		getOrder: <T>(id: string) => request<T>(`/orders/${encodeURIComponent(id)}`),
		findOrders: <T>(code: number) => request<T>(`/orders?${new URLSearchParams({ code: String(code) })}`),
		cancelOrder: (id: string) => request(`/orders/${encodeURIComponent(id)}/closed`, "PATCH", { status: "canceled" }),
		// Candidate cancellation/refund contract: verify DELETE + partial amount in sandbox before rollout.
		refundCharge: (id: string, amount?: number) =>
			request(`/charges/${encodeURIComponent(id)}`, "DELETE", amount === undefined ? undefined : { amount }, `charge-refund:${id}:${amount ?? "full"}`),
	};
}
