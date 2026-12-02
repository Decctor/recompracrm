import { reverseSaleCashback } from "@/lib/cashback/reverse-sale-cashback";
import { buildReversalAccountingEntryLines, syncAccountingEntryLines, writeDefaultAccountingEntryLines } from "@/lib/finances/accounting-entry-lines";
import { cancelCouponRedemption } from "@/lib/coupons/redemption";
import { registerRefundCashMovement, resolveCashRefundSession } from "@/lib/sales-sessions";
import { saleFiscalDocumentsAllowCancellation } from "@/lib/sales/sale-editability";
import { reverseSaleItemStock } from "@/lib/sales/sale-processing/reverse-sale-item-stock";
import { applyStockMovement } from "@/lib/stock/apply-stock-movement";
import { db } from "@/services/drizzle";
import {
	accountingEntries,
	couponRedemptions,
	financialTransactions,
	productStockLots,
	paymentAttempts,
	paymentCharges,
	paymentChargeOrders,
	paymentChargeEvents,
	saleItems,
	sales,
	tabPayments,
} from "@/services/drizzle/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import { cancelPaymentAttemptFromPlatform, OPEN_PAYMENT_ATTEMPT_STATUSES } from "@/lib/payment-attempts";
import { attendanceStatusValues } from "@/lib/sales/sale-processing/attendance";
import { cancelPaymentCharge } from "@/lib/payment-charges/cancel";
import { loadChargeIntegration } from "@/lib/payment-charges/create";
import { getPaymentChargeProvider } from "@/lib/payment-charges/providers";
import { recordRefundRequestInTransaction, recordManualPaymentChargeRefund } from "@/lib/payment-charges/refund";
import type { TManualPaymentChargeRefund } from "@/schemas/payment-charge-refunds";
import { synchronizePaymentChargeOrder } from "@/lib/payment-charges/register";

export async function processConfirmedSaleCancellation({
	organizationId,
	saleId,
	authorId,
	reason,
	sessaoVendaId,
	devolucoesManuais = [],
}: {
	organizationId: string;
	saleId: string;
	authorId: string | null;
	reason: string;
	// Caixa escolhido por quem cancela. Opcional: sem ele, o servidor resolve (ver pickCashRefundSession).
	sessaoVendaId?: string | null;
	devolucoesManuais?: TManualPaymentChargeRefund[];
}) {
	const sale = await db.query.sales.findFirst({
		where: (fields, { and, eq }) => and(eq(fields.id, saleId), eq(fields.organizacaoId, organizationId)),
		with: {
			cobrancas: { columns: { id: true } },
			documentosFiscais: { columns: { id: true, statusInterno: true, documentoOrigemId: true } },
			lancamentosContabeis: {
				columns: { id: true, idContaDebito: true, idContaCredito: true, valor: true, titulo: true, chaveIdempotencia: true },
				with: { transacoesFinanceiras: true },
			},
			movimentacoesEstoque: true,
		},
	});
	if (!sale) throw new createHttpError.NotFound("Venda não encontrada.");
	if (sale.statusVenda !== "CONFIRMADA") throw new createHttpError.BadRequest("Somente vendas confirmadas podem ser canceladas por este processo.");
	if (!saleFiscalDocumentsAllowCancellation(sale.documentosFiscais)) {
		throw new createHttpError.BadRequest(
			"Cancele o documento fiscal da venda antes de cancelar o pedido. Fora do prazo de cancelamento, gere a NF-e de devolução pelo módulo fiscal.",
		);
	}

	// Estorno de gaveta: dinheiro efetivamente recebido nesta venda, líquido do troco já entregue
	// (SAÍDA em DINHEIRO do próprio lançamento) — devolve-se ao cliente o que ele pagou de fato.
	const cashTransactions = sale.lancamentosContabeis
		.flatMap((entry) => entry.transacoesFinanceiras)
		.filter((transaction) => transaction.metodo === "DINHEIRO" && transaction.dataEfetivacao);
	const cashEfetivado = Math.max(
		0,
		cashTransactions.reduce((acc, transaction) => acc + (transaction.tipo === "SAIDA" ? -transaction.valor : transaction.valor), 0),
	);
	const cashOriginSessionIds = [
		...new Set(cashTransactions.filter((transaction) => transaction.tipo === "ENTRADA").map((transaction) => transaction.sessaoVendaId)),
	].filter((id): id is string => id != null);

	// Provider cancellation precedes the sale transaction. A payment observed here consumes and aborts cancellation.
	const remoteCharges = sale.cobrancas?.length
		? await db.query.paymentCharges.findMany({ where: and(eq(paymentCharges.organizacaoId, organizationId), eq(paymentCharges.vendaId, saleId)) })
		: [];
	for (const charge of remoteCharges) {
		if (charge.status === "ABERTA") await cancelPaymentCharge({ organizationId, chargeId: charge.id, authorId });
		if (charge.status === "CONSUMIDA") {
			const { integration } = await loadChargeIntegration(db, organizationId, charge.integracaoId, false);
			if (
				!getPaymentChargeProvider(integration.tipo as "PAGARME" | "BRADESCO_COBRANCA" | "STRIPE_CONNECT" | "ASAAS").capabilities.estorno &&
				!devolucoesManuais.some((refund) => refund.cobrancaId === charge.id)
			)
				throw new createHttpError.Conflict("Informe como o dinheiro desta cobrança foi devolvido antes de cancelar.");
		}
	}

	// Cobrança na maquininha: só cancela a venda enquanto a tentativa ainda não chegou ao terminal
	await db.transaction(async (tx) => {
		// Serialize against standalone charge creation, which locks the sale before its pending transaction.
		const [currentSale] = await tx
			.select({ id: sales.id, statusVenda: sales.statusVenda })
			.from(sales)
			.where(and(eq(sales.id, saleId), eq(sales.organizacaoId, organizationId)))
			.for("update");
		if (!currentSale || currentSale.statusVenda !== "CONFIRMADA")
			throw new createHttpError.Conflict("A venda já foi alterada. Atualize a tela antes de cancelar.");
		const charges = await tx
			.select()
			.from(paymentCharges)
			.where(
				and(
					eq(paymentCharges.organizacaoId, organizationId),
					eq(paymentCharges.vendaId, saleId),
					inArray(paymentCharges.status, ["ABERTA", "PAGA", "INCERTA", "CONSUMIDA"]),
				),
			)
			.orderBy(paymentCharges.id)
			.for("update");
		for (const charge of charges) {
			if (charge.status === "CONSUMIDA") {
				const { integration } = await loadChargeIntegration(tx, organizationId, charge.integracaoId, false);
				if (getPaymentChargeProvider(integration.tipo as "PAGARME" | "BRADESCO_COBRANCA" | "STRIPE_CONNECT" | "ASAAS").capabilities.estorno)
					await recordRefundRequestInTransaction(tx, charge, authorId);
				else if (!devolucoesManuais.some((refund) => refund.cobrancaId === charge.id))
					throw new createHttpError.Conflict("Informe a devolução manual desta cobrança.");
				continue;
			}
			if (charge.status !== "ABERTA")
				throw new createHttpError.Conflict(
					"Esta venda possui pagamento remoto recebido ou incerto. Concilie o pagamento e a devolução antes de cancelar a venda.",
				);
			const activeOrder = await tx.query.paymentChargeOrders.findFirst({
				where: and(
					eq(paymentChargeOrders.organizacaoId, organizationId),
					eq(paymentChargeOrders.cobrancaId, charge.id),
					inArray(paymentChargeOrders.status, ["PENDENTE_REGISTRO", "REGISTRADO"]),
				),
				columns: { id: true },
			});
			if (activeOrder)
				throw new createHttpError.Conflict("Uma cobrança foi criada durante o cancelamento. Atualize a venda e tente cancelar novamente.");
			await tx
				.update(paymentCharges)
				.set({ status: "CANCELADA", dataEncerramento: new Date(), versao: sql`${paymentCharges.versao} + 1` })
				.where(and(eq(paymentCharges.id, charge.id), eq(paymentCharges.organizacaoId, organizationId)));
			await tx.insert(paymentChargeEvents).values({
				organizacaoId: organizationId,
				cobrancaId: charge.id,
				origem: authorId ? "USUARIO" : "SISTEMA",
				tipo: "CANCELAMENTO",
				statusAnterior: "ABERTA",
				statusPosterior: "CANCELADA",
				usuarioId: authorId,
				descricao: `Venda cancelada: ${reason}`,
			});
		}

		const activeAttempts = await tx
			.select()
			.from(paymentAttempts)
			.where(
				and(
					eq(paymentAttempts.organizacaoId, organizationId),
					eq(paymentAttempts.vendaId, saleId),
					inArray(paymentAttempts.status, [...OPEN_PAYMENT_ATTEMPT_STATUSES]),
				),
			)
			.orderBy(paymentAttempts.id)
			.for("update");
		if (activeAttempts.some((attempt) => attempt.status !== "CRIADA")) {
			throw new createHttpError.Conflict("A cobrança desta venda está em andamento na maquininha. Aguarde o resultado antes de cancelar a venda.");
		}

		// Resolvida antes de qualquer escrita: sem caixa para devolver o dinheiro, nada é cancelado.
		const activeSession = await resolveCashRefundSession({
			tx,
			orgId: organizationId,
			cashToRefund: cashEfetivado,
			requestedSessionId: sessaoVendaId,
			originSessionIds: cashOriginSessionIds,
		});

		for (const activeAttempt of activeAttempts) {
			await cancelPaymentAttemptFromPlatform({
				tx,
				organizationId,
				attemptId: activeAttempt.id,
				userId: authorId,
				motivo: `Venda cancelada: ${reason}`,
			});
		}
		if (sale.clienteId) {
			await reverseSaleCashback({ tx, saleId, clientId: sale.clienteId, organizationId, reason });
		}

		// Devolve o uso de cupons da venda: marca o resgate como CANCELADO e reincrementa a atribuição.
		const saleCouponRedemptions = await tx.query.couponRedemptions.findMany({
			where: and(eq(couponRedemptions.vendaId, saleId), eq(couponRedemptions.organizacaoId, organizationId), eq(couponRedemptions.status, "UTILIZADO")),
			columns: { id: true },
		});
		for (const redemption of saleCouponRedemptions) {
			await cancelCouponRedemption({ trx: tx, organizacaoId: organizationId, redemptionId: redemption.id });
		}

		for (const transaction of sale.lancamentosContabeis
			.filter((entry) => !entry.chaveIdempotencia?.startsWith("taxas-cobranca:"))
			.flatMap((entry) => entry.transacoesFinanceiras)) {
			// `provedorStatus` segue sendo o que os leitores de venda (fiado, fatura de cartão) consultam;
			// `dataCancelamento` é o que tira a parcela pendente de contas a receber e do fluxo de caixa.
			const cancelsPending = !transaction.dataEfetivacao && !transaction.dataCancelamento;
			await tx
				.update(financialTransactions)
				.set({
					provedorStatus: transaction.dataEfetivacao ? "ESTORNADO" : "CANCELADO",
					...(cancelsPending ? { dataCancelamento: new Date(), cancelamentoMotivo: `Venda cancelada: ${reason}`, cancelamentoAutorId: authorId } : {}),
				})
				.where(eq(financialTransactions.id, transaction.id));
		}
		// Venda de conta: os recebimentos parciais vivem no mesmo lançamento (já estornado acima);
		// o registro operacional acompanha para o histórico da conta não mentir.
		if (sale.tabId) {
			await tx
				.update(tabPayments)
				.set({ status: "ESTORNADO", estornadoPorUsuarioId: authorId, dataEstorno: new Date(), motivoEstorno: `Venda cancelada: ${reason}` })
				.where(and(eq(tabPayments.vendaId, saleId), eq(tabPayments.organizacaoId, organizationId), eq(tabPayments.status, "ATIVO")));
		}
		const originalEntry = sale.lancamentosContabeis.find((entry) => !entry.chaveIdempotencia?.startsWith("taxas-cobranca:"));
		if (originalEntry) {
			const [reversalEntry] = await tx
				.insert(accountingEntries)
				.values({
					organizacaoId: organizationId,
					vendaId: saleId,
					origemTipo: "ESTORNO",
					titulo: `ESTORNO ${originalEntry.titulo}`,
					anotacoes: reason,
					idContaDebito: originalEntry.idContaCredito,
					idContaCredito: originalEntry.idContaDebito,
					valor: originalEntry.valor,
					dataCompetencia: new Date(),
					autorId: authorId,
				})
				.returning({ id: accountingEntries.id });

			if (reversalEntry?.id) {
				// Venda com ICMS-ST cobrado junto tem partida composta (receita + obrigações tributárias):
				// o estorno inverte linha a linha, senão o ST voltaria inteiro contra a receita.
				const originalLines =
					(sale.impostosAcrescidosTotal ?? 0) > 0
						? await tx.query.accountingEntryLines.findMany({
								where: (fields, { and, eq }) => and(eq(fields.lancamentoContabilId, originalEntry.id), eq(fields.organizacaoId, organizationId)),
								orderBy: (fields, { asc }) => asc(fields.ordem),
							})
						: [];
				if (originalLines.length > 2) {
					const reversal = buildReversalAccountingEntryLines({ lines: originalLines });
					await syncAccountingEntryLines({
						trx: tx,
						organizationId,
						accountingEntryId: reversalEntry.id,
						entryValue: reversal.entryValue,
						lines: reversal.lines,
					});
				} else
					await writeDefaultAccountingEntryLines({
						trx: tx,
						organizationId,
						accountingEntryId: reversalEntry.id,
						entryValue: originalEntry.valor,
						debitAccountId: originalEntry.idContaCredito,
						creditAccountId: originalEntry.idContaDebito,
					});
			}

			// Saída de dinheiro do caixa na sessão atual, refletindo o estorno na gaveta.
			for (const charge of charges.filter((row) => row.status === "CONSUMIDA")) {
				const manual = devolucoesManuais.find((refund) => refund.cobrancaId === charge.id);
				if (manual) await recordManualPaymentChargeRefund(tx, charge, manual, authorId);
			}
			if (activeSession && reversalEntry?.id) {
				await registerRefundCashMovement({
					tx,
					orgId: organizationId,
					sessaoVendaId: activeSession.id,
					lancamentoContabilId: reversalEntry.id,
					valorDinheiro: cashEfetivado,
					contaFinanceiraId: activeSession.contaFinanceiraId,
					autorId: authorId,
					titulo: `ESTORNO DINHEIRO - ${originalEntry.titulo}`,
				});
			}
		}

		// Estorno por item (líquido de devoluções anteriores) — também zera `quantidadeEntregue`,
		// mantendo o dedup de baixa consistente.
		const saidaMovements = sale.movimentacoesEstoque.filter((item) => item.tipo === "SAIDA");
		const saleItemIdsWithMovements = [...new Set(saidaMovements.map((movement) => movement.vendaItemId).filter((id): id is string => id != null))];
		for (const saleItemId of saleItemIdsWithMovements) {
			await reverseSaleItemStock({
				tx,
				organizationId,
				saleId,
				saleItemId,
				authorId,
				reason: `Estorno de venda cancelada: ${reason}`,
			});
		}

		// Movimentos legados sem vínculo ao item: estorno direto, um-para-um.
		for (const movement of saidaMovements.filter((item) => item.vendaItemId == null)) {
			await applyStockMovement({
				trx: tx,
				organizationId,
				userId: authorId,
				produtoId: movement.produtoId,
				produtoVarianteId: movement.produtoVarianteId,
				signedQuantity: movement.quantidade,
				movementType: "ENTRADA_DEVOLUCAO",
				reason: `Estorno de venda cancelada: ${reason}`,
				unitCost: movement.custoUnitarioMovimentado,
				links: {
					loteId: movement.loteId,
					vendaId: saleId,
					vendaItemId: null,
				},
			});

			if (movement.loteId) {
				const stockLot = await tx.query.productStockLots.findFirst({
					where: and(eq(productStockLots.id, movement.loteId), eq(productStockLots.organizacaoId, organizationId)),
					columns: { id: true, dataValidade: true, status: true },
				});

				if (stockLot) {
					const nextStatus =
						stockLot.status === "DESCARTADO" ? "DESCARTADO" : stockLot.dataValidade && stockLot.dataValidade < new Date() ? "VENCIDO" : "ATIVO";
					await tx
						.update(productStockLots)
						.set({
							quantidadeAtual: sql`${productStockLots.quantidadeAtual} + ${movement.quantidade}`,
							status: nextStatus,
						})
						.where(and(eq(productStockLots.id, movement.loteId), eq(productStockLots.organizacaoId, organizationId)));
				}
			}
		}

		// Venda terminal: nenhuma quantidade permanece "entregue" para fins de dedup de baixa.
		await tx
			.update(saleItems)
			.set({ quantidadeEntregue: 0 })
			.where(and(eq(saleItems.vendaId, saleId), eq(saleItems.organizacaoId, organizationId)));

		await tx
			.update(sales)
			.set({
				statusVenda: "CANCELADA",
				...attendanceStatusValues("CANCELADO"),
				observacoes: [sale.observacoes, `Cancelamento: ${reason}`].filter(Boolean).join("\n"),
			})
			.where(and(eq(sales.id, saleId), eq(sales.organizacaoId, organizationId)));
	});

	// Requests are durable in the transaction above. A failed provider call is retried by the cron.
	for (const charge of remoteCharges.filter((charge) => charge.status === "CONSUMIDA")) {
		const order = await db.query.paymentChargeOrders.findFirst({
			where: and(eq(paymentChargeOrders.cobrancaId, charge.id), eq(paymentChargeOrders.status, "ESTORNO_SOLICITADO")),
		});
		if (order) {
			try {
				await synchronizePaymentChargeOrder(organizationId, order.id);
			} catch {
				console.error("[payment-charges] Estorno pendente de nova tentativa.", { chargeId: charge.id });
			}
		}
	}
	return { saleId, statusVenda: "CANCELADA" as const, statusAtendimento: "CANCELADO" as const };
}
