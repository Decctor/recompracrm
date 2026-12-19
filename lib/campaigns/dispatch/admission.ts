import { db } from "@/services/drizzle";
import { type TCampaignDispatchEntity, campaignDispatches } from "@/services/drizzle/schema";
import { and, eq, gt, or, sql } from "drizzle-orm";

/**
 * Teto de disparos em massa (agendados e recorrentes) enviando ao mesmo tempo, somando todas as
 * organizações. A fila (Vercel Queues, push) não limita a concorrência dos consumers: cada disparo
 * abre até CAMPAIGN_DISPATCH_MAX_SEND_WORKERS instâncias, cada uma com seu pool, e as conexões
 * crescem com o número de campanhas simultâneas até o Supavisor recusar clientes (limite de 200;
 * incidente de 11/12/2026, três disparos às 16:00). Com o teto, o consumo dos envios fica limitado
 * qualquer que seja o número de campanhas; as que passarem do teto esperam na própria fila.
 *
 * Disparos de EVENTO (um destinatário cada, já em lotes por mensagem) não entram no teto.
 */
export const CAMPAIGN_DISPATCH_MAX_ACTIVE_BULK = 3;

// Um disparo ativo grava `data_atualizacao` a cada destinatário registrado. Sem gravação nesta
// janela, ele não ocupa vaga (consumer morto, continuação ainda na fila).
const ACTIVE_HEARTBEAT_WINDOW_MS = 2 * 60_000;

// Espera antes de tentar de novo, com jitter para os workers do mesmo disparo não voltarem juntos.
const DEFER_BASE_SECONDS = 30;
const DEFER_JITTER_SECONDS = 15;

export function resolveCampaignDispatchDeferDelaySeconds(random: () => number = Math.random) {
	return DEFER_BASE_SECONDS + Math.floor(random() * DEFER_JITTER_SECONDS);
}

export function isBulkCampaignDispatch(dispatch: Pick<TCampaignDispatchEntity, "origem">) {
	return dispatch.origem !== "EVENTO";
}

/**
 * Tenta ocupar uma vaga e marca o disparo como ENVIANDO na mesma instrução. Admite quando o
 * próprio disparo já está ativo (outro worker dele já entrou) ou quando há vaga. Devolve `false`
 * quando o teto está cheio — o chamador republica a mensagem com atraso.
 *
 * O teto é suave: a contagem e a gravação são uma instrução só, mas duas instruções concorrentes
 * em READ COMMITTED podem ver a mesma vaga livre. O excesso possível é de poucos disparos por
 * instante, não cresce com o número de campanhas.
 */
export async function admitBulkCampaignDispatch({
	dispatchId,
	maxActive = CAMPAIGN_DISPATCH_MAX_ACTIVE_BULK,
	now = new Date(),
}: {
	dispatchId: string;
	maxActive?: number;
	now?: Date;
}): Promise<boolean> {
	const activeSince = new Date(now.getTime() - ACTIVE_HEARTBEAT_WINDOW_MS);
	const admitted = await db
		.update(campaignDispatches)
		.set({ status: "ENVIANDO", dataAtualizacao: now })
		.where(
			and(
				eq(campaignDispatches.id, dispatchId),
				or(
					and(eq(campaignDispatches.status, "ENVIANDO"), gt(campaignDispatches.dataAtualizacao, activeSince)),
					sql`(
						SELECT count(*) FROM ${campaignDispatches} d
						WHERE d.status = 'ENVIANDO'
							AND d.origem <> 'EVENTO'
							AND d.data_atualizacao > ${activeSince.toISOString()}::timestamp
							AND d.id <> ${dispatchId}
					) < ${maxActive}`,
				),
			),
		)
		.returning({ id: campaignDispatches.id });
	return admitted.length > 0;
}
