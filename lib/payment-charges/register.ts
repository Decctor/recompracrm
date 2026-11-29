import "server-only";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import { db } from "@/services/drizzle";
import { paymentCharges, paymentChargeOrders, paymentChargeEvents } from "@/services/drizzle/schema";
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
	const adapter = getPaymentChargeProvider(integration.tipo as "PAGARME" | "BRADESCO_COBRANCA" | "STRIPE_CONNECT" | "ASAAS", config);
	const ref = {
		integracaoId: integration.id,
		registroId: order.id,
		numeroProvedor: order.numeroProvedor,
		provedorPedidoId: order.provedorPedidoId,
		artefatos: order.artefatos,
		valor: order.valor,
		dataInsercao: order.dataInsercao,
		registroEnviadoEm: order.registroEnviadoEm,
		estornoEnviadoEm: order.estornoEnviadoEm,
		reserveMutation: async (operation: "REGISTRO" | "ESTORNO") => {
			const field = operation === "REGISTRO" ? "registroEnviadoEm" : "estornoEnviadoEm";
			const [reserved] = await db
				.update(paymentChargeOrders)
				.set({ [field]: new Date() })
				.where(
					and(
						eq(paymentChargeOrders.id, order.id),
						eq(paymentChargeOrders.organizacaoId, organizationId),
						eq(paymentChargeOrders.status, operation === "REGISTRO" ? "PENDENTE_REGISTRO" : "ESTORNO_SOLICITADO"),
						sql`${paymentChargeOrders[field]} IS NULL`,
					),
				)
				.returning({ id: paymentChargeOrders.id });
			if (!reserved) throw new Error("Envio ao provedor já reservado. Consulte antes de repetir.");
		},
		configuracao: config,
	};
	return { order, adapter, ref };
}

/**
 * Resolve a PENDENTE_REGISTRO order by our number WITHOUT registering it. Paths that only want to
 * close or check an order (cancellation, expiry, bank reconciliation) must never create a provider
 * order or a bank título just to settle the doubt. `null` = the provider says it does not exist.
 */
export async function lookupPaymentChargeOrder(organizationId: string, orderId: string, origin: string) {
	const { adapter, ref } = await loadPaymentChargeOrder(organizationId, orderId);
	const observation = await adapter.lookup(ref);
	if (observation) await observePaymentCharge({ organizationId, orderId, observation, origin });
	return observation;
}

/**
 * Close one provider order. A pending registration the provider never received is closed locally;
 * a registered one is cancelled at the provider and only closed on its confirmation. Returns the
 * final observed status, or PAGO when the payer got there first.
 */
export async function closePaymentChargeOrder(organizationId: string, orderId: string, origin: string) {
	const { order, adapter, ref } = await loadPaymentChargeOrder(organizationId, orderId);
	if (order.status === "PENDENTE_REGISTRO") {
		const found = await adapter.lookup(ref);
		if (!found) {
			await db.transaction(async (tx) => {
				const [charge] = await tx.select().from(paymentCharges).where(eq(paymentCharges.id, order.cobrancaId)).for("update");
				const [closed] = await tx
					.update(paymentChargeOrders)
					.set({
						status: "CANCELADO",
						bloqueadoEm: null,
						erroCodigo: null,
						erroMensagem: null,
						versao: sql`${paymentChargeOrders.versao} + 1`,
					})
					.where(and(eq(paymentChargeOrders.id, order.id), eq(paymentChargeOrders.status, "PENDENTE_REGISTRO")))
					.returning({ id: paymentChargeOrders.id });
				if (closed)
					await tx.insert(paymentChargeEvents).values({
						organizacaoId: organizationId,
						cobrancaId: order.cobrancaId,
						registroId: order.id,
						origem: origin,
						tipo: "REGISTRO_DESCARTADO",
						statusAnterior: charge.status,
						statusPosterior: charge.status,
						descricao: "O provedor não tinha este registro. Encerrado sem registrar.",
					});
			});
			return "CANCELADO" as const;
		}
		await observePaymentCharge({ organizationId, orderId, observation: found, origin });
		if (found.status !== "REGISTRADO") return found.status;
		ref.provedorPedidoId = found.provedorPedidoId;
	}
	if (order.status !== "PENDENTE_REGISTRO" && order.status !== "REGISTRADO") return order.status;
	const observation = await adapter.cancel(ref);
	await observePaymentCharge({ organizationId, orderId, observation, origin });
	return observation.status;
}

/** Refund retries stop here; past it a person settles the refund (admin "Cobranças"). */
export const MAX_REFUND_SYNC_ATTEMPTS = 12;

async function recordRefundAttempt(
	order: { id: string; tentativasSincronizacao: number },
	{ giveUp: definitive, pending }: { giveUp: boolean; pending: boolean },
) {
	const attempts = order.tentativasSincronizacao + 1;
	const giveUp = definitive || attempts >= MAX_REFUND_SYNC_ATTEMPTS;
	const backoff = pending ? 5 * 60 : Math.min(3600, 30 * 2 ** Math.min(7, order.tentativasSincronizacao));
	// Fixed copy: this message reaches the store's sale screen, provider error text stays in the logs.
	await db
		.update(paymentChargeOrders)
		.set({
			bloqueadoEm: null,
			tentativasSincronizacao: attempts,
			proximaSincronizacaoEm: giveUp ? null : new Date(Date.now() + backoff * 1000),
			erroCodigo: giveUp ? "ESTORNO_FALHOU" : "ESTORNO_PENDENTE",
			erroMensagem: giveUp
				? "A devolução não foi concluída no provedor. Devolva pelo portal e consulte de novo pelo painel."
				: "A devolução ainda não foi confirmada pelo provedor. Nova consulta automática.",
		})
		.where(and(eq(paymentChargeOrders.id, order.id), eq(paymentChargeOrders.status, "ESTORNO_SOLICITADO")));
}

/** A pending row survives every timeout; retry reuses its number and provider idempotency key. */
export async function synchronizePaymentChargeOrder(organizationId: string, orderId: string) {
	const { order, adapter, ref } = await loadPaymentChargeOrder(organizationId, orderId);
	try {
		if (order.status === "ESTORNO_SOLICITADO") {
			const current = await adapter.fetch(ref);
			if (current.status !== "ESTORNADO") {
				if (!adapter.refund || !adapter.capabilities.estorno)
					throw new PaymentChargeProviderError("Este provedor não faz estorno integrado. Devolva pelo banco e registre a devolução.", true);
				await adapter.refund(ref, order.valor);
			}
			const after = await adapter.fetch(ref);
			await observePaymentCharge({ organizationId, orderId, observation: after, origin: "ESTORNO" });
			// Accepted but not finished at the provider: poll again, and count it so a refund that never
			// completes reaches a person instead of polling forever.
			if (after.status !== "ESTORNADO") await recordRefundAttempt(order, { giveUp: false, pending: true });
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
		if (order.status === "ESTORNO_SOLICITADO") {
			console.error("[payment-charges] Estorno não concluído.", { orderId, error });
			await recordRefundAttempt(order, { giveUp: error instanceof PaymentChargeProviderError && error.definitive, pending: false });
			throw error;
		}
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
	replaced = false,
}: {
	organizationId: string;
	chargeId: string;
	payer?: TPaymentChargePayer;
	/** Internal: an expired order was just replaced. A second expired order means something else is wrong. */
	replaced?: boolean;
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
		if (active?.dataExpiracao && active.dataExpiracao <= new Date()) return { ...active, expired: true, stripe: config.tipo === "STRIPE_CONNECT" };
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
		return { ...active, expired: false, stripe: config.tipo === "STRIPE_CONNECT" };
	});
	if (order.expired) {
		if (order.stripe) {
			// A lost async webhook can leave the old Checkout expiry locally. Consult before
			// replacing: an issued boleto is still payable after the session completed.
			const current = await lookupPaymentChargeOrder(organizationId, order.id, "PAGINA_PUBLICA");
			if (current?.status === "REGISTRADO" && (!current.dataExpiracao || new Date(current.dataExpiracao) > new Date())) {
				if (current.artefatos?.urlPagamento) return { url: current.artefatos.urlPagamento, orderId: order.id };
				throw new createHttpError.Conflict("Pagamento em processamento. Aguarde a confirmação.");
			}
		}
		if (replaced) throw new createHttpError.Conflict("Não foi possível renovar o link de pagamento. Tente novamente em instantes.");
		const status = await closePaymentChargeOrder(organizationId, order.id, "PAGINA_PUBLICA");
		if (!["CANCELADO", "EXPIRADO"].includes(status)) throw new createHttpError.Conflict("Pagamento em processamento. Aguarde a confirmação.");
		return registerPaymentCharge({ organizationId, chargeId, payer, replaced: true });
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
