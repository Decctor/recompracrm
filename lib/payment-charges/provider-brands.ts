import type { TIntegrationTipoEnum } from "@/schemas/enums";

export type TPaymentProviderType = Extract<TIntegrationTipoEnum, "PAGARME" | "STRIPE_CONNECT" | "ASAAS" | "BRADESCO_COBRANCA">;

export type TPaymentProviderBrand = {
	id: TPaymentProviderType;
	nome: string;
	descricao: string;
	/** Logotipo horizontal, para o card da página de integrações. `srcDark` quando a cor original some no tema escuro. */
	logo: { src: string; srcDark?: string; width: number; height: number };
	/** Símbolo quadrado, para avatares (checkout, listas). */
	icon: string;
	/** O símbolo já traz o próprio fundo (ex.: Asaas): ocupa o avatar inteiro, sem respiro. */
	iconFilled?: boolean;
};

// Assets em public/integrations, baixados das fontes oficiais de cada marca (ver README do módulo).
export const PAYMENT_PROVIDER_BRANDS: Record<TPaymentProviderType, TPaymentProviderBrand> = {
	PAGARME: {
		id: "PAGARME",
		nome: "Pagar.me",
		descricao: "Links de pagamento com Pix e cartão, recebidos na conta Pagar.me da sua empresa.",
		logo: { src: "/integrations/pagarme-wordmark.svg", srcDark: "/integrations/pagarme-wordmark-dark.svg", width: 1129, height: 306 },
		icon: "/integrations/pagarme-mark.svg",
	},
	STRIPE_CONNECT: {
		id: "STRIPE_CONNECT",
		nome: "Stripe",
		descricao: "Links com cartão à vista, Pix e boleto, recebidos na conta Stripe da sua empresa.",
		logo: { src: "/integrations/stripe-wordmark.svg", width: 77, height: 32 },
		icon: "/integrations/stripe-mark.svg",
	},
	ASAAS: {
		id: "ASAAS",
		nome: "Asaas",
		descricao: "Links de pagamento com Pix, cartão e boleto, recebidos na conta Asaas da sua empresa.",
		logo: { src: "/integrations/asaas-wordmark.svg", srcDark: "/integrations/asaas-wordmark-dark.svg", width: 100, height: 17 },
		icon: "/integrations/asaas-mark.png",
		iconFilled: true,
	},
	BRADESCO_COBRANCA: {
		id: "BRADESCO_COBRANCA",
		nome: "Bradesco",
		descricao: "Boletos com Pix registrados na conta bancária Bradesco da sua empresa.",
		logo: { src: "/integrations/bradesco-wordmark.svg", width: 123, height: 23 },
		icon: "/integrations/bradesco-mark.svg",
	},
};

export function getPaymentProviderBrand(tipo: string | null | undefined): TPaymentProviderBrand | null {
	return tipo && tipo in PAYMENT_PROVIDER_BRANDS ? PAYMENT_PROVIDER_BRANDS[tipo as TPaymentProviderType] : null;
}
