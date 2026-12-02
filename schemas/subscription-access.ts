import { ManualPaymentMethodEnum, SubscriptionBillingModeEnum } from "@/schemas/enums";
import z from "zod";

/**
 * Concessões de acesso e cobrança fora do Stripe — ver lib/subscriptions/manual-billing.ts.
 * Só o admin edita: estes campos ficam fora de `OrganizationSchema` de propósito, porque a rota
 * de configurações da própria loja aceita aquele schema.
 */

const dateTimeField = (label: string) =>
	z
		.string({ required_error: `${label} não informada.`, invalid_type_error: `Tipo não válido para a ${label.toLowerCase()}.` })
		.datetime({ message: `Tipo não válido para a ${label.toLowerCase()}.` })
		.transform((value) => new Date(value));

export const OrganizationSubscriptionAccessSchema = z.object({
	assinaturaCobranca: SubscriptionBillingModeEnum,
	assinaturaIsenta: z.boolean({
		required_error: "Isenção não informada.",
		invalid_type_error: "Tipo não válido para a isenção.",
	}),
	assinaturaCortesiaFim: z
		.string({ invalid_type_error: "Tipo não válido para o fim da cortesia." })
		.datetime({ message: "Tipo não válido para o fim da cortesia." })
		.optional()
		.nullable()
		.transform((value) => (value ? new Date(value) : null)),
	assinaturaConcessaoMotivo: z
		.string({ invalid_type_error: "Tipo não válido para o motivo da concessão." })
		.max(500, "O motivo da concessão deve ter no máximo 500 caracteres.")
		.optional()
		.nullable()
		.transform((value) => (value?.trim() ? value.trim() : null)),
});
export type TOrganizationSubscriptionAccess = z.infer<typeof OrganizationSubscriptionAccessSchema>;

export const OrganizationManualPaymentSchema = z
	.object({
		valor: z
			.number({ required_error: "Valor do pagamento não informado.", invalid_type_error: "Tipo não válido para o valor do pagamento." })
			.positive("O valor do pagamento deve ser maior que zero."),
		meioPagamento: ManualPaymentMethodEnum,
		dataVencimento: z
			.string({ invalid_type_error: "Tipo não válido para a data de vencimento." })
			.datetime({ message: "Tipo não válido para a data de vencimento." })
			.optional()
			.nullable()
			.transform((value) => (value ? new Date(value) : null)),
		dataPagamento: dateTimeField("Data do pagamento"),
		periodoInicio: dateTimeField("Data de início do período"),
		periodoFim: dateTimeField("Data de fim do período"),
		observacao: z
			.string({ invalid_type_error: "Tipo não válido para a observação." })
			.max(500, "A observação deve ter no máximo 500 caracteres.")
			.optional()
			.nullable()
			.transform((value) => (value?.trim() ? value.trim() : null)),
	})
	.refine((payment) => payment.periodoFim > payment.periodoInicio, {
		message: "O fim do período precisa ser depois do início.",
		path: ["periodoFim"],
	});
export type TOrganizationManualPayment = z.infer<typeof OrganizationManualPaymentSchema>;
