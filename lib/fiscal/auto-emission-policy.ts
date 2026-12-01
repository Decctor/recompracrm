import { resolveSaleTransactionMethod, STORE_CREDIT_METHOD } from "@/lib/finances/store-credit/constants";
import type { TPaymentMethodEnum } from "@/schemas/enums";
import type { TOrganizationFiscalConfig } from "@/schemas/fiscal";

export type TAutoEmissionExceptions = TOrganizationFiscalConfig["emissaoAutomatica"]["excecoes"];
export type TAutoEmissionExceptionReason = "PAGAMENTO_EXCLUSIVO";

type TAutoEmissionTransaction = {
	tipo: string;
	valor: number;
	metodo: TPaymentMethodEnum;
	dataEfetivacao: Date | null;
	provedorStatus?: string | null;
	modificadoresMetadata?: { origem?: string | null } | null;
};

const REVERSED_PROVIDER_STATUSES = ["CANCELADO", "ESTORNADO"];

function isLiveReceipt(transaction: TAutoEmissionTransaction) {
	return transaction.tipo === "ENTRADA" && !REVERSED_PROVIDER_STATUSES.includes(transaction.provedorStatus ?? "") && transaction.valor > 0;
}

/**
 * Métodos com que a venda foi paga, como as exceções devem lê-los: fiado quitado continua fiado.
 * A baixa troca `metodo` pelo meio do recebimento (OUTRO, PIX...) e, sem isso, a exceção
 * FIADO_NOTA nunca valeria — o fiado só fica pago na baixa.
 */
export function resolveAutoEmissionPaymentMethods(transactions: TAutoEmissionTransaction[]): TPaymentMethodEnum[] {
	return transactions.filter(isLiveReceipt).map((transaction) => resolveSaleTransactionMethod(transaction));
}

/**
 * Para a emissão, o fiado conta como pago na venda. A saída da mercadoria é o fato gerador e o
 * fiado é forma de pagamento (tPag 05, crédito loja) — esperar a quitação emitia a nota semanas
 * depois, na competência errada e com o meio do recebimento no lugar do fiado. Outros pendentes
 * (boleto, a definir) continuam esperando o pagamento.
 */
export function isSaleCoveredForFiscalEmission({ transactions, saleTotal }: { transactions: TAutoEmissionTransaction[]; saleTotal: number }) {
	if (saleTotal <= 0) return true;
	const covered = transactions
		.filter(isLiveReceipt)
		.filter((transaction) => transaction.dataEfetivacao != null || transaction.metodo === STORE_CREDIT_METHOD)
		.reduce((sum, transaction) => sum + transaction.valor, 0);
	return covered + 0.01 >= saleTotal;
}

export const EMPTY_AUTO_EMISSION_EXCEPTIONS: TAutoEmissionExceptions = { pagamentoExclusivo: [] };

/**
 * Decide se as exceções de emissão automática suprimem a emissão para o conjunto de métodos de
 * pagamento de uma venda. Compartilhada entre o servidor (enforcement) e o PDV (preview) para as
 * duas leituras nunca divergirem.
 *
 * `pagamentoExclusivo` segue a regra de subconjunto: só casa quando TODOS os métodos da venda estão
 * na lista — um mix com qualquer método fora dela emite normalmente. Exceções futuras entram como
 * novas condições combinadas por OR: a primeira que casar é retornada.
 */
export function resolveAutoEmissionException({
	metodos,
	excecoes,
}: {
	metodos: TPaymentMethodEnum[];
	excecoes: TAutoEmissionExceptions | null | undefined;
}): TAutoEmissionExceptionReason | null {
	const pagamentoExclusivo = excecoes?.pagamentoExclusivo ?? [];
	if (pagamentoExclusivo.length === 0) return null;

	const metodosUnicos = [...new Set(metodos)];
	if (metodosUnicos.length === 0) return null;
	if (metodosUnicos.every((metodo) => pagamentoExclusivo.includes(metodo))) return "PAGAMENTO_EXCLUSIVO";

	return null;
}
