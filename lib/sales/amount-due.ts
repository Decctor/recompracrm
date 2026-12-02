/**
 * Valor a receber de uma venda: o total comercial (`valorTotal`) mais os impostos que a nota cobra
 * por fora dos itens (`impostosAcrescidosTotal`, hoje ICMS-ST/FCP-ST da NF-e com ST).
 *
 * `valorTotal` continua sendo o valor da venda para tudo que é comercial (cashback, metas, cupons,
 * rankings, derivação de desconto/outras despesas da nota). Use este helper onde a pergunta é
 * "quanto o cliente paga": cobertura dos pagamentos, troco, maquininha, lançamento contábil.
 */
export function resolveSaleAmountDue(sale: { valorTotal: number; impostosAcrescidosTotal?: number | null }): number {
	const added = sale.impostosAcrescidosTotal ?? 0;
	if (!added) return sale.valorTotal;
	return Math.round((sale.valorTotal + added) * 100) / 100;
}
