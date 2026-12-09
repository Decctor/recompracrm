import createHttpError from "http-errors";
import { lt, sql } from "drizzle-orm";
import { db as defaultDb, type DB } from "@/services/drizzle";
import { rateLimitCounters } from "@/services/drizzle/schema";

/** Início da janela fixa que contém `now`. */
export function rateLimitWindow(now: Date, windowMs: number) {
	const start = Math.floor(now.getTime() / windowMs) * windowMs;
	return { inicio: new Date(start), fim: new Date(start + windowMs) };
}

/**
 * Conta um uso de `key` na janela atual e diz se ainda cabe em `limit`. O incremento é um upsert
 * atômico no Postgres: vale entre instâncias, ao contrário de um contador em memória.
 */
export async function consumeRateLimit({
	key,
	limit,
	windowMs,
	now = new Date(),
	db = defaultDb,
}: {
	key: string;
	limit: number;
	windowMs: number;
	now?: Date;
	db?: DB;
}) {
	const window = rateLimitWindow(now, windowMs);
	const [row] = await db
		.insert(rateLimitCounters)
		.values({ chave: key, janelaInicio: window.inicio, contagem: 1, expiraEm: window.fim })
		.onConflictDoUpdate({
			target: [rateLimitCounters.chave, rateLimitCounters.janelaInicio],
			set: { contagem: sql`${rateLimitCounters.contagem} + 1` },
		})
		.returning({ contagem: rateLimitCounters.contagem });
	// Limpeza preguiçosa: de vez em quando, apaga janelas vencidas (falha aqui não importa).
	if (Math.random() < 0.02)
		await db
			.delete(rateLimitCounters)
			.where(lt(rateLimitCounters.expiraEm, now))
			.catch(() => undefined);
	return {
		permitido: row.contagem <= limit,
		restante: Math.max(0, limit - row.contagem),
		tentarEmSegundos: Math.max(1, Math.ceil((window.fim.getTime() - now.getTime()) / 1000)),
	};
}

/** Lança 429 com uma mensagem em português quando `key` passou do limite. */
export async function assertRateLimit(input: Parameters<typeof consumeRateLimit>[0] & { message: string }) {
	const result = await consumeRateLimit(input);
	if (!result.permitido) {
		const minutes = Math.ceil(result.tentarEmSegundos / 60);
		throw new createHttpError.TooManyRequests(`${input.message} Tente de novo em ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`);
	}
	return result;
}
