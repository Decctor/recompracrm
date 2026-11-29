import type { TPaymentMethodEnum } from "@/schemas/enums";
import type { TPaymentChargeObservation, TPaymentChargePayer, TPaymentChargeSplit, TPaymentChargeOrderArtifacts } from "@/schemas/payment-charges";
import type {
	TPagarmeIntegrationConfig,
	TBradescoCobrancaIntegrationConfig,
	TStripeConnectIntegrationConfig,
	TAsaasIntegrationConfig,
} from "@/schemas/integrations";

export type TChargeOrderRef = {
	integracaoId: string;
	registroId: string;
	numeroProvedor: number;
	provedorPedidoId: string | null;
	artefatos?: TPaymentChargeOrderArtifacts | null;
	/** Immutable registered face value; Bradesco does not report received amount. */
	valor?: number;
	dataInsercao?: Date;
	registroEnviadoEm?: Date | null;
	estornoEnviadoEm?: Date | null;
	/** Durable single-write reservation, required by providers without an idempotency guarantee. */
	reserveMutation?: (operation: "REGISTRO" | "ESTORNO") => Promise<void>;
	configuracao: TPagarmeIntegrationConfig | TBradescoCobrancaIntegrationConfig | TStripeConnectIntegrationConfig | TAsaasIntegrationConfig;
};
export type TRegisterChargeOrderInput = TChargeOrderRef & {
	cobrancaId: string;
	valor: number;
	moeda: string;
	metodosAceitos: TPaymentMethodEnum[];
	parcelasMaximas: number | null;
	pagador: TPaymentChargePayer | null;
	divisao: TPaymentChargeSplit | null;
	dataVencimento: Date | null;
	dataExpiracao: Date | null;
	/** Checkout return URL is transient; never persist the public bearer token in provider evidence. */
	urlRetorno?: string;
};
export type TPaymentChargeFee = { referencia: string; valor: number; dataDisponibilidade: Date | null };
export type TPaymentChargeProviderAdapter = {
	provider: "PAGARME" | "BRADESCO" | "STRIPE_CONNECT" | "ASAAS";
	capabilities: {
		metodos: TPaymentMethodEnum[];
		registroNaAbertura: boolean;
		alteraVencimento: boolean;
		estorno: boolean;
		webhook: "CONSULTAR" | "GATILHO";
		divisao: boolean;
	};
	register(input: TRegisterChargeOrderInput): Promise<TPaymentChargeObservation>;
	fetch(ref: TChargeOrderRef): Promise<TPaymentChargeObservation>;
	/**
	 * Same as fetch, but `null` when the provider authoritatively says the order does not exist
	 * (searched by our number). Never registers. Transport and ambiguous errors still throw.
	 */
	lookup(ref: TChargeOrderRef): Promise<TPaymentChargeObservation | null>;
	cancel(ref: TChargeOrderRef): Promise<TPaymentChargeObservation>;
	changeDueDate?(ref: TChargeOrderRef, dataVencimento: Date): Promise<TPaymentChargeObservation>;
	refund?(ref: TChargeOrderRef, valor: number): Promise<TPaymentChargeObservation>;
	fetchFees?(ref: TChargeOrderRef): Promise<TPaymentChargeFee[]>;
	resolveWebhook(request: Request): Promise<{ integrationId: string; providerOrderId: string | null } | null>;
};
