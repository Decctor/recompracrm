import { z } from "zod";
import { PaymentChargeObservationSchema } from "@/schemas/payment-charges";
import type { TRegisterChargeOrderInput } from "@/lib/payment-charges/providers/types";
import { PaymentChargeProviderError } from "@/lib/payment-charges/providers/errors";

export const AsaasPaymentSchema = z.object({
	id: z.string().startsWith("pay_"),
	externalReference: z.string().nullable().optional(),
	status: z.string(),
	value: z.number().finite().nonnegative(),
	netValue: z.number().finite().nullable().optional(),
	billingType: z.string(),
	deleted: z.boolean().optional(),
	invoiceUrl: z.string().url().nullable().optional(),
	bankSlipUrl: z.string().url().nullable().optional(),
	dueDate: z.string().nullable().optional(),
	creditDate: z.string().nullable().optional(),
	estimatedCreditDate: z.string().nullable().optional(),
	paymentDate: z.string().nullable().optional(),
	refunds: z
		.array(z.object({ status: z.string(), value: z.number().optional() }))
		.nullable()
		.optional(),
});
export type TAsaasPayment = z.infer<typeof AsaasPaymentSchema>;
export const ASAAS_PAID_STATUSES = [
	"CONFIRMED",
	"RECEIVED",
	"REFUND_REQUESTED",
	"REFUND_IN_PROGRESS",
	"CHARGEBACK_REQUESTED",
	"CHARGEBACK_DISPUTE",
	"AWAITING_CHARGEBACK_REVERSAL",
];
export function mapAsaasPayment(payload: unknown) {
	const payment = AsaasPaymentSchema.parse(payload);
	if (payment.status === "RECEIVED_IN_CASH" || payment.billingType === "RECEIVED_IN_CASH")
		throw new Error("Recebimento manual no Asaas exige conciliação; não comprova recebimento pelo provedor.");
	const paid = ASAAS_PAID_STATUSES.includes(payment.status);
	const pendingRefund = payment.refunds?.find((refund) => ["PENDING", "AWAITING_CRITICAL_ACTION_AUTHORIZATION"].includes(refund.status));
	if (!paid && !["REFUNDED", "PENDING", "OVERDUE", "AWAITING_RISK_ANALYSIS", "AUTHORIZED"].includes(payment.status))
		throw new Error("Estado Asaas não reconhecido. Concilie antes de alterar a cobrança.");
	return PaymentChargeObservationSchema.parse({
		versao: 1,
		status: payment.status === "REFUNDED" ? "ESTORNADO" : paid ? "PAGO" : payment.deleted ? "CANCELADO" : "REGISTRADO",
		provedorStatus:
			payment.status === "REFUNDED" || payment.status.includes("CHARGEBACK")
				? payment.status
				: pendingRefund
					? pendingRefund.status === "PENDING"
						? "REFUND_IN_PROGRESS"
						: pendingRefund.status
					: payment.refunds?.some((row) => row.status === "DONE")
						? "PARTIALLY_REFUNDED"
						: payment.status,
		provedorPedidoId: payment.id,
		valorPago: paid ? payment.value : null,
		metodo:
			payment.billingType === "PIX"
				? "PIX"
				: payment.billingType === "CREDIT_CARD"
					? "CARTAO_CREDITO"
					: payment.billingType === "BOLETO"
						? "BOLETO"
						: null,
		parcelas: paid ? 1 : null,
		dataPagamento: null,
		artefatos: { versao: 1, urlPagamento: payment.invoiceUrl ?? payment.bankSlipUrl ?? null },
		dataVencimento: payment.dueDate ? new Date(`${payment.dueDate}T12:00:00-03:00`).toISOString() : undefined,
	});
}
export function buildAsaasPayment(input: TRegisterChargeOrderInput, customerId: string) {
	if (input.configuracao.tipo !== "ASAAS") throw new Error("Configuração Asaas inválida.");
	if (input.divisao || input.metodosAceitos.length !== 1 || !input.configuracao.cobranca.metodos.includes(input.metodosAceitos[0] as never))
		throw new PaymentChargeProviderError("Asaas exige um método por cobrança; divisão ainda não habilitada.", true);
	const method = input.metodosAceitos[0];
	return {
		customer: customerId,
		billingType: method === "PIX" ? "PIX" : method === "BOLETO" ? "BOLETO" : "CREDIT_CARD",
		value: input.valor,
		externalReference: input.registroId,
		description: "Pagamento de venda",
		dueDate:
			input.dataVencimento?.toISOString().slice(0, 10) ??
			new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(
				new Date((input.dataInsercao?.getTime() ?? Date.now()) + input.configuracao.cobranca.prazoVencimentoDias * 86400000),
			),
		interest: { value: 0 },
		fine: { value: 0 },
		discount: { value: 0 },
		// No `callback`: Asaas refuses (invalid_object) a successUrl outside the domain registered in the
		// store's own commercial data, which is the store's site, not ours. The payer stays on the Asaas invoice.
	};
}
