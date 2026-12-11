import type { TAccountingEntryTransactionStatus, TGetAccountingEntriesInput } from "@/app/api/finances/accounting-entries/route";
import type { TFinancialTransactionStatus } from "@/app/api/finances/financial-transactions/route";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { AccountingEntryOriginTypeEnum, FinancialTransactionTypeEnum, PaymentMethodEnum } from "@/schemas/enums";
import { parseAsArrayOf, parseAsInteger, parseAsIsoDateTime, parseAsString, parseAsStringEnum, parseAsStringLiteral } from "nuqs";

/**
 * Filtros das listagens do financeiro (lançamentos e transações) como estado na URL (nuqs): o
 * recorte vai num link e sobrevive ao recarregar. As chaves são as do input das rotas, então o estado
 * lido vira o input sem mapeamento. O período usa `toMonthPeriodUrlPatch` (`lib/period-url-state.ts`)
 * para fechar o último dia escolhido.
 */

const ACCOUNTING_ENTRY_TRANSACTION_STATUSES = [
	"PAGO",
	"PARCIALMENTE_PAGO",
	"PENDENTE",
	"SEM_TRANSACOES",
] as const satisfies readonly TAccountingEntryTransactionStatus[];

export const accountingEntriesParsers = {
	page: parseAsInteger.withDefault(1),
	pageSize: parseAsInteger.withDefault(DEFAULT_PAGE_SIZE),
	search: parseAsString.withDefault(""),
	periodAfter: parseAsIsoDateTime,
	periodBefore: parseAsIsoDateTime,
	originTypes: parseAsArrayOf(parseAsStringEnum(AccountingEntryOriginTypeEnum.options)).withDefault([]),
	transactionStatuses: parseAsArrayOf(parseAsStringLiteral(ACCOUNTING_ENTRY_TRANSACTION_STATUSES)).withDefault([]),
	sortOrder: parseAsStringLiteral(["asc", "desc"] as const).withDefault("desc"),
};

export type TAccountingEntriesUrlState = Omit<TGetAccountingEntriesInput, "id">;

/** Estado da URL → input da API (a listagem nunca busca por id). */
export function toAccountingEntriesInput(state: TAccountingEntriesUrlState): TGetAccountingEntriesInput {
	return { ...state, id: null };
}

const FINANCIAL_TRANSACTION_STATUSES = ["pendente", "efetivada", "em-atraso", "cancelada"] as const satisfies readonly TFinancialTransactionStatus[];

export const financialTransactionsParsers = {
	page: parseAsInteger.withDefault(1),
	pageSize: parseAsInteger.withDefault(DEFAULT_PAGE_SIZE),
	search: parseAsString.withDefault(""),
	periodAfter: parseAsIsoDateTime,
	periodBefore: parseAsIsoDateTime,
	types: parseAsArrayOf(parseAsStringEnum(FinancialTransactionTypeEnum.options)).withDefault([]),
	paymentMethods: parseAsArrayOf(parseAsStringEnum(PaymentMethodEnum.options)).withDefault([]),
	statuses: parseAsArrayOf(parseAsStringLiteral(FINANCIAL_TRANSACTION_STATUSES)).withDefault([]),
};
