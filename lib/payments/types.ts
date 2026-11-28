import type { TPaymentReceiptConditions } from "@/schemas/financial";
import type { TPaymentMethodEnum } from "@/schemas/enums";
import type { DBTransaction } from "@/services/drizzle";

export type TPaymentSplit = {
	transacaoOrigemId?: string | null;
	metodo: TPaymentMethodEnum;
	valor: number;
	totalParcelas?: number;
	efetivacaoTipo: "IMEDIATA" | "PENDENTE";
	dataPrevisao?: string | Date | null;
	observacoes?: string | null;
	// Conta já resolvida (escolha do operador ou padrão do método) — ver resolvePaymentFinancialAccounts.
	contaFinanceiraId?: string | null;
	// Terminal de pagamento atribuído à cobrança (ver CheckoutPaymentSplitSchema). Faz o provider
	// criar UMA transação pendente, mesmo parcelado: o parcelamento é da adquirente, não do
	// contas-a-receber.
	dispositivoId?: string | null;
	cobrancaRemota?: import("./schemas").TCheckoutPaymentSplit["cobrancaRemota"];
};

export type TResolvedPaymentSplit = TPaymentSplit & {
	condicoesRecebimento: TPaymentReceiptConditions;
};

export type TProcessPaymentsInput = {
	vendaId: string;
	lancamentoContabilId: string;
	organizacaoId: string;
	pagamentos: TResolvedPaymentSplit[];
	autorId: string | null;
	// Sessão de venda que recortou estes pagamentos (nullable). Carimbada em cada financialTransaction.
	sessaoVendaId?: string | null;
	// Título da venda para compor os títulos das transações (ex.: "VENDA - JOÃO - R$ 25,00 - 08/09 18:51").
	saleLabel?: string | null;
};

export type TPaymentIntentResult = {
	indicePagamento: number;
	transacaoId: string;
	provedorReferencia: string | null;
	provedorStatus: string;
	efetivado: boolean;
};

export type TRefundResult = {
	provedorReferencia: string | null;
	provedorStatus: string;
};

export interface IPaymentProvider {
	processPayments(input: TProcessPaymentsInput, tx: DBTransaction): Promise<TPaymentIntentResult[]>;
	refundPayment(transacaoId: string, valor?: number): Promise<TRefundResult>;
	getPaymentStatus(provedorReferencia: string): Promise<string>;
}
