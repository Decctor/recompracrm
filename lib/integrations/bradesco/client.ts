import "server-only";
import { Agent, request as httpsRequest } from "node:https";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { TBradescoCobrancaIntegrationConfig } from "@/schemas/integrations";
import { decryptIntegrationSecret } from "@/lib/integrations/secrets";
import { PaymentChargeProviderError } from "@/lib/payment-charges/providers/errors";
import { BRADESCO_HOSTS, BRADESCO_PATHS, isBradescoMaintenance } from "./contracts";

export class BradescoRequestError extends PaymentChargeProviderError {
	constructor(
		public readonly status: number,
		public readonly code: string | null = null,
	) {
		super(`Não foi possível consultar o Bradesco (${status}).`, (status === 400 || status === 422) && code !== "69");
	}
}
export type BradescoTransport = (
	url: string,
	options: { agent: Agent; headers: Record<string, string>; body: string },
) => Promise<{ status: number; data: unknown }>;
const transport: BradescoTransport = (url, options) =>
	new Promise((resolve, reject) => {
		const req = httpsRequest(url, { method: "POST", agent: options.agent, headers: options.headers, timeout: 20_000 }, (res) => {
			let body = "";
			res.setEncoding("utf8");
			res.on("error", () => reject(new Error("Resposta Bradesco interrompida.")));
			res.on("data", (chunk: string) => {
				body += chunk;
				if (body.length > 1_000_000) req.destroy(new Error("Resposta Bradesco excedeu o limite."));
			});
			res.on("end", () => {
				try {
					resolve({ status: res.statusCode ?? 500, data: body ? JSON.parse(body) : {} });
				} catch {
					reject(new Error("Resposta Bradesco inválida."));
				}
			});
		});
		req.on("timeout", () => req.destroy(new Error("Tempo de consulta Bradesco excedido.")));
		req.on("error", () => reject(new Error("Conexão Bradesco indisponível.")));
		req.end(options.body);
	});
const tokens = new Map<string, { token: string; expiresAt: number }>();
export function createBradescoClient(config: TBradescoCobrancaIntegrationConfig, send: BradescoTransport = transport, clock = () => new Date()) {
	let agent: Agent | undefined;
	const cacheKey = createHash("sha256")
		.update(JSON.stringify([config.ambiente, config.clientId, config.clientSecret, config.certificado, config.certificadoSenha]))
		.digest("hex");
	function guard() {
		if (isBradescoMaintenance(clock())) throw new Error("Bradesco em manutenção. As consultas serão retomadas após 03h.");
		if (new Date(config.certificadoValidade) <= clock()) throw new Error("Certificado A1 vencido.");
		const host = BRADESCO_HOSTS[config.ambiente];
		if (!host) throw new Error("Host Bradesco de produção aguarda homologação.");
		return host;
	}
	async function post(path: string, body: string, headers: Record<string, string>) {
		const host = guard();
		agent ??= new Agent({
			pfx: Buffer.from(decryptIntegrationSecret(config.certificado), "base64"),
			passphrase: config.certificadoSenha ? decryptIntegrationSecret(config.certificadoSenha) : undefined,
			keepAlive: false,
		});
		const response = await send(`${host}${path}`, { agent, body, headers });
		if (response.status < 200 || response.status >= 300) {
			const error = z.object({ codigo: z.union([z.string(), z.number()]).optional() }).safeParse(response.data);
			if (response.status === 401) tokens.delete(cacheKey);
			throw new BradescoRequestError(response.status, error.success && error.data.codigo !== undefined ? String(error.data.codigo) : null);
		}
		return response.data;
	}
	async function token() {
		guard();
		const cached = tokens.get(cacheKey);
		if (cached && cached.expiresAt > clock().getTime()) return cached.token;
		const payload = new URLSearchParams({
			grant_type: "client_credentials",
			client_id: config.clientId,
			client_secret: decryptIntegrationSecret(config.clientSecret),
		});
		const result = z
			.object({ access_token: z.string().min(1), expires_in: z.coerce.number().positive().max(86400) })
			.parse(await post(BRADESCO_PATHS.token, payload.toString(), { "Content-Type": "application/x-www-form-urlencoded" }));
		if (tokens.size >= 100) tokens.delete(tokens.keys().next().value!);
		tokens.set(cacheKey, { token: result.access_token, expiresAt: clock().getTime() + Math.max(0, result.expires_in - 60) * 1000 });
		return result.access_token;
	}
	async function request(path: string, body: unknown, txid?: string) {
		return post(path, JSON.stringify(body), {
			"Content-Type": "application/json",
			Authorization: `Bearer ${await token()}`,
			...(txid ? { txId: txid } : {}),
		});
	}
	return {
		validateCredentials: token,
		query: (body: unknown) => request(BRADESCO_PATHS.query, body),
		register: (body: unknown) => request(BRADESCO_PATHS.register, body),
		cancel: (body: unknown) => request(BRADESCO_PATHS.cancel, body),
		alter: (body: unknown, txid: string) => request(BRADESCO_PATHS.alter, body, txid),
	};
}
