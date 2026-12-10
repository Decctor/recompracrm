import type { DBTransaction } from "@/services/drizzle";
import { cashbackProgramBalances, cashbackProgramTransactions } from "@/services/drizzle/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import createHttpError from "http-errors";

/**
 * Estorno de um resgate que não tem venda: o resgate rápido e a recompensa avulsa do ponto de
 * interação. Um resgate com venda volta pelo cancelamento da venda (`reverseSaleCashback`), que
 * desfaz o resto da venda junto; estornar só o resgate deixaria a venda com um desconto sem origem.
 *
 * O estorno devolve o que o cliente teria hoje se o resgate não tivesse acontecido, nada além:
 * - a parte que saiu de um acúmulo ainda válido volta para ele (mesma validade de antes);
 * - a parte que saiu de um acúmulo já vencido não volta: sem o resgate, ela teria expirado;
 * - a parte que saiu de um acúmulo estornado (venda cancelada) não volta: ela não existe mais;
 * - a parte sem acúmulo de origem (saldo importado, consumido pelo desvio do FIFO) volta ao saldo.
 *
 * O resgate fica `EXPIRADO` (é o que marca "estornado" num RESGATE) e um `CANCELAMENTO` com o valor
 * devolvido registra quem, quando e por quê.
 */

export const STANDALONE_REDEMPTION_REVERSAL_REASON = "ESTORNO_MANUAL";

const EPSILON = 1e-6;

function normalizeValue(value: number) {
	return Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
}

function readRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function readRedemptionConsumption(metadata: unknown) {
	const consumoFifo = readRecord(metadata).consumoFifo;
	if (!Array.isArray(consumoFifo)) return [];
	return consumoFifo.flatMap((item) => {
		const entry = readRecord(item);
		const accumulationTransactionId = entry.accumulationTransactionId;
		const consumedValue = entry.consumedValue;
		if (typeof accumulationTransactionId !== "string" || typeof consumedValue !== "number" || consumedValue <= 0) return [];
		return [{ accumulationTransactionId, consumedValue }];
	});
}

/** Um acúmulo é "estornado" quando a reversão de venda o marcou; a expiração do cron não grava motivo. */
function isReversedAccumulation(source: TRedemptionReversalSource) {
	return source.status === "EXPIRADO" && typeof readRecord(source.metadados).motivoExpiracao === "string";
}

export type TRedemptionReversalSource = {
	id: string;
	status: "ATIVO" | "CONSUMIDO" | "EXPIRADO";
	expiracaoData: Date | null;
	metadados: unknown;
};

export type TRedemptionReversalPlan = {
	/** Partes que voltam a um acúmulo ainda válido. */
	restorations: Array<{ accumulationTransactionId: string; value: number }>;
	/** Parte sem acúmulo de origem: volta só ao saldo. */
	unbackedValue: number;
	restoredValue: number;
	notRestored: Array<{ accumulationTransactionId: string | null; value: number; motivo: "VENCIDO" | "ACUMULO_ESTORNADO" | "ACUMULO_AUSENTE" }>;
	notRestoredValue: number;
};

/** Decide, sem tocar no banco, quanto do resgate volta e para onde. */
export function planRedemptionReversal({
	redemptionValue,
	consumption,
	sources,
	now,
}: {
	redemptionValue: number;
	consumption: Array<{ accumulationTransactionId: string; consumedValue: number }>;
	sources: TRedemptionReversalSource[];
	now: Date;
}): TRedemptionReversalPlan {
	const total = normalizeValue(Math.abs(redemptionValue));
	const sourcesById = new Map(sources.map((source) => [source.id, source]));
	const restorations: TRedemptionReversalPlan["restorations"] = [];
	const notRestored: TRedemptionReversalPlan["notRestored"] = [];

	let backedValue = 0;
	for (const consumed of consumption) {
		// Nunca devolve mais do que o resgate tirou, mesmo com metadados inconsistentes.
		const value = normalizeValue(Math.min(consumed.consumedValue, Math.max(0, total - backedValue)));
		if (value <= EPSILON) continue;
		backedValue = normalizeValue(backedValue + value);

		const source = sourcesById.get(consumed.accumulationTransactionId);
		if (!source) {
			notRestored.push({ accumulationTransactionId: consumed.accumulationTransactionId, value, motivo: "ACUMULO_AUSENTE" });
		} else if (isReversedAccumulation(source)) {
			notRestored.push({ accumulationTransactionId: source.id, value, motivo: "ACUMULO_ESTORNADO" });
		} else if (source.status === "EXPIRADO" || (source.expiracaoData && source.expiracaoData.getTime() <= now.getTime())) {
			notRestored.push({ accumulationTransactionId: source.id, value, motivo: "VENCIDO" });
		} else {
			restorations.push({ accumulationTransactionId: source.id, value });
		}
	}

	const unbackedValue = normalizeValue(Math.max(0, total - backedValue));
	const restoredValue = normalizeValue(restorations.reduce((sum, item) => sum + item.value, 0) + unbackedValue);
	const notRestoredValue = normalizeValue(notRestored.reduce((sum, item) => sum + item.value, 0));
	return { restorations, unbackedValue, restoredValue, notRestored, notRestoredValue };
}

export async function reverseStandaloneRedemption({
	tx,
	organizationId,
	transactionId,
	reason,
	author,
	now = new Date(),
}: {
	tx: DBTransaction;
	organizationId: string;
	transactionId: string;
	reason: string;
	author: { id: string; nome: string };
	now?: Date;
}) {
	// Trava a linha: dois cliques ou duas abas não podem devolver o mesmo resgate duas vezes.
	const [redemption] = await tx
		.select()
		.from(cashbackProgramTransactions)
		.where(and(eq(cashbackProgramTransactions.id, transactionId), eq(cashbackProgramTransactions.organizacaoId, organizationId)))
		.for("update");
	if (!redemption) throw new createHttpError.NotFound("Transação não encontrada.");
	if (redemption.tipo !== "RESGATE") throw new createHttpError.BadRequest("Só resgates podem ser estornados.");
	if (redemption.vendaId)
		throw new createHttpError.Conflict("Este resgate pertence a uma venda. Para estorná-lo, cancele a venda: o resgate volta junto com o resto dela.");
	if (redemption.status !== "ATIVO") throw new createHttpError.Conflict("Este resgate já foi estornado.");

	const consumption = readRedemptionConsumption(redemption.metadados);
	const sourceIds = [...new Set(consumption.map((item) => item.accumulationTransactionId))];
	const sources =
		sourceIds.length === 0
			? []
			: await tx
					.select({
						id: cashbackProgramTransactions.id,
						status: cashbackProgramTransactions.status,
						expiracaoData: cashbackProgramTransactions.expiracaoData,
						metadados: cashbackProgramTransactions.metadados,
					})
					.from(cashbackProgramTransactions)
					.where(
						and(
							inArray(cashbackProgramTransactions.id, sourceIds),
							eq(cashbackProgramTransactions.organizacaoId, organizationId),
							eq(cashbackProgramTransactions.clienteId, redemption.clienteId),
							eq(cashbackProgramTransactions.tipo, "ACÚMULO"),
						),
					)
					.for("update");

	const plan = planRedemptionReversal({ redemptionValue: redemption.valor, consumption, sources, now });

	const [balance] = await tx
		.select()
		.from(cashbackProgramBalances)
		.where(
			and(
				eq(cashbackProgramBalances.clienteId, redemption.clienteId),
				eq(cashbackProgramBalances.programaId, redemption.programaId),
				eq(cashbackProgramBalances.organizacaoId, organizationId),
			),
		)
		.for("update");
	if (!balance) throw new createHttpError.NotFound("Saldo de cashback do cliente não encontrado.");

	for (const restoration of plan.restorations) {
		await tx
			.update(cashbackProgramTransactions)
			.set({
				valorRestante: sql`${cashbackProgramTransactions.valorRestante} + ${restoration.value}`,
				// Um acúmulo válido que o resgate esgotou (CONSUMIDO) volta a ter saldo.
				status: "ATIVO",
				dataAtualizacao: now,
			})
			.where(eq(cashbackProgramTransactions.id, restoration.accumulationTransactionId));
	}

	const previousBalance = balance.saldoValorDisponivel;
	const newBalance = normalizeValue(previousBalance + plan.restoredValue);
	await tx
		.update(cashbackProgramBalances)
		.set({
			saldoValorDisponivel: newBalance,
			saldoValorResgatadoTotal: Math.max(0, normalizeValue(balance.saldoValorResgatadoTotal - plan.restoredValue)),
			dataAtualizacao: now,
		})
		.where(eq(cashbackProgramBalances.id, balance.id));

	const estorno = {
		motivo: STANDALONE_REDEMPTION_REVERSAL_REASON,
		justificativa: reason,
		autorId: author.id,
		autorNome: author.nome,
		data: now.toISOString(),
		valorDevolvido: plan.restoredValue,
		valorNaoDevolvido: plan.notRestoredValue,
		naoDevolvido: plan.notRestored,
	};

	const [reversal] = await tx
		.insert(cashbackProgramTransactions)
		.values({
			organizacaoId: organizationId,
			clienteId: redemption.clienteId,
			vendaId: null,
			vendaValor: redemption.vendaValor,
			programaId: redemption.programaId,
			tipo: "CANCELAMENTO",
			status: "ATIVO",
			valor: plan.restoredValue,
			valorRestante: 0,
			saldoValorAnterior: previousBalance,
			saldoValorPosterior: newBalance,
			expiracaoData: null,
			operadorId: author.id,
			operadorVendedorId: redemption.operadorVendedorId,
			campanhaId: redemption.campanhaId,
			resgateRecompensaId: redemption.resgateRecompensaId,
			resgateRecompensaValor: redemption.resgateRecompensaValor,
			resgateRecompensaDescricao: redemption.resgateRecompensaDescricao,
			dataInsercao: now,
			metadados: { transacaoOrigemId: redemption.id, ...estorno },
		})
		.returning({ id: cashbackProgramTransactions.id });
	if (!reversal) throw new createHttpError.InternalServerError("Erro ao registrar o estorno do resgate.");

	await tx
		.update(cashbackProgramTransactions)
		.set({
			status: "EXPIRADO",
			metadados: {
				...readRecord(redemption.metadados),
				motivoExpiracao: STANDALONE_REDEMPTION_REVERSAL_REASON,
				estorno: { ...estorno, transacaoEstornoId: reversal.id },
			},
			dataAtualizacao: now,
		})
		.where(eq(cashbackProgramTransactions.id, redemption.id));

	return {
		reversalTransactionId: reversal.id,
		clientId: redemption.clienteId,
		restoredValue: plan.restoredValue,
		notRestoredValue: plan.notRestoredValue,
		previousBalance,
		newBalance,
	};
}

/** Leitura do estorno gravado no resgate, para as telas. `null` quando o resgate não foi estornado à mão. */
export function readRedemptionReversal(metadata: unknown) {
	const estorno = readRecord(readRecord(metadata).estorno);
	if (typeof estorno.data !== "string") return null;
	return {
		justificativa: typeof estorno.justificativa === "string" ? estorno.justificativa : null,
		autorNome: typeof estorno.autorNome === "string" ? estorno.autorNome : null,
		data: estorno.data,
		valorDevolvido: typeof estorno.valorDevolvido === "number" ? estorno.valorDevolvido : null,
		valorNaoDevolvido: typeof estorno.valorNaoDevolvido === "number" ? estorno.valorNaoDevolvido : null,
	};
}
