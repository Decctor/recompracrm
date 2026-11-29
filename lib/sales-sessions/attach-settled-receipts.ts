import type { DBTransaction } from "@/services/drizzle";
import { financialTransactions, sales, salesSessions, type TSalesSession } from "@/services/drizzle/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import createHttpError from "http-errors";

/**
 * Recebimento fora do PDV que entra na gaveta: o pagamento pendente de uma entrega (loja digital,
 * iFood, pedido do PDV para entregar) é efetivado quando o pedido chega ao cliente, e o dinheiro
 * que o entregador devolve é contado no caixa aberto. Sem o carimbo da sessão o valor aparecia no
 * Histórico e no faturamento, mas não no "esperado na gaveta" — e o fechamento acusava uma sobra
 * que não existia.
 */

/** Trava a sessão escolhida pelo operador; a mesma trava do fechamento, então nenhum dos dois perde o outro. */
export async function lockOpenSalesSessionForReceipt(tx: DBTransaction, { orgId, sessionId }: { orgId: string; sessionId: string }) {
	const [session] = await tx
		.select()
		.from(salesSessions)
		.where(and(eq(salesSessions.id, sessionId), eq(salesSessions.organizacaoId, orgId)))
		.for("update");
	if (!session || session.status !== "ABERTA") {
		throw new createHttpError.Conflict("A sessão de caixa foi fechada. Selecione outro caixa e tente novamente.");
	}
	return session;
}

/**
 * Sem operador (evento do canal, ex.: iFood concluiu o pedido), o único caixa possível é o único
 * aberto. Com dois ou mais abertos não há como saber qual gaveta recebeu: o recebimento fica sem
 * caixa e quem fecha o turno o vê fora da conferência, como antes.
 */
export async function lockSoleOpenSalesSession(tx: DBTransaction, { orgId }: { orgId: string }) {
	const open = await tx
		.select()
		.from(salesSessions)
		.where(and(eq(salesSessions.organizacaoId, orgId), eq(salesSessions.status, "ABERTA")))
		.limit(2)
		.for("update");
	return open.length === 1 ? open[0] : null;
}

/**
 * Carimba a sessão nos recebimentos efetivados agora e, se a venda ainda não pertence a um caixa,
 * na venda — para ela aparecer entre as vendas do turno. Um recebimento que já nasceu num caixa
 * (pedido de entrega confirmado no PDV com sessão) mantém o seu.
 *
 * A política VENDEDOR_UNICO governa a atribuição de VENDAS ao caixa, não o dinheiro na gaveta: a
 * venda de outro vendedor (ou sem vendedor, como a loja digital) não entra na lista de vendas do
 * turno, mas o recebimento entra no esperado e no extrato.
 */
export async function attachSettledReceiptsToSession(
	tx: DBTransaction,
	{
		orgId,
		saleId,
		saleSellerId,
		session,
		transactionIds,
	}: {
		orgId: string;
		saleId: string;
		saleSellerId: string | null;
		session: Pick<TSalesSession, "id" | "politica" | "vendedorPadraoId">;
		transactionIds: string[];
	},
) {
	if (transactionIds.length === 0) return { attachedTransactions: 0, attachedSale: false };
	const attached = await tx
		.update(financialTransactions)
		.set({ sessaoVendaId: session.id })
		.where(
			and(
				eq(financialTransactions.organizacaoId, orgId),
				inArray(financialTransactions.id, transactionIds),
				isNull(financialTransactions.sessaoVendaId),
			),
		)
		.returning({ id: financialTransactions.id });

	const sellerFits = session.politica !== "VENDEDOR_UNICO" || (!!session.vendedorPadraoId && session.vendedorPadraoId === saleSellerId);
	const attachedSale =
		attached.length > 0 && sellerFits
			? (
					await tx
						.update(sales)
						.set({ sessaoVendaId: session.id })
						.where(and(eq(sales.id, saleId), eq(sales.organizacaoId, orgId), isNull(sales.sessaoVendaId)))
						.returning({ id: sales.id })
				).length > 0
			: false;
	return { attachedTransactions: attached.length, attachedSale };
}
