import { z } from "zod";
import { PaymentChargeObservationSchema, type TPaymentChargeObservation } from "@/schemas/payment-charges";
import type { TRegisterChargeOrderInput } from "@/lib/payment-charges/providers/types";

const TransactionSchema = z.object({ transaction_type: z.string().optional(), installments: z.number().optional() }).passthrough();
export const PagarmeOrderSchema = z.object({
	id: z.string().startsWith("or_"),
	code: z.string().optional(),
	status: z.string(),
	checkouts: z
		.array(
			z.object({ payment_url: z.string().url().optional().nullable(), expires_at: z.string().optional().nullable(), status: z.string().optional() }),
		)
		.default([]),
	charges: z
		.array(
			z.object({
				id: z.string(),
				status: z.string(),
				amount: z.number().int().nonnegative(),
				paid_amount: z.number().int().nonnegative().optional(),
				paid_at: z.string().optional().nullable(),
				payment_method: z.string().optional(),
				last_transaction: TransactionSchema.optional().nullable(),
			}),
		)
		.default([]),
});
export type TPagarmeOrder = z.infer<typeof PagarmeOrderSchema>;

/** Checkout docs describe MINUTES; Pix docs describe SECONDS. Verify checkout unit in sandbox before enablement. */
export function pagarmeExpiration(minutes: number, kind: "checkout" | "pix") {
	return kind === "pix" ? minutes * 60 : minutes;
}
export function buildPagarmeOrder(input: TRegisterChargeOrderInput) {
	if (input.configuracao.tipo !== "PAGARME") throw new Error("Configuração Pagar.me inválida.");
	if (input.divisao) throw new Error("Divisão de pagamentos ainda não habilitada.");
	const payer = input.pagador;
	if (!payer?.documento || !payer.email || !payer.telefone) throw new Error("Complete nome, documento, e-mail e telefone do pagador.");
	const phone = payer.telefone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
	if (!/^\d{10,11}$/.test(phone)) throw new Error("Telefone do pagador inválido.");
	const methods = input.metodosAceitos.map((method) => {
		if (method === "PIX") return "pix";
		if (method === "CARTAO_CREDITO") return "credit_card";
		if (method === "BOLETO") return "boleto";
		throw new Error("Método não suportado pela Pagar.me.");
	});
	const amount = Math.round(input.valor * 100);
	if (!Number.isInteger(input.parcelasMaximas ?? 1) || (input.parcelasMaximas ?? 1) > 12 || (input.parcelasMaximas ?? 1) < 1)
		throw new Error("Parcelamento Pagar.me inválido.");
	const minutes = input.configuracao.cobranca.validadeRegistroMinutos;
	return {
		code: String(input.numeroProvedor),
		closed: true,
		items: [{ amount, quantity: 1, description: "Pagamento de venda", code: input.cobrancaId }],
		customer: {
			name: payer.nome,
			email: payer.email,
			document: payer.documento,
			type: payer.documento.length === 14 ? "company" : "individual",
			...(payer.endereco
				? {
						address: {
							line_1: `${payer.endereco.numero}, ${payer.endereco.logradouro}, ${payer.endereco.bairro}`,
							zip_code: payer.endereco.cep,
							city: payer.endereco.cidade,
							state: payer.endereco.uf,
							country: "BR",
						},
					}
				: {}),
			phones: { mobile_phone: { country_code: "55", area_code: phone.slice(0, 2), number: phone.slice(2) } },
		},
		payments: [
			{
				payment_method: "checkout",
				checkout: {
					accepted_payment_methods: methods,
					expires_in: pagarmeExpiration(minutes, "checkout"),
					...(input.urlRetorno ? { success_url: input.urlRetorno } : {}),
					credit_card: { installments: Array.from({ length: input.parcelasMaximas ?? 1 }, (_, i) => ({ number: i + 1, total: amount })) },
					pix: { expires_in: pagarmeExpiration(minutes, "pix") },
					...(input.dataVencimento ? { boleto: { due_at: input.dataVencimento.toISOString() } } : {}),
				},
			},
		],
	};
}

/**
 * Charge states in which money reached the store. `underpaid`/`overpaid` are real payments with a
 * divergent amount: they become PAGO with the received `paid_amount`, and the state machine turns
 * the charge INCERTA instead of consuming it. `chargedback` and `pending_refund` were paid too; the
 * provider status travels in `provedorStatus` so an admin sees the dispute or the refund in flight.
 */
const PAID_CHARGE_STATUSES = ["paid", "overpaid", "underpaid", "chargedback", "pending_refund"] as const;
export function isPagarmePaidChargeStatus(status: string) {
	return (PAID_CHARGE_STATUSES as readonly string[]).includes(status);
}

export function mapPagarmeOrder(payload: unknown): TPaymentChargeObservation {
	const order = PagarmeOrderSchema.parse(payload);
	const paid = order.charges.filter((charge) => isPagarmePaidChargeStatus(charge.status));
	const refunded = order.charges.length > 0 && order.charges.every((charge) => charge.status === "refunded");
	const checkout = order.checkouts[0];
	// Paid evidence wins over the order status: an underpaid order may still read "pending".
	const status = refunded
		? "ESTORNADO"
		: paid.length > 0
			? "PAGO"
			: order.status === "canceled"
				? "CANCELADO"
				: checkout?.status === "expired"
					? "EXPIRADO"
					: "REGISTRADO";
	const charge = paid[0];
	const method = charge?.payment_method ?? charge?.last_transaction?.transaction_type;
	const unusual = paid.find((item) => item.status !== "paid");
	return PaymentChargeObservationSchema.parse({
		versao: 1,
		status,
		provedorStatus: unusual?.status ?? order.status,
		provedorPedidoId: order.id,
		valorPago: status === "PAGO" ? paid.reduce((sum, item) => sum + (item.paid_amount ?? item.amount), 0) / 100 : null,
		metodo: method === "pix" ? "PIX" : method === "credit_card" ? "CARTAO_CREDITO" : method === "boleto" ? "BOLETO" : null,
		parcelas: charge?.last_transaction?.installments ?? (charge ? 1 : null),
		dataPagamento: charge?.paid_at ? new Date(charge.paid_at).toISOString() : null,
		artefatos: { versao: 1, urlPagamento: checkout?.payment_url ?? null },
		dataExpiracao: checkout?.expires_at ? new Date(checkout.expires_at).toISOString() : undefined,
	});
}
