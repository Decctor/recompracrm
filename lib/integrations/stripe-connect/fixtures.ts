import type Stripe from "stripe";
import type { TRegisterChargeOrderInput } from "@/lib/payment-charges/providers/types";

export function stripeSession(patch: Record<string, unknown> = {}) {
	return {
		id: "cs_test_order",
		status: "open",
		payment_status: "unpaid",
		client_reference_id: "42",
		metadata: { registroId: "registro", cobrancaId: "cobranca" },
		url: "https://checkout.stripe.com/test",
		expires_at: 1800003600,
		payment_intent: null,
		...patch,
	} as unknown as Stripe.Checkout.Session;
}
export function paidStripeSession(intentPatch: Record<string, unknown> = {}, chargePatch: Record<string, unknown> = {}) {
	return stripeSession({
		status: "complete",
		payment_status: "paid",
		url: null,
		payment_intent: {
			id: "pi_test",
			status: "succeeded",
			amount_received: 10000,
			application_fee_amount: 100,
			latest_charge: {
				id: "ch_test",
				amount: 10000,
				amount_refunded: 0,
				refunded: false,
				disputed: false,
				payment_method_details: { type: "card" },
				refunds: { data: [] },
				balance_transaction: { id: "txn_test", fee: 300, available_on: 1800000000 },
				...chargePatch,
			},
			...intentPatch,
		},
	});
}
export const stripeInput: TRegisterChargeOrderInput = {
	integracaoId: "integration",
	registroId: "registro",
	numeroProvedor: 42,
	provedorPedidoId: null,
	dataInsercao: new Date("2026-11-28T12:00:00Z"),
	configuracao: {
		tipo: "STRIPE_CONNECT",
		contaStripeId: "acct_store",
		livemode: false,
		contaFinanceiraId: "clearing",
		cobranca: { metodos: ["CARTAO_CREDITO", "PIX", "BOLETO"], validadeRegistroMinutos: 60 },
		taxaPlataformaBps: 0,
	},
	cobrancaId: "cobranca",
	valor: 100,
	moeda: "BRL",
	metodosAceitos: ["CARTAO_CREDITO", "PIX"],
	parcelasMaximas: 1,
	pagador: null,
	divisao: null,
	dataVencimento: null,
	dataExpiracao: null,
	urlRetorno: "https://example.com/pagamento/test",
};
