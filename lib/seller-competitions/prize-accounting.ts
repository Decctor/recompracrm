import { writeDefaultAccountingEntryLines } from "@/lib/finances/accounting-entry-lines";
import { normalizeFinancialTransactionValue } from "@/lib/finances/financial-transaction-value";
import { resolveAccountingDefaultAccountIds } from "@/lib/finances/resolve-accounting-default-accounts";
import type { DBTransaction } from "@/services/drizzle";
import { accountingEntries, financialTransactions } from "@/services/drizzle/schema";
import createHttpError from "http-errors";

/** Prazo padrão para pagar o prêmio, contado da apuração. O gestor ajusta a data na transação. */
export const PRIZE_PAYMENT_FORECAST_DAYS = 5;

/**
 * Prêmio em dinheiro de competição, numa organização com ERP: vira conta a pagar.
 *
 * Lançamento contábil de origem `PREMIACAO` (débito em despesa comercial, crédito em contas a
 * pagar, pelo bloco padrão `premiacoes`, editável nas configurações) e uma transação `SAIDA`
 * pendente via PIX. "Prêmio entregue" passa a ser essa transação efetivada — o resultado da
 * competição só aponta para o lançamento, como `purchases.lancamento_contabil_id`.
 *
 * A natureza trabalhista do prêmio (habitualidade, folha) é decisão do contador da loja; por isso
 * a conta padrão é editável.
 */
export async function registerPrizeAccountingEntry({
	trx,
	organizationId,
	authorId,
	resultId,
	competitionTitle,
	sellerName,
	periodLabel,
	value,
	competenceDate,
	settledAt,
	defaultFinancialAccountId,
}: {
	trx: DBTransaction;
	organizationId: string;
	authorId: string | null;
	resultId: string;
	competitionTitle: string;
	sellerName: string;
	periodLabel: string;
	value: number;
	competenceDate: Date;
	settledAt: Date;
	defaultFinancialAccountId: string | null;
}) {
	const { debitAccountId, creditAccountId } = await resolveAccountingDefaultAccountIds({
		trx,
		orgId: organizationId,
		kind: "premiacoes",
		autoProvisionFromSeed: true,
	});

	const title = `Premiação · ${competitionTitle} · ${sellerName}`.slice(0, 250);
	const [entry] = await trx
		.insert(accountingEntries)
		.values({
			organizacaoId: organizationId,
			origemTipo: "PREMIACAO",
			titulo: title,
			anotacoes: `Competição de vendedores, período ${periodLabel}.`,
			idContaDebito: debitAccountId,
			idContaCredito: creditAccountId,
			valor: value,
			dataCompetencia: competenceDate,
			chaveIdempotencia: `premiacao:${resultId}`,
			autorId: authorId,
		})
		.returning({ id: accountingEntries.id });
	if (!entry) throw new createHttpError.InternalServerError("Erro ao criar o lançamento contábil do prêmio.");

	await writeDefaultAccountingEntryLines({
		trx,
		organizationId,
		accountingEntryId: entry.id,
		entryValue: value,
		debitAccountId,
		creditAccountId,
	});

	await trx.insert(financialTransactions).values({
		...normalizeFinancialTransactionValue({ valor: value }),
		organizacaoId: organizationId,
		lancamentoContabilId: entry.id,
		contaFinanceiraId: defaultFinancialAccountId,
		titulo: title,
		tipo: "SAIDA",
		metodo: "PIX",
		dataPrevisao: new Date(settledAt.getTime() + PRIZE_PAYMENT_FORECAST_DAYS * 86_400_000),
		dataEfetivacao: null,
		autorId: authorId,
	});

	return { lancamentoContabilId: entry.id };
}
