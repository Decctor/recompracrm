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

async function countLinkFailures({ linkId, since }: { linkId: string; since: Date }) {
	const [result] = await db
		.select({ total: count() })
		.from(accessEvents)
		.where(and(eq(accessEvents.tipo, FAILURE_EVENT), gt(accessEvents.dataInsercao, since), sql`${accessEvents.metadados}->>'linkId' = ${linkId}`));
	return result?.total ?? 0;
}

async function releaseAttempt(attemptId: string) {
	await db.delete(accessEvents).where(eq(accessEvents.id, attemptId));
}

/**
 * Limite de tentativas da senha na página do ranking, apoiado em access_events como o enrollment
 * (`lib/access/rate-limit.ts`): sem infraestrutura dedicada.
 *
 * A tentativa é RESERVADA antes de conferir a senha: grava-se a falha primeiro e só depois se conta.
 * Contar antes e gravar depois deixava uma rajada paralela passar inteira pela contagem (500
 * requisições simultâneas leem "0 falhas" e todas testam uma senha). Com a reserva, cada inserção
 * confirmada enxerga pelo menos as que vieram antes dela, então no máximo o limite chega a conferir.
 * Senha certa devolve a reserva (`release`); senha errada a mantém — ela É o registro da falha.
 * Nunca a senha tentada: só de qual link veio a tentativa.
 */
export async function reserveSellerRankingUnlockAttempt({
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
	// O limite por IP só contém quem testa vários links; lido antes da reserva, como antes.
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

	const linkWindowStart = new Date(Date.now() - SELLER_RANKING_UNLOCK_LINK_WINDOW_MINUTES * 60_000);
	const [attempt] = await db
		.insert(accessEvents)
		.values({ tipo: FAILURE_EVENT, organizacaoId, enderecoIp, userAgent, metadados: { linkId } })
		.returning({ id: accessEvents.id });
	// Inclui a própria reserva: com 4 falhas na janela esta é a 5ª tentativa e ainda passa.
	const linkAttempts = await countLinkFailures({ linkId, since: linkWindowStart });
	if (linkAttempts > SELLER_RANKING_UNLOCK_MAX_FAILURES_PER_LINK) {
		// Recusada sem conferir: não conta como falha, para a rajada não estender o bloqueio sozinha.
		await releaseAttempt(attempt.id);
		throw new createHttpError.TooManyRequests("Muitas tentativas com senha errada. Por segurança, tente de novo daqui a uma hora.");
	}

	return {
		/** Tentativas que sobram se esta for uma falha. */
		remainingAttemptsAfterFailure: SELLER_RANKING_UNLOCK_MAX_FAILURES_PER_LINK - linkAttempts,
		release: () => releaseAttempt(attempt.id),
	};
}
