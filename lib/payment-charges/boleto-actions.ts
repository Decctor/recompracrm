import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import createHttpError from "http-errors";
import { db } from "@/services/drizzle";
import { paymentCharges, paymentChargeOrders, financialTransactions, paymentChargeEvents } from "@/services/drizzle/schema";
import { loadPaymentChargeOrder, synchronizePaymentChargeOrder } from "./register";
import { observePaymentCharge } from "./observe";

/** Claims charge -> order in the same lock order as observations. HTTP happens after commit. */
export async function runBoletoAction({
	organizationId,
	chargeId,
	dueDate,
	reissue,
	authorId,
}: {
	organizationId: string;
	chargeId: string;
	dueDate: Date;
	reissue: boolean;
	authorId: string;
}) {
	if (!Number.isFinite(dueDate.getTime()) || dueDate <= new Date()) throw new createHttpError.BadRequest("Informe um vencimento futuro.");
	const claimed = await db.transaction(async (tx) => {
		const [charge] = await tx
			.select()
			.from(paymentCharges)
			.where(and(eq(paymentCharges.id, chargeId), eq(paymentCharges.organizacaoId, organizationId)))
			.for("update");
		if (!charge || charge.status !== "ABERTA") throw new createHttpError.Conflict("Cobrança indisponível para alterar o boleto.");
		let [order] = await tx
			.select()
			.from(paymentChargeOrders)
			.where(and(eq(paymentChargeOrders.cobrancaId, charge.id), inArray(paymentChargeOrders.status, ["REGISTRADO", "PENDENTE_REGISTRO"])))
			.for("update");
		if (!order && reissue)
			[order] = await tx
				.select()
				.from(paymentChargeOrders)
				.where(and(eq(paymentChargeOrders.cobrancaId, charge.id), eq(paymentChargeOrders.status, "CANCELADO")))
				.orderBy(desc(paymentChargeOrders.dataInsercao))
				.limit(1)
				.for("update");
		if (
			!order ||
			!["REGISTRADO", ...(reissue ? ["CANCELADO"] : [])].includes(order.status) ||
			(order.bloqueadoEm && order.bloqueadoEm.getTime() > Date.now() - 300_000)
		)
			throw new createHttpError.Conflict("Aguarde o registro ou a consulta em andamento.");
		await tx.update(paymentChargeOrders).set({ bloqueadoEm: new Date() }).where(eq(paymentChargeOrders.id, order.id));
		return order;
	});
	try {
		const { adapter, ref } = await loadPaymentChargeOrder(organizationId, claimed.id);
		if (adapter.provider !== "BRADESCO") throw new createHttpError.BadRequest("Esta ação exige boleto Bradesco.");
		const observation = reissue ? await adapter.cancel(ref) : await adapter.changeDueDate!(ref, dueDate);
		await observePaymentCharge({ organizationId, orderId: claimed.id, observation, origin: reissue ? "REEMISSAO" : "ALTERACAO_VENCIMENTO" });
		if (observation.status === "PAGO") throw new createHttpError.Conflict("Pagamento recebido. A alteração foi interrompida; consulte a cobrança.");
		if (reissue ? observation.status !== "CANCELADO" : observation.status !== "REGISTRADO")
			throw new createHttpError.Conflict("O banco ainda não confirmou a operação.");
		if (!reissue && observation.dataVencimento?.slice(0, 10) !== dueDate.toISOString().slice(0, 10))
			throw new createHttpError.Conflict("O banco não confirmou o novo vencimento. Reconsulte o título antes de tentar novamente.");
		const newOrder = await db.transaction(async (tx) => {
			const [charge] = await tx.select().from(paymentCharges).where(eq(paymentCharges.id, chargeId)).for("update");
			if (charge.status !== "ABERTA") throw new createHttpError.Conflict("Cobrança alterada durante a operação.");
			await tx.update(paymentCharges).set({ dataVencimento: dueDate }).where(eq(paymentCharges.id, charge.id));
			if (charge.transacaoFinanceiraId)
				await tx
					.update(financialTransactions)
					.set({ dataPrevisao: dueDate })
					.where(and(eq(financialTransactions.id, charge.transacaoFinanceiraId), eq(financialTransactions.organizacaoId, organizationId)));
			if (!reissue) await tx.update(paymentChargeOrders).set({ dataVencimento: dueDate }).where(eq(paymentChargeOrders.id, claimed.id));
			const [created] = reissue
				? await tx
						.insert(paymentChargeOrders)
						.values({
							organizacaoId: organizationId,
							cobrancaId: charge.id,
							integracaoId: charge.integracaoId,
							valor: charge.valor,
							dataVencimento: dueDate,
							proximaSincronizacaoEm: new Date(),
						})
						.returning()
				: [];
			await tx.insert(paymentChargeEvents).values({
				organizacaoId: organizationId,
				cobrancaId: charge.id,
				registroId: created?.id ?? claimed.id,
				origem: "USUARIO",
				tipo: reissue ? "REEMISSAO" : "ALTERACAO_VENCIMENTO",
				usuarioId: authorId,
				statusPosterior: charge.status,
			});
			return created;
		});
		if (newOrder) await synchronizePaymentChargeOrder(organizationId, newOrder.id);
	} finally {
		await db.update(paymentChargeOrders).set({ bloqueadoEm: null }).where(eq(paymentChargeOrders.id, claimed.id));
	}
}
