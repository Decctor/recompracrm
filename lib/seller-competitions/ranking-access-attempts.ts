import { recordAccessEvent } from "@/lib/access/events";
import { db } from "@/services/drizzle";
import { accessEvents } from "@/services/drizzle/schema";
import { and, count, eq, gt, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import {
	SELLER_RANKING_UNLOCK_IP_WINDOW_MINUTES,
	SELLER_RANKING_UNLOCK_LINK_WINDOW_MINUTES,
	SELLER_RANKING_UNLOCK_MAX_FAILURES_PER_IP,
	SELLER_RANKING_UNLOCK_MAX_FAILURES_PER_LINK,
} from "./ranking-access";

const FAILURE_EVENT = "RANKING_VENDEDOR_SENHA_FALHA" as const;

/**
 * Limite de tentativas da senha na página do ranking, apoiado em access_events como o enrollment
 * (`lib/access/rate-limit.ts`): sem infraestrutura dedicada. Devolve quantas tentativas o link
 * ainda tem, para a mensagem de erro.
 */
export async function assertSellerRankingUnlockAllowed({ linkId, enderecoIp }: { linkId: string; enderecoIp: string | null }) {
	const linkWindowStart = new Date(Date.now() - SELLER_RANKING_UNLOCK_LINK_WINDOW_MINUTES * 60_000);
	const [linkFailures] = await db
		.select({ total: count() })
		.from(accessEvents)
		.where(and(eq(accessEvents.tipo, FAILURE_EVENT), gt(accessEvents.dataInsercao, linkWindowStart), sql`${accessEvents.metadados}->>'linkId' = ${linkId}`));
	const linkFailureCount = linkFailures?.total ?? 0;
	if (linkFailureCount >= SELLER_RANKING_UNLOCK_MAX_FAILURES_PER_LINK) {
		throw new createHttpError.TooManyRequests("Muitas tentativas com senha errada. Por segurança, tente de novo daqui a uma hora.");
	}

	if (enderecoIp) {
		const ipWindowStart = new Date(Date.now() - SELLER_RANKING_UNLOCK_IP_WINDOW_MINUTES * 60_000);
		const [ipFailures] = await db
			.select({ total: count() })
			.from(accessEvents)
			.where(and(eq(accessEvents.tipo, FAILURE_EVENT), eq(accessEvents.enderecoIp, enderecoIp), gt(accessEvents.dataInsercao, ipWindowStart)));
		if ((ipFailures?.total ?? 0) >= SELLER_RANKING_UNLOCK_MAX_FAILURES_PER_IP) {
			throw new createHttpError.TooManyRequests("Muitas tentativas com senha errada. Aguarde alguns minutos e tente novamente.");
		}
	}

	return { remainingAttempts: SELLER_RANKING_UNLOCK_MAX_FAILURES_PER_LINK - linkFailureCount };
}

export async function recordSellerRankingUnlockFailure({
	organizacaoId,
	linkId,
	enderecoIp,
	userAgent,
}: {
	organizacaoId: string;
	linkId: string;
	enderecoIp: string | null;
	userAgent: string | null;
}) {
	// Nunca a senha tentada: só de qual link veio o erro.
	await recordAccessEvent({ tipo: FAILURE_EVENT, organizacaoId, enderecoIp, userAgent, metadados: { linkId } });
}
