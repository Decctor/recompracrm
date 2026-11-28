import "server-only";
import createHttpError from "http-errors";
import { loadChargeIntegration } from "@/lib/payment-charges/create";
import { db } from "@/services/drizzle";
import type { TShopPaymentConfiguration } from "@/schemas/shop";

export async function validateShopOnlinePayment(organizationId: string, online: TShopPaymentConfiguration["online"]) {
	if (!online?.ativo || !online.integracaoId) throw new createHttpError.BadRequest("Pagamento online indisponível para esta loja.");
	const { config } = await loadChargeIntegration(db, organizationId, online.integracaoId);
	if ((config.tipo !== "PAGARME" && config.tipo !== "STRIPE_CONNECT") || online.metodos.some((method) => !config.cobranca.metodos.includes(method)))
		throw new createHttpError.BadRequest("Selecione uma integração Pagar.me ou Stripe ativa que aceite os métodos escolhidos.");
	return { ...online, integracaoId: online.integracaoId };
}
