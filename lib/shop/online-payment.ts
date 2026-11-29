import "server-only";
import createHttpError from "http-errors";
import { loadChargeIntegration } from "@/lib/payment-charges/create";
import { db } from "@/services/drizzle";
import type { TShopPaymentConfiguration } from "@/schemas/shop";

export async function validateShopOnlinePayment(organizationId: string, online: TShopPaymentConfiguration["online"]) {
	if (!online?.ativo || !online.integracaoId) throw new createHttpError.BadRequest("Pagamento online indisponível para esta loja.");
	const { config } = await loadChargeIntegration(db, organizationId, online.integracaoId);
	if (
		(config.tipo !== "PAGARME" && config.tipo !== "STRIPE_CONNECT" && config.tipo !== "ASAAS") ||
		online.metodos.some((method) => !config.cobranca.metodos.includes(method))
	)
		throw new createHttpError.BadRequest("Selecione uma integração Pagar.me, Stripe ou Asaas ativa que aceite os métodos escolhidos.");
	if (config.tipo === "ASAAS" && online.metodos.length !== 1) throw new createHttpError.BadRequest("Asaas exige um método por cobrança online.");
	return { ...online, integracaoId: online.integracaoId };
}
