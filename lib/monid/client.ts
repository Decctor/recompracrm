/*
 * Transporte da Monid: consulta o preço (`/inspect`), executa (`/run`), acompanha execuções
 * assíncronas e controla o orçamento (chamadas e custo reservados antes de executar). Nenhum erro
 * do provedor, cabeçalho ou chave escapa pelas exceções. Os adaptadores (Maps, Instagram, web,
 * Receita) ficam por cima e não falam HTTP.
 */

export type TJson = Record<string, unknown>;
export type TMonidProvider = "exa" | "apify" | "litescrape" | "anyapi" | "serpapi" | "tinyfish" | "dataforseo" | "api.strale.io";
export type TMonidTransportOptions = {
	apiKey: string;
	signal: AbortSignal;
	fetch?: typeof fetch;
	maxCalls?: number;
	maxCostUsd?: number;
	/**
	 * Limite de cada requisição. Provedores síncronos (Google Maps) seguram o `/run` até responder, e a
	 * fila da Monid já levou minutos: quem roda em segundo plano pode esperar mais que quem tem alguém
	 * olhando a tela. Padrão: 25 s.
	 */
	requestTimeoutMs?: number;
};
export type TRunInput = { body?: TJson; queryParams?: TJson };

/** No provider error payloads, request headers or keys escape through exceptions. */
export class MonidError extends Error {
	constructor(
		public readonly code: "AUTH" | "HTTP" | "PROVIDER" | "TIMEOUT" | "LIMIT" | "PRICE" | "RESPONSE" | "BLOCKED",
		/** A requisição não chegou a uma resposta final (limite da requisição, 5xx, 409, 429): repetir pode dar certo. */
		public readonly retryable = false,
	) {
		super(`Não foi possível consultar as fontes da pesquisa (${code}).`);
	}
}

/** Tentativas do mesmo `/run` (mesma chave de idempotência) antes de desistir; o prazo da pesquisa limita antes. */
const RUN_ATTEMPTS = 6;

function isRetryableStatus(status: number) {
	return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
}

/** Current Monid price format. Search is tiered only above ten results; we request five. */
export function monidPrice(price: TJson, resultLimit = 5, input: TJson = {}): number {
	if (price?.type === "PER_UNIT_MATRIX") {
		const variants = price.variants;
		if (!Array.isArray(variants)) throw new MonidError("PRICE");
		// `when: { route: false }` é a variante sem o campo (o provedor escolhe a fonte).
		const variant = variants.find((v: TJson) => v.when && Object.entries(v.when as TJson).every(([key, value]) => (input[key] ?? false) === value));
		if (!variant) throw new MonidError("PRICE");
		const listed = monidPrice(variant.price as TJson, resultLimit, input);
		// Sem rota fixa, o provedor cobra o que a fonte escolhida cobrar, até `max_cost_usd`: reserva o teto.
		const ceiling = input.max_cost_usd;
		return typeof ceiling === "number" && Number.isFinite(ceiling) && ceiling > listed ? ceiling : listed;
	}
	let base = price;
	if (price.type === "TIERED") {
		base = price.default as TJson;
		if (
			!Array.isArray(price.tiers) ||
			price.tiers.some((tier) => {
				const selector = (tier as TJson).selector as TJson | undefined;
				return (
					!selector || selector.key !== "numResults" || selector.in !== "body" || typeof selector.offset !== "number" || selector.offset < resultLimit
				);
			})
		)
			throw new MonidError("PRICE");
	}
	const amount = base?.amount;
	const value = typeof amount === "number" ? amount : (amount as TJson | undefined)?.value;
	const currency = typeof amount === "number" ? base.currency : (amount as TJson | undefined)?.currency;
	if (
		!["PER_CALL", "PER_RESULT"].includes(String(base?.type)) ||
		currency !== "USD" ||
		typeof value !== "number" ||
		!Number.isFinite(value) ||
		value < 0
	)
		throw new MonidError("PRICE");
	if (!Number.isInteger(resultLimit) || resultLimit < 1 || resultLimit > 20) throw new MonidError("PRICE");
	if (base.type === "PER_CALL") return value;
	const flat = base.flatFee as TJson | number | undefined;
	const fee = flat === undefined ? 0 : typeof flat === "number" ? flat : flat.value;
	if (typeof fee !== "number" || !Number.isFinite(fee) || fee < 0 || (typeof flat === "object" && flat.currency !== "USD"))
		throw new MonidError("PRICE");
	return value * resultLimit + fee;
}

export function createMonidTransport(options: TMonidTransportOptions) {
	const requestFetch = options.fetch ?? fetch;
	const prices = new Map<string, number>();
	let attempts = 0,
		calls = 0,
		cost = 0;
	const maxCalls = options.maxCalls ?? 8;
	const maxCost = options.maxCostUsd ?? 0.05;

	async function request(path: string, body?: TJson, headers: Record<string, string> = {}, signal: AbortSignal = options.signal) {
		try {
			const response = await requestFetch(`https://api.monid.ai/v1${path}`, {
				method: body ? "POST" : "GET",
				headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json", ...headers },
				body: body ? JSON.stringify(body) : undefined,
				signal: AbortSignal.any([signal, AbortSignal.timeout(options.requestTimeoutMs ?? 25_000)]),
				redirect: "error",
			});
			if (!response.ok) throw new MonidError(response.status === 401 || response.status === 403 ? "AUTH" : "HTTP", isRetryableStatus(response.status));
			if (!response.body) throw new MonidError("RESPONSE");
			const reader = response.body.getReader();
			const chunks: Uint8Array[] = [];
			let bytes = 0;
			try {
				while (true) {
					const part = await reader.read();
					if (part.done) break;
					bytes += part.value.byteLength;
					if (bytes > 512_000) throw new MonidError("RESPONSE");
					chunks.push(part.value);
				}
			} finally {
				await reader.cancel().catch(() => undefined);
			}
			const data = JSON.parse(Buffer.concat(chunks).toString("utf8")) as TJson;
			return { data, status: response.status };
		} catch (error) {
			if (error instanceof MonidError) throw error;
			// Sem o prazo geral estourado (nem a chamada abandonada), foi o limite desta requisição ou a
			// rede: a execução pode seguir viva.
			throw signal.aborted ? new MonidError("TIMEOUT") : new MonidError("HTTP", true);
		}
	}

	function wait(ms: number, signal: AbortSignal) {
		return new Promise<void>((resolve, reject) => {
			const timer = setTimeout(done, ms);
			function done() {
				signal.removeEventListener("abort", aborted);
				resolve();
			}
			function aborted() {
				clearTimeout(timer);
				reject(new MonidError("TIMEOUT"));
			}
			if (signal.aborted) aborted();
			else signal.addEventListener("abort", aborted, { once: true });
		});
	}

	/**
	 * `/run` com chave de idempotência. Provedores síncronos seguram a requisição até responder, e a
	 * fila da Monid já levou minutos: o CloudFront corta a espera (504) ou o nosso limite por
	 * requisição estoura enquanto a execução continua. Repetir com a mesma chave devolve essa execução
	 * (ou espera por ela) em vez de começar, e cobrar, outra.
	 */
	async function startRun(body: TJson, signal: AbortSignal) {
		const idempotencyKey = crypto.randomUUID();
		for (let attempt = 1; ; attempt++) {
			try {
				return await request("/run", body, { "Idempotency-Key": idempotencyKey }, signal);
			} catch (error) {
				if (!(error instanceof MonidError) || !error.retryable || attempt >= RUN_ATTEMPTS) throw error;
				await wait(1000 * attempt, signal);
			}
		}
	}

	async function executeRaw(
		providerName: TMonidProvider,
		endpoint: string,
		input: TRunInput,
		resultLimit: number,
		/**
		 * Resposta do provedor que significa "não existe" (vira `null`, não erro). `meter` soma o preço da
		 * chamada. `signal` abandona só esta chamada (outra fonte respondeu antes); o custo já reservado fica.
		 */
		{ notFound, meter, signal: callSignal }: { notFound?: (provider: TJson) => boolean; meter?: { usd: number }; signal?: AbortSignal } = {},
	) {
		const signal = callSignal ? AbortSignal.any([options.signal, callSignal]) : options.signal;
		// Tools can execute concurrently: reserve the count before any await.
		if (++attempts > maxCalls) throw new MonidError("LIMIT");
		const priceKey = `${providerName}:${endpoint}:${resultLimit}`;
		let price = prices.get(priceKey);
		if (price === undefined) {
			const inspected = await request("/inspect", { provider: providerName, endpoint }, {}, signal);
			price = monidPrice(inspected.data.price as TJson, resultLimit, input.body ?? input.queryParams ?? {});
			prices.set(priceKey, price);
		}
		if (cost + price > maxCost + Number.EPSILON) throw new MonidError("LIMIT");
		cost += price; // Reserve before execution, including failures with uncertain fulfillment.
		if (meter) meter.usd += price;
		calls++;
		let response = await startRun({ provider: providerName, endpoint, input }, signal);
		// Um controle do workspace (saldo da carteira, orçamento) recusou a chamada antes do provedor.
		// Sem isso o erro virava RESPONSE e uma carteira vazia degradava toda pesquisa sem rastro.
		if (response.data.status === "BLOCKED") {
			console.error("[MONID] chamada recusada pelo workspace", providerName, endpoint, String(response.data.reason ?? "").slice(0, 300));
			throw new MonidError("BLOCKED");
		}
		if (response.status === 202) {
			const runId = response.data.runId;
			if (typeof runId !== "string" || !/^[\w-]{1,200}$/.test(runId)) throw new MonidError("RESPONSE");
			while (true) {
				await wait(1000, signal);
				try {
					response = await request(`/runs/${encodeURIComponent(runId)}`, undefined, {}, signal);
				} catch (error) {
					// Uma consulta que falhou não encerra a execução; a próxima volta tenta de novo.
					if (error instanceof MonidError && error.retryable) continue;
					throw error;
				}
				if (response.data.status === "COMPLETED") break;
				if (response.data.status === "BLOCKED") throw new MonidError("BLOCKED");
				if (["FAILED", "STOPPED", "TIMED_OUT", "CANCELLED", "CANCELED", "EXPIRED"].includes(String(response.data.status)))
					throw new MonidError("PROVIDER");
			}
		}
		const provider = response.data.providerResponse as TJson | undefined;
		if (notFound && provider && notFound(provider)) return null;
		if (typeof provider?.httpStatus === "number" && provider.httpStatus >= 400) throw new MonidError("PROVIDER");
		const output = response.data.output;
		const payload = output && typeof output === "object" && !Array.isArray(output) ? ((output as TJson).body ?? output) : output;
		try {
			return typeof payload === "string" ? (JSON.parse(payload) as unknown) : payload;
		} catch {
			throw new MonidError("RESPONSE");
		}
	}

	return {
		executeRaw,
		usage: () => ({ chamadasFerramentas: calls, custoFerramentasEstimadoUsd: cost }),
	};
}
export type TMonidTransport = ReturnType<typeof createMonidTransport>;
