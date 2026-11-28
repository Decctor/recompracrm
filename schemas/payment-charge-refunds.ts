import { z } from "zod";
import { PaymentMethodEnum } from "./enums";
const text = (field: string) =>
	z
		.string({ required_error: `${field} não informado.`, invalid_type_error: `${field} inválido.` })
		.trim()
		.min(1);
/** A declaration of an already completed return, never an instruction to transfer money. */
export const ManualPaymentChargeRefundSchema = z.object({
	cobrancaId: text("Cobrança"),
	contaFinanceiraId: text("Conta da devolução"),
	metodo: PaymentMethodEnum.refine((method) => ["PIX", "OUTRO"].includes(method), "Informe Pix ou transferência/outra forma para a devolução manual."),
	comprovante: text("Descrição ou referência da devolução").min(3).max(500),
});
export type TManualPaymentChargeRefund = z.infer<typeof ManualPaymentChargeRefundSchema>;
