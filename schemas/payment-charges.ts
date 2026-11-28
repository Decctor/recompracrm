import { z } from "zod";
import { PaymentMethodEnum, PaymentChargeOrderStatusEnum, PaymentChargeSplitModelEnum, PaymentChargeSplitRuleTypeEnum } from "./enums";

const text = (field: string) => z.string({ required_error: `${field} não informado.`, invalid_type_error: `Tipo não válido para ${field}.` });
const number = (field: string) =>
	z.number({ required_error: `${field} não informado.`, invalid_type_error: `Tipo não válido para ${field}.` }).finite();
const version = z.literal(1, { required_error: "Versão não informada.", invalid_type_error: "Versão inválida." });
export const EncryptedSecretSchema = z
	.object(
		{ versao: version, cifra: text("Segredo cifrado").min(1) },
		{
			required_error: "Segredo cifrado não informado.",
			invalid_type_error: "Tipo não válido para segredo cifrado.",
		},
	)
	.strict();
export type TEncryptedSecret = z.infer<typeof EncryptedSecretSchema>;
export const PaymentChargePayerSchema = z.object(
	{
		versao: version,
		nome: text("Nome").min(1),
		documento: text("Documento")
			.regex(/^\d{11}$|^\d{14}$/, "Informe CPF ou CNPJ somente com dígitos.")
			.nullable(),
		email: text("E-mail").email().nullable(),
		telefone: text("Telefone").nullable(),
		endereco: z
			.object(
				{
					logradouro: text("Logradouro"),
					numero: text("Número"),
					bairro: text("Bairro"),
					cidade: text("Cidade"),
					uf: text("UF").length(2),
					cep: text("CEP").regex(/^\d{8}$/, "CEP inválido."),
				},
				{ required_error: "Endereço não informado.", invalid_type_error: "Endereço inválido." },
			)
			.nullable(),
	},
	{ required_error: "Pagador não informado.", invalid_type_error: "Tipo não válido para pagador." },
);
export type TPaymentChargePayer = z.infer<typeof PaymentChargePayerSchema>;
export const PaymentChargeSplitSchema = z.object(
	{
		versao: version,
		modelo: PaymentChargeSplitModelEnum,
		regras: z.array(
			z.object(
				{
					recebedorId: text("Recebedor"),
					tipo: PaymentChargeSplitRuleTypeEnum,
					valor: number("Valor").nonnegative(),
					responsavelTaxas: z.boolean({
						required_error: "Responsável pelas taxas não informado.",
						invalid_type_error: "Tipo não válido para responsável pelas taxas.",
					}),
				},
				{ required_error: "Regra de divisão não informada.", invalid_type_error: "Tipo não válido para regra de divisão." },
			),
			{ required_error: "Regras não informadas.", invalid_type_error: "Regras inválidas." },
		),
	},
	{ required_error: "Divisão não informada.", invalid_type_error: "Tipo não válido para divisão." },
);
export type TPaymentChargeSplit = z.infer<typeof PaymentChargeSplitSchema>;
export const PaymentChargeOrderArtifactsSchema = z.object(
	{
		versao: version,
		urlPagamento: text("URL de pagamento").url().optional().nullable(),
		pixCopiaECola: text("Pix copia e cola").optional().nullable(),
		pixTxid: text("Txid").optional().nullable(),
		linhaDigitavel: text("Linha digitável").optional().nullable(),
		codigoBarras: text("Código de barras").optional().nullable(),
	},
	{ required_error: "Artefatos não informados.", invalid_type_error: "Tipo não válido para artefatos." },
);
export type TPaymentChargeOrderArtifacts = z.infer<typeof PaymentChargeOrderArtifactsSchema>;
/** Allowlist from an authenticated provider query; never pass through a raw webhook. Dates are ISO for JSONB. */
export const PaymentChargeObservationSchema = z.object(
	{
		versao: version,
		status: PaymentChargeOrderStatusEnum,
		provedorStatus: text("Status do provedor").nullable(),
		provedorPedidoId: text("Pedido do provedor").nullable(),
		valorPago: number("Valor pago").nonnegative().nullable(),
		metodo: PaymentMethodEnum.nullable(),
		parcelas: number("Parcelas").int().positive().nullable(),
		dataPagamento: text("Data de pagamento").datetime().nullable(),
		artefatos: PaymentChargeOrderArtifactsSchema.nullable(),
		dataExpiracao: text("Data de expiração").datetime().optional().nullable(),
		dataVencimento: text("Data de vencimento").datetime().optional().nullable(),
	},
	{ required_error: "Observação não informada.", invalid_type_error: "Tipo não válido para observação." },
);
export type TPaymentChargeObservation = z.infer<typeof PaymentChargeObservationSchema>;
