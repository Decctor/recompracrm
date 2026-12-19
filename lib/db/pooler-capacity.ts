/**
 * Falta de vaga no pooler do banco (Supavisor). O pooler limita o total de clientes abertos
 * pelas instâncias (200 no compute Micro); numa rajada — disparos de campanha e os status da
 * Meta que voltam deles — as instâncias somam mais que isso e o pooler recusa a conexão com
 * EMAXCONN. A recusa acontece antes de a query chegar ao Postgres: nada foi gravado, e repetir
 * alguns segundos depois, quando a rajada passa, é seguro (incidente de 11/12/2026).
 */

const POOLER_CAPACITY_MARKERS = [
	"emaxconn",
	"max client connections reached",
	"echeckoutfailed",
	"remaining connection slots are reserved",
	"too many clients already",
	"sorry, too many clients",
];

// Postgres: too_many_connections.
const TOO_MANY_CONNECTIONS_SQLSTATE = "53300";

const MAX_CAUSE_DEPTH = 5;

/**
 * Indica se o erro (ou algum `cause` encadeado — o Drizzle embrulha o erro do driver em
 * "Failed query: …") é uma recusa por falta de vaga no pooler/banco.
 */
export function isPoolerCapacityError(error: unknown): boolean {
	let current: unknown = error;
	for (let depth = 0; depth <= MAX_CAUSE_DEPTH && current; depth += 1) {
		if (typeof current === "object") {
			const { message, code } = current as { message?: unknown; code?: unknown };
			if (code === TOO_MANY_CONNECTIONS_SQLSTATE) return true;
			if (typeof message === "string") {
				const normalized = message.toLowerCase();
				if (POOLER_CAPACITY_MARKERS.some((marker) => normalized.includes(marker))) return true;
			}
			current = (current as { cause?: unknown }).cause;
		} else if (typeof current === "string") {
			const normalized = current.toLowerCase();
			return POOLER_CAPACITY_MARKERS.some((marker) => normalized.includes(marker));
		} else {
			return false;
		}
	}
	return false;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Executa `run` e, se ele falhar por falta de vaga no pooler, tenta de novo após cada atraso de
 * `delaysMs` (com jitter de ±50%, para que as instâncias de uma mesma rajada não voltem juntas).
 * Qualquer outro erro, ou o último erro de capacidade, propaga sem mudança.
 *
 * Só para operações que podem rodar de novo sem efeito duplicado: a recusa do pooler vem antes
 * da query, mas em `run` com várias queries as anteriores à recusa já foram aplicadas.
 */
export async function retryOnPoolerCapacity<T>(
	run: () => Promise<T>,
	{
		delaysMs,
		onRetry,
		sleep = defaultSleep,
		random = Math.random,
	}: {
		delaysMs: readonly number[];
		onRetry?: (info: { attempt: number; delayMs: number; error: unknown }) => void;
		sleep?: (ms: number) => Promise<void>;
		random?: () => number;
	},
): Promise<T> {
	for (let attempt = 0; ; attempt += 1) {
		try {
			return await run();
		} catch (error) {
			const baseDelay = delaysMs[attempt];
			if (baseDelay === undefined || !isPoolerCapacityError(error)) throw error;
			const delayMs = Math.round(baseDelay * (0.5 + random()));
			onRetry?.({ attempt: attempt + 1, delayMs, error });
			await sleep(delayMs);
		}
	}
}
