import { db, type DBTransaction } from "@/services/drizzle";
import { sellerCompetitionPeriods, type TSellerCompetitionEntity } from "@/services/drizzle/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { buildCompetitionPeriods } from "./periods";

type TExecutor = typeof db | DBTransaction;

/**
 * Deixa as linhas de período da competição iguais à regra: cria os que já começaram, corrige o fim
 * e apaga os que deixaram de existir depois de uma edição. Períodos apurados nunca são tocados —
 * a edição da competição já recusa mudanças que os contradigam.
 */
export async function reconcileCompetitionPeriods({
	executor = db,
	competition,
	now = new Date(),
}: {
	executor?: TExecutor;
	competition: Pick<TSellerCompetitionEntity, "id" | "organizacaoId" | "recorrencia" | "dataInicio" | "dataFim" | "dataPublicacao" | "dataCancelamento">;
	now?: Date;
}) {
	const desired =
		competition.dataPublicacao && !competition.dataCancelamento
			? buildCompetitionPeriods({ recorrencia: competition.recorrencia, dataInicio: competition.dataInicio, dataFim: competition.dataFim, until: now })
			: [];
	const existing = await executor
		.select({ id: sellerCompetitionPeriods.id, inicio: sellerCompetitionPeriods.inicio, fim: sellerCompetitionPeriods.fim, dataApuracao: sellerCompetitionPeriods.dataApuracao })
		.from(sellerCompetitionPeriods)
		.where(eq(sellerCompetitionPeriods.competicaoId, competition.id));

	const desiredByStart = new Map(desired.map((period) => [period.inicio.getTime(), period]));
	const existingByStart = new Map(existing.map((period) => [period.inicio.getTime(), period]));

	const staleIds = existing.filter((period) => !period.dataApuracao && !desiredByStart.has(period.inicio.getTime())).map((period) => period.id);
	if (staleIds.length > 0) {
		await executor
			.delete(sellerCompetitionPeriods)
			.where(and(inArray(sellerCompetitionPeriods.id, staleIds), isNull(sellerCompetitionPeriods.dataApuracao)));
	}

	for (const period of existing) {
		if (period.dataApuracao) continue;
		const target = desiredByStart.get(period.inicio.getTime());
		if (target && target.fim.getTime() !== period.fim.getTime()) {
			await executor
				.update(sellerCompetitionPeriods)
				.set({ fim: target.fim })
				.where(and(eq(sellerCompetitionPeriods.id, period.id), isNull(sellerCompetitionPeriods.dataApuracao)));
		}
	}

	const missing = desired.filter((period) => !existingByStart.has(period.inicio.getTime()));
	if (missing.length > 0) {
		await executor
			.insert(sellerCompetitionPeriods)
			.values(missing.map((period) => ({ organizacaoId: competition.organizacaoId, competicaoId: competition.id, inicio: period.inicio, fim: period.fim })))
			.onConflictDoNothing({ target: [sellerCompetitionPeriods.competicaoId, sellerCompetitionPeriods.inicio] });
	}

	return { created: missing.length, removed: staleIds.length };
}
