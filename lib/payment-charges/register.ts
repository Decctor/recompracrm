import "server-only";
import { and, eq, inArray, isNull, lt, or } from "drizzle-orm";
import createHttpError from "http-errors";
import { db } from "@/services/drizzle";
import { paymentCharges, paymentChargeOrders } from "@/services/drizzle/schema";
import type { TPaymentChargePayer } from "@/schemas/payment-charges";
import { getPaymentChargeProvider } from "./providers";
import { loadChargeIntegration } from "./create";
import { observePaymentCharge } from "./observe";
import { PaymentChargeProviderError } from "./providers/errors";
import { buildPaymentChargePublicUrl } from "./tokens";
import { bradescoPollingDate } from "@/lib/integrations/bradesco/contracts";

export async function loadPaymentChargeOrder(organizationId: string, orderId: string) {
	const order = await db.query.paymentChargeOrders.findFirst({
		where: and(eq(paymentChargeOrders.id, orderId), eq(paymentChargeOrders.organizacaoId, organizationId)),
		with: { cobranca: true },
	});
	if (!order) throw new createHttpError.NotFound("Registro não encontrado.");
	const { integration, config } = await loadChargeIntegration(db, organizationId, order.integracaoId, false);
	const adapter = getPaymentChargeProvider(integration.tipo as "PAGARME" | "BRADESCO_COBRANCA");
	const ref = {
		integracaoId: integration.id,
		registroId: order.id,
		numeroProvedor: order.numeroProvedor,
		provedorPedidoId: order.provedorPedidoId,
		artefatos: order.artefatos,
		valor: order.valor,
		configuracao: config,
	};
	return { order, adapter, ref };
}

/** A pending row survives every timeout; retry reuses its number and provider idempotency key. */
export async function synchronizePaymentChargeOrder(organizationId: string, orderId: string) {
	const { order, adapter, ref } = await loadPaymentChargeOrder(organizationId, orderId);
	try {
		if (order.status === "ESTORNO_SOLICITADO") {
			const current = await adapter.fetch(ref);
			if (current.status !== "ESTORNADO" && adapter.refund && adapter.capabilities.estorno) await adapter.refund(ref, order.valor);
			await observePaymentCharge({ organizationId, orderId, observation: await adapter.fetch(ref), origin: "ESTORNO" });
			return;
		}
		const observation =
			order.status === "PENDENTE_REGISTRO"
				? await adapter.register({
						...ref,
						cobrancaId: order.cobrancaId,
						valor: order.valor,
						moeda: order.cobranca.moeda,
						metodosAceitos: order.cobranca.metodosAceitos,
						parcelasMaximas: order.cobranca.parcelasMaximas,
						pagador: order.cobranca.pagador,
						divisao: order.cobranca.divisao,
						dataExpiracao: order.dataExpiracao,
						dataVencimento: order.dataVencimento,
						urlRetorno: buildPaymentChargePublicUrl(order.cobrancaId),
					})
				: await adapter.fetch(ref);
		await observePaymentCharge({ organizationId, orderId, observation, origin: "SINCRONIZACAO" });
		if (ref.configuracao.tipo === "BRADESCO_COBRANCA") {
			if (observation.status === "PAGO") {
				const { fetchPaymentChargeFees } = await import("./fees");
				await fetchPaymentChargeFees({ organizationId, orderId });
			}
			// TODO(bank): leave disabled until the bank confirms whether Pix closes the barcode leg.
			if (ref.configuracao.baixarAposPagamentoPix && observation.status === "PAGO" && observation.metodo === "PIX") {
				// Do not reinterpret baixa as refund or overwrite the principal-payment evidence.
				const { createBradescoClient } = await import("@/lib/integrations/bradesco/client");
				const { buildBradescoQuery } = await import("@/lib/integrations/bradesco/mapping");
				await createBradescoClient(ref.configuracao).cancel({ ...buildBradescoQuery(ref.configuracao, ref.numeroProvedor), codigoBaixa: 57 });
			}
			await db
				.update(paymentChargeOrders)
				.set({ proximaSincronizacaoEm: bradescoPollingDate(order.dataVencimento) })
				.where(eq(paymentChargeOrders.id, order.id));
		}
	} catch (error) {
		if (order.status === "PENDENTE_REGISTRO" && error instanceof PaymentChargeProviderError && error.definitive) {
			await db
				.update(paymentChargeOrders)
				.set({
					status: "FALHOU",
					bloqueadoEm: null,
					erroCodigo: "REGISTRO_RECUSADO",
					erroMensagem: "O provedor recusou os dados do pagamento. Confira os dados e tente novamente.",
				})
				.where(and(eq(paymentChargeOrders.id, orderId), eq(paymentChargeOrders.status, "PENDENTE_REGISTRO")));
			throw error;
		}
		await db
			.update(paymentChargeOrders)
			.set({
				bloqueadoEm: null,
				tentativasSincronizacao: order.tentativasSincronizacao + 1,
				proximaSincronizacaoEm: new Date(Date.now() + Math.min(3600, 30 * 2 ** Math.min(7, order.tentativasSincronizacao)) * 1000),
				erroCodigo: "SINCRONIZACAO_FALHOU",
				erroMensagem: "Não foi possível sincronizar o pagamento. A consulta será retomada automaticamente.",
			})
			.where(eq(paymentChargeOrders.id, orderId));
		throw error;
	}
}

export async function registerPaymentCharge({
	organizationId,
	chargeId,
	payer,
}: {
	organizationId: string;
	chargeId: string;
	payer?: TPaymentChargePayer;
}): Promise<{ url: string; orderId: string }> {
	const order = await db.transaction(async (tx) => {
		const [charge] = await tx
			.select()
			.from(paymentCharges)
			.where(and(eq(paymentCharges.id, chargeId), eq(paymentCharges.organizacaoId, organizationId)))
			.for("update");
		if (!charge || charge.status !== "ABERTA" || (charge.dataExpiracao && charge.dataExpiracao <= new Date()))
			throw new createHttpError.Conflict("Esta cobrança não está aberta para pagamento.");
		const { config } = await loadChargeIntegration(tx, organizationId, charge.integracaoId);
		let active = await tx.query.paymentChargeOrders.findFirst({
			where: and(eq(paymentChargeOrders.cobrancaId, charge.id), inArray(paymentChargeOrders.status, ["PENDENTE_REGISTRO", "REGISTRADO"])),
		});
		// Expired orders must be canceled at the provider before replacement. Caller retries after reconciliation.
		if (active?.dataExpiracao && active.dataExpiracao <= new Date()) return { ...active, expired: true };
		if (!active) {
			if (payer) await tx.update(paymentCharges).set({ pagador: payer }).where(eq(paymentCharges.id, charge.id));
			const expiresAt =
				config.tipo === "PAGARME"
					? new Date(Math.min(Date.now() + config.cobranca.validadeRegistroMinutos * 60_000, charge.dataExpiracao?.getTime() ?? Infinity))
					: charge.dataExpiracao;
			const [created] = await tx
				.insert(paymentChargeOrders)
				.values({
					organizacaoId: organizationId,
					cobrancaId: charge.id,
					integracaoId: charge.integracaoId,
					valor: charge.valor,
					dataVencimento: charge.dataVencimento,
					dataExpiracao: expiresAt,
					proximaSincronizacaoEm: new Date(),
				})
				.onConflictDoNothing()
				.returning();
			active =
				created ??
				(await tx.query.paymentChargeOrders.findFirst({
					where: and(eq(paymentChargeOrders.cobrancaId, charge.id), inArray(paymentChargeOrders.status, ["PENDENTE_REGISTRO", "REGISTRADO"])),
				}));
		}
		if (!active) throw new createHttpError.Conflict("Atualize a página para consultar o pagamento.");
		return { ...active, expired: false };
	});
	if (order.expired) {
		const { adapter, ref } = await loadPaymentChargeOrder(organizationId, order.id);
		const observation = await adapter.cancel(ref);
		await observePaymentCharge({ organizationId, orderId: order.id, observation, origin: "PAGINA_PUBLICA" });
		if (!["CANCELADO", "EXPIRADO"].includes(observation.status))
			throw new createHttpError.Conflict("Pagamento em processamento. Aguarde a confirmação.");
		return registerPaymentCharge({ organizationId, chargeId, payer });
	}
	if (order.status === "PENDENTE_REGISTRO") {
		const [claimed] = await db
			.update(paymentChargeOrders)
			.set({ bloqueadoEm: new Date() })
			.where(
				and(
					eq(paymentChargeOrders.id, order.id),
					eq(paymentChargeOrders.status, "PENDENTE_REGISTRO"),
					or(isNull(paymentChargeOrders.bloqueadoEm), lt(paymentChargeOrders.bloqueadoEm, new Date(Date.now() - 5 * 60_000))),
				),
			)
			.returning({ id: paymentChargeOrders.id });
		if (claimed) await synchronizePaymentChargeOrder(organizationId, order.id);
	}
	const current = await db.query.paymentChargeOrders.findFirst({ where: eq(paymentChargeOrders.id, order.id) });
	if (current?.status !== "REGISTRADO" || !current.artefatos?.urlPagamento)
		throw new createHttpError.Conflict("Pagamento em processamento. Aguarde alguns instantes e tente novamente.");
	return { url: current.artefatos.urlPagamento, orderId: current.id };
}
