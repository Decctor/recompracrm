import type Stripe from "stripe";
import { PaymentChargeObservationSchema } from "@/schemas/payment-charges";
import type { TRegisterChargeOrderInput } from "@/lib/payment-charges/providers/types";
import { PaymentChargeProviderError } from "@/lib/payment-charges/providers/errors";

export function getStripeIntent(session: Stripe.Checkout.Session) {
	return session.payment_intent && typeof session.payment_intent !== "string" ? session.payment_intent : null;
}
export function getStripeCharge(session: Stripe.Checkout.Session) {
	const charge = getStripeIntent(session)?.latest_charge;
	return charge && typeof charge !== "string" ? charge : null;
}
export function stripeRefundPending(session: Stripe.Checkout.Session) {
	return getStripeCharge(session)?.refunds?.data.some((refund) => refund.status === "pending" || refund.status === "requires_action") ?? false;
}
export function buildStripeSession(input: TRegisterChargeOrderInput, now = Date.now()): Stripe.Checkout.SessionCreateParams {
	if (input.configuracao.tipo !== "STRIPE_CONNECT") throw new Error("Configuração Stripe inválida.");
	if (input.divisao || !input.urlRetorno) throw new PaymentChargeProviderError("Configuração de checkout Stripe inválida.", true);
	const amount = Math.round(input.valor * 100);
	if (input.metodosAceitos.includes("BOLETO") && (amount < 500 || amount > 4_999_999))
		throw new PaymentChargeProviderError("Boleto Stripe aceita valores de R$ 5 a R$ 49.999,99.", true);
	const configured = new Set<string>(input.configuracao.cobranca.metodos);
	const methods: Stripe.Checkout.SessionCreateParams.PaymentMethodType[] = input.metodosAceitos.map((method) => {
		if (!configured.has(method)) throw new PaymentChargeProviderError("Método não habilitado na integração Stripe.", true);
		if (method === "CARTAO_CREDITO") return "card";
		if (method === "PIX") return "pix";
		if (method === "BOLETO") return "boleto";
		throw new PaymentChargeProviderError("Método não suportado pela Stripe.", true);
	});
	const fee = Math.round((amount * input.configuracao.taxaPlataformaBps) / 10_000);
	return {
		mode: "payment",
		client_reference_id: String(input.numeroProvedor),
		metadata: { registroId: input.registroId, cobrancaId: input.cobrancaId },
		payment_intent_data: {
			metadata: { registroId: input.registroId, cobrancaId: input.cobrancaId },
			...(fee > 0 ? { application_fee_amount: fee } : {}),
		},
		line_items: [{ quantity: 1, price_data: { currency: "brl", unit_amount: amount, product_data: { name: "Pagamento de venda" } } }],
		payment_method_types: methods,
		// Card installments are deliberately disabled in v1.
		payment_method_options: methods.includes("card") ? { card: { installments: { enabled: false } } } : undefined,
		expires_at: Math.floor(now / 1000) + Math.min(1440, Math.max(30, input.configuracao.cobranca.validadeRegistroMinutos)) * 60,
		success_url: input.urlRetorno,
		cancel_url: input.urlRetorno,
		...(input.pagador?.email ? { customer_email: input.pagador.email } : {}),
	};
}

/** Only expanded, authenticated reads are evidence. Never map webhook objects directly. */
export function mapStripeSession(session: Stripe.Checkout.Session) {
	const intent = getStripeIntent(session);
	const charge = getStripeCharge(session);
	const paid = session.status === "complete" && session.payment_status === "paid";
	const refunded = !!charge?.refunded && charge.amount_refunded === charge.amount;
	const pending = stripeRefundPending(session);
	const status = refunded
		? "ESTORNADO"
		: paid
			? "PAGO"
			: intent?.status === "canceled"
				? "CANCELADO"
				: session.status === "expired"
					? "EXPIRADO"
					: "REGISTRADO";
	const method = charge?.payment_method_details?.type;
	const voucher = intent?.next_action?.boleto_display_details?.hosted_voucher_url;
	return PaymentChargeObservationSchema.parse({
		versao: 1,
		status,
		provedorStatus: charge?.disputed
			? "disputed"
			: pending
				? "refund_pending"
				: (charge?.amount_refunded ?? 0) > 0 && !refunded
					? "partially_refunded"
					: session.status,
		provedorPedidoId: session.id,
		// Missing expansion must never fabricate payment from the Checkout face value.
		valorPago: paid ? (intent?.amount_received === undefined ? null : intent.amount_received / 100) : null,
		metodo: method === "card" ? "CARTAO_CREDITO" : method === "pix" ? "PIX" : method === "boleto" ? "BOLETO" : null,
		parcelas: paid ? 1 : null,
		dataPagamento: null,
		artefatos: { versao: 1, urlPagamento: voucher ?? session.url ?? null },
		// A completed async boleto outlives the Checkout session: do not renew/cancel it at expires_at.
		dataExpiracao: session.status === "open" ? new Date(session.expires_at * 1000).toISOString() : null,
	});
}
