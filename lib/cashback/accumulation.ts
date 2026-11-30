import type { DBTransaction } from "@/services/drizzle";
import { cashbackProgramBalances, cashbackProgramTransactions } from "@/services/drizzle/schema";
import dayjs from "dayjs";
import { and, eq, sql } from "drizzle-orm";

/**
 * Motivo gravado em `metadados.motivoExpiracao` dos ACÚMULOs revertidos por reatribuição de
 * cliente da venda. As guardas de idempotência ignoram essas linhas: a venda mudou de dono, e o
 * novo cliente (ou o antigo, num vai-e-volta) precisa poder acumular de novo. Expiração natural
 * e cancelamento de venda não carregam este motivo e continuam bloqueando.
 */
export const SALE_CLIENT_REASSIGNMENT_CASHBACK_REASON = "VENDA_REATRIBUIDA";

export const notReversedByClientReassignment = () =>
	sql`coalesce(${cashbackProgramTransactions.metadados}->>'motivoExpiracao', '') <> ${SALE_CLIENT_REASSIGNMENT_CASHBACK_REASON}`;

/**
 * Motivo dos ACÚMULOs estornados porque a venda deixou de ser confirmada sem ser cancelada (pedido
 * Bling atendido devolvido para "Em digitação"). Também não bloqueia a guarda: se a venda voltar a
 * valer, ela acumula de novo — descontado o que o cliente já consumiu das rodadas estornadas.
 */
export const SALE_UNCONFIRMED_CASHBACK_REASON = "VENDA_DESCONFIRMADA";

const blocksReaccumulation = () =>
	sql`coalesce(${cashbackProgramTransactions.metadados}->>'motivoExpiracao', '') not in (${SALE_CLIENT_REASSIGNMENT_CASHBACK_REASON}, ${SALE_UNCONFIRMED_CASHBACK_REASON})`;

type TProgramSnapshot = {
	id: string;
	acumuloTipo: string;
	acumuloValor: number;
	acumuloRegraValorMinimo: number;
	expiracaoRegraValidadeValor: number;
};

/**
 * `accrualBase`: parte da venda que pontua pelas regras por forma de pagamento
 * (lib/cashback/payment-accrual.ts). O mínimo do programa continua valendo sobre o total da venda.
 */
export function calculateAccumulatedCashbackValue({
	accumulationType,
	accumulationValue,
	minimumSaleValue,
	saleValue,
	accrualBase,
}: {
	accumulationType: string;
	accumulationValue: number;
	minimumSaleValue: number;
	saleValue: number;
	accrualBase?: number | null;
}) {
	if (saleValue < minimumSaleValue) return 0;
	// Só com regras: sem `accrualBase`, um FIXO sobre venda de valor zero segue pontuando como antes.
	if (accrualBase != null && accrualBase <= 0) return 0;
	const base = accrualBase ?? saleValue;
	if (accumulationType === "FIXO") return accumulationValue;
	if (accumulationType === "PERCENTUAL") return (base * accumulationValue) / 100;
	return 0;
}

export async function ensureCashbackBalanceForClient({
	tx,
	orgId,
	clientId,
	programId,
}: {
	tx: DBTransaction;
	orgId: string;
	clientId: string;
	programId: string;
}) {
	const existingBalance = await tx.query.cashbackProgramBalances.findFirst({
		where: (fields, { and, eq }) => and(eq(fields.organizacaoId, orgId), eq(fields.clienteId, clientId), eq(fields.programaId, programId)),
	});

	if (existingBalance) return existingBalance;

	const insertedBalance = await tx
		.insert(cashbackProgramBalances)
		.values({
			organizacaoId: orgId,
			clienteId: clientId,
			programaId: programId,
			saldoValorDisponivel: 0,
			saldoValorAcumuladoTotal: 0,
			saldoValorResgatadoTotal: 0,
		})
		.returning();

	return insertedBalance[0]!;
}

function normalizeCashbackValue(value: number) {
	return Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
}

/**
 * O que o cliente ficou das rodadas desta venda estornadas por desconfirmação: o acúmulo original
 * menos o estorno. Sobra quando ele já tinha gasto parte antes do estorno — o estorno só leva o
 * saldo restante —, e é descontado do novo acúmulo para a venda não pagar duas vezes.
 * O CANCELAMENTO de acúmulo é negativo; o de resgate restaurado (positivo) não entra.
 */
async function getCashbackKeptFromUnconfirmedRounds({
	tx,
	orgId,
	clientId,
	saleId,
}: {
	tx: DBTransaction;
	orgId: string;
	clientId: string;
	saleId: string;
}) {
	const [row] = await tx
		.select({ kept: sql<number>`coalesce(sum(${cashbackProgramTransactions.valor}), 0)::double precision` })
		.from(cashbackProgramTransactions)
		.where(
			and(
				eq(cashbackProgramTransactions.organizacaoId, orgId),
				eq(cashbackProgramTransactions.vendaId, saleId),
				eq(cashbackProgramTransactions.clienteId, clientId),
				sql`(
					(${cashbackProgramTransactions.tipo} = 'ACÚMULO' and ${cashbackProgramTransactions.metadados}->>'motivoExpiracao' = ${SALE_UNCONFIRMED_CASHBACK_REASON})
					or (${cashbackProgramTransactions.tipo} = 'CANCELAMENTO' and ${cashbackProgramTransactions.valor} < 0 and ${cashbackProgramTransactions.metadados}->>'motivo' = ${SALE_UNCONFIRMED_CASHBACK_REASON})
				)`,
			),
		);
	return Math.max(0, row?.kept ?? 0);
}

export async function accumulateCashbackForClient({
	tx,
	orgId,
	clientId,
	saleId,
	saleValue,
	operatorId,
	operatorSellerId,
	program,
	accumulationValueOverride,
	accrualBase,
	createdAt,
	metadata,
}: {
	tx: DBTransaction;
	orgId: string;
	clientId: string;
	saleId: string | null;
	saleValue: number;
	operatorId?: string | null;
	operatorSellerId?: string | null;
	program: TProgramSnapshot;
	accumulationValueOverride?: number | null;
	/** Base pelas regras por forma de pagamento; ausente = o total da venda. */
	accrualBase?: number | null;
	createdAt?: Date;
	metadata?: Record<string, unknown>;
}) {
	const balance = await ensureCashbackBalanceForClient({
		tx,
		orgId,
		clientId,
		programId: program.id,
	});

	// Guarda de idempotência na fonte: uma venda acumula no máximo uma vez POR CLIENTE
	// (comprador e parceiro são acúmulos legítimos distintos na mesma venda). Protege contra
	// caminhos concorrentes (import, confirmação, entrega) e replays de eventos de webhook.
	if (saleId) {
		const existingAccumulation = await tx.query.cashbackProgramTransactions.findFirst({
			where: and(
				eq(cashbackProgramTransactions.organizacaoId, orgId),
				eq(cashbackProgramTransactions.vendaId, saleId),
				eq(cashbackProgramTransactions.clienteId, clientId),
				eq(cashbackProgramTransactions.tipo, "ACÚMULO"),
				blocksReaccumulation(),
			),
			columns: { id: true },
		});
		if (existingAccumulation) {
			return {
				accumulatedValue: 0,
				previousAvailableBalance: balance.saldoValorDisponivel,
				newAvailableBalance: balance.saldoValorDisponivel,
				newAccumulatedBalance: balance.saldoValorAcumuladoTotal,
				transactionId: existingAccumulation.id,
				alreadyProcessed: true,
			};
		}
	}

	const accumulationValueToUse = accumulationValueOverride ?? program.acumuloValor;
	const calculatedValue = calculateAccumulatedCashbackValue({
		accumulationType: program.acumuloTipo,
		accumulationValue: accumulationValueToUse,
		minimumSaleValue: program.acumuloRegraValorMinimo,
		saleValue,
		accrualBase,
	});
	const keptFromUnconfirmedRounds = saleId ? await getCashbackKeptFromUnconfirmedRounds({ tx, orgId, clientId, saleId }) : 0;
	const accumulatedValue = Math.max(0, normalizeCashbackValue(calculatedValue - keptFromUnconfirmedRounds));

	if (accumulatedValue <= 0) {
		return {
			accumulatedValue: 0,
			previousAvailableBalance: balance.saldoValorDisponivel,
			newAvailableBalance: balance.saldoValorDisponivel,
			newAccumulatedBalance: balance.saldoValorAcumuladoTotal,
			transactionId: null as string | null,
			alreadyProcessed: false,
		};
	}

	const previousAvailableBalance = balance.saldoValorDisponivel;
	const newAvailableBalance = previousAvailableBalance + accumulatedValue;
	const newAccumulatedBalance = balance.saldoValorAcumuladoTotal + accumulatedValue;
	const timestamp = createdAt ?? new Date();

	await tx
		.update(cashbackProgramBalances)
		.set({
			saldoValorDisponivel: newAvailableBalance,
			saldoValorAcumuladoTotal: newAccumulatedBalance,
			dataAtualizacao: timestamp,
		})
		.where(
			and(
				eq(cashbackProgramBalances.organizacaoId, orgId),
				eq(cashbackProgramBalances.clienteId, clientId),
				eq(cashbackProgramBalances.programaId, program.id),
			),
		);

	const insertedTransaction = await tx
		.insert(cashbackProgramTransactions)
		.values({
			organizacaoId: orgId,
			clienteId: clientId,
			vendaId: saleId,
			vendaValor: saleValue,
			programaId: program.id,
			tipo: "ACÚMULO",
			status: "ATIVO",
			valor: accumulatedValue,
			valorRestante: accumulatedValue,
			saldoValorAnterior: previousAvailableBalance,
			saldoValorPosterior: newAvailableBalance,
			expiracaoData: dayjs(timestamp).add(program.expiracaoRegraValidadeValor, "day").toDate(),
			dataInsercao: timestamp,
			operadorId: operatorId ?? null,
			operadorVendedorId: operatorSellerId ?? null,
			metadados: metadata ?? null,
		})
		.returning({ id: cashbackProgramTransactions.id });

	return {
		accumulatedValue,
		previousAvailableBalance,
		newAvailableBalance,
		newAccumulatedBalance,
		transactionId: insertedTransaction[0]?.id ?? null,
		alreadyProcessed: false,
	};
}
