/**
 * "Prêmio entregue" tem uma fonte só por resultado:
 * - com lançamento contábil (dinheiro + ERP): a transação do lançamento efetivada;
 * - sem lançamento: `dataEntregaPremio`, marcada pelo gestor.
 * Nunca as duas.
 */

export type TPrizeDeliveryStatus = "SEM_PREMIO" | "PENDENTE" | "ENTREGUE" | "CANCELADO";

export type TPrizeDeliveryInput = {
	premiacaoDescricao: string | null;
	lancamentoContabilId: string | null;
	dataEntregaPremio: Date | null;
	/** A transação do lançamento, quando há lançamento. */
	transacao: { dataEfetivacao: Date | null; dataCancelamento: Date | null } | null;
};

export function resolvePrizeDeliveryStatus(input: TPrizeDeliveryInput): { status: TPrizeDeliveryStatus; data: Date | null; viaFinanceiro: boolean } {
	if (!input.premiacaoDescricao) return { status: "SEM_PREMIO", data: null, viaFinanceiro: false };
	if (input.lancamentoContabilId) {
		if (!input.transacao) return { status: "CANCELADO", data: null, viaFinanceiro: true };
		if (input.transacao.dataCancelamento) return { status: "CANCELADO", data: input.transacao.dataCancelamento, viaFinanceiro: true };
		if (input.transacao.dataEfetivacao) return { status: "ENTREGUE", data: input.transacao.dataEfetivacao, viaFinanceiro: true };
		return { status: "PENDENTE", data: null, viaFinanceiro: true };
	}
	return input.dataEntregaPremio
		? { status: "ENTREGUE", data: input.dataEntregaPremio, viaFinanceiro: false }
		: { status: "PENDENTE", data: null, viaFinanceiro: false };
}

export const PRIZE_DELIVERY_STATUS_LABELS: Record<TPrizeDeliveryStatus, string> = {
	SEM_PREMIO: "Sem prêmio",
	PENDENTE: "A entregar",
	ENTREGUE: "Entregue",
	CANCELADO: "Cancelado no financeiro",
};
