import { BOLETO_EXPIRES_AFTER_DAYS, PIX_MANDATE_MAX_AMOUNT_CENTS, SUBSCRIPTION_ADDONS, type TSubscriptionAddonKey } from "@/config";
import { MODULAR_SUBSCRIPTION_METADATA, buildSubscriptionLineItems } from "@/lib/subscriptions/entitlements";
import { hasChargeableStripeSubscription } from "@/lib/subscriptions/stripe-status";
import type { TSubscriptionAddonEnum, TSubscriptionBasePlanEnum, TSubscriptionCycleEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import { type TOrganizationEntity, organizations } from "@/services/drizzle/schema";
import { getStripeClient, getStripeSalesAccount, resolveStripeAccount } from "@/services/stripe";
import type { TStripeAccountEnum as TStripeAccount } from "@/schemas/enums";
import { eq } from "drizzle-orm";
import createHttpError from "http-errors";
import type Stripe from "stripe";

// ============================================================================
// Checkout da assinatura de uma organização (plano-base + adicionais). Um só caminho para o
// botão do app (generate-checkout) e para o link de assinatura (checkout-links): o webhook
// sincroniza plano e recursos pelos itens da assinatura e pela marca MODULAR, então os dois
// precisam montar a sessão do mesmo jeito.
// ============================================================================

/** Colunas da organização que o checkout lê. */
export const SUBSCRIPTION_CHECKOUT_ORGANIZATION_COLUMNS = {
	id: true,
	nome: true,
	email: true,
	telefone: true,
	stripeCustomerId: true,
	stripeConta: true,
	stripeSubscriptionStatus: true,
	assinaturaCobranca: true,
} as const;

type TSubscriptionCheckoutOrganization = Pick<TOrganizationEntity, keyof typeof SUBSCRIPTION_CHECKOUT_ORGANIZATION_COLUMNS>;

export type TCreateOrganizationSubscriptionCheckoutParams = {
	organization: TSubscriptionCheckoutOrganization;
	selection: { basePlan: TSubscriptionBasePlanEnum; cycle: TSubscriptionCycleEnum; addons: TSubscriptionAddonEnum[] };
	/** Quem compra. No app, o usuário da sessão; no link, ninguém (cai nos dados da organização). */
	buyer: { email: string | null; phone: string | null };
	successUrl: string;
	cancelUrl: string;
	/**
	 * Sessão anterior do mesmo chamador, reaproveitada se ainda estiver aberta para o mesmo customer.
	 * O link de assinatura passa a sua: dois cliques seguidos levam à mesma página do Stripe.
	 */
	reusableSession?: { id: string | null; account: TStripeAccount | null } | null;
};

export async function createOrganizationSubscriptionCheckout({
	organization,
	selection,
	buyer,
	successUrl,
	cancelUrl,
	reusableSession,
}: TCreateOrganizationSubscriptionCheckoutParams) {
	// Cobrada pela nossa equipe (boleto/PIX): um checkout faria a loja pagar duas vezes. Mudar de
	// forma de cobrança é decisão do admin (ACESSO E COBRANÇA), não da loja.
	if (organization.assinaturaCobranca === "MANUAL") {
		throw new createHttpError.BadRequest(
			"A assinatura desta organização é cobrada diretamente pela equipe RecompraCRM. Fale com a gente para alterar o plano ou a forma de pagamento.",
		);
	}

	// Um checkout novo criaria uma segunda assinatura ao lado da que ainda cobra.
	if (hasChargeableStripeSubscription(organization.stripeSubscriptionStatus)) {
		throw new createHttpError.BadRequest(
			"Esta organização já possui uma assinatura. Para trocar de plano ou de forma de pagamento, use o portal de cobrança.",
		);
	}

	// A consultoria só existe no ciclo mensal — o Stripe não mistura intervalos (mensal + anual)
	// numa mesma assinatura.
	const lineItemsResult = buildSubscriptionLineItems(selection);
	if (!lineItemsResult.ok) {
		if (lineItemsResult.reason === "ADDON_UNAVAILABLE_IN_CYCLE") {
			const addonName = SUBSCRIPTION_ADDONS[lineItemsResult.item as TSubscriptionAddonKey].name;
			throw new createHttpError.BadRequest(`O adicional ${addonName} está disponível apenas no plano mensal.`);
		}
		throw new createHttpError.InternalServerError("Price ID do Stripe não configurado para este plano.");
	}

	// Convenção ctrl_* lida pelo Control (Syncroniza) para identificação determinística
	// da venda/assinatura — vincula organização, e-mail e telefone do comprador.
	// Vai na session, na subscription e no customer, para chegar em qualquer evento.
	const controlMetadata: Record<string, string> = {
		ctrl_organizacao_id: organization.id,
		ctrl_organizacao_nome: organization.nome,
	};
	const buyerEmail = buyer.email || organization.email;
	if (buyerEmail) controlMetadata.ctrl_email = buyerEmail;
	const buyerPhone = buyer.phone || organization.telefone;
	if (buyerPhone) controlMetadata.ctrl_phone = buyerPhone;

	// O checkout nasce na conta de vendas. Um customer de outra conta (o da SYNCRONIZA, de uma
	// assinatura já encerrada) não serve: o price e a sessão precisam estar na mesma conta que ele.
	// Esse customer é abandonado — sem assinatura cobrável, nada mais acontece nele.
	const salesAccount = getStripeSalesAccount();
	const stripe = getStripeClient(salesAccount);
	const stripeCustomerId = await ensureOrganizationSalesAccountCustomer({
		organization,
		salesAccount,
		stripe,
		customerEmail: organization.email || buyer.email,
		controlMetadata,
	});

	// Reaproveita a sessão do próprio chamador enquanto estiver aberta: mesmos itens, mesmo customer.
	if (reusableSession?.id && reusableSession.account === salesAccount) {
		const previous = await retrieveCheckoutSessionSafely({ stripe, sessionId: reusableSession.id });
		const previousCustomerId = typeof previous?.customer === "string" ? previous.customer : previous?.customer?.id;
		if (previous?.status === "open" && previous.url && previousCustomerId === stripeCustomerId) {
			console.log("[INFO] [SUBSCRIPTION_CHECKOUT] Sessão aberta reaproveitada:", { organizationId: organization.id, sessionId: previous.id });
			return { checkoutUrl: previous.url, checkoutSessionId: previous.id, stripeConta: salesAccount, reused: true };
		}
	}

	// Qualquer outra sessão aberta do customer (outro botão, outra aba, o link e o app ao mesmo
	// tempo) é expirada antes: duas sessões pagáveis viram duas assinaturas.
	await expireOpenCheckoutSessions({ stripe, customerId: stripeCustomerId, organizationId: organization.id });

	// Nada do plano é gravado aqui. O plano-base, os adicionais e os recursos só chegam à
	// organização quando a assinatura existe no Stripe: o webhook lê os itens dela e sincroniza
	// (lib/subscriptions/entitlements-sync.ts). Um checkout aberto e abandonado não muda nada.

	// PIX (via PIX Automático) só se aplica ao ciclo mensal — o mandato opera em
	// payment_schedule "monthly" e não suporta débito único anual.
	// Boleto vale para mensal e anual (cada renovação emite um novo voucher por e-mail).
	// Ambos ficam atrás de flag: enquanto o método não estiver ativado na conta Stripe,
	// incluí-lo em payment_method_types faz o create da sessão falhar por inteiro (derruba
	// até o cartão). Com os dois flags off, mantemos o comportamento atual (payment methods
	// dinâmicos definidos no Dashboard) intacto.
	const pixEnabled = process.env.STRIPE_PIX_ENABLED === "true";
	const acceptsPix = pixEnabled && selection.cycle === "MENSAL";
	const acceptsBoleto = process.env.STRIPE_BOLETO_ENABLED === "true";
	const restrictsPaymentMethods = acceptsPix || acceptsBoleto;

	const checkoutSession = await stripe.checkout.sessions.create({
		customer: stripeCustomerId,
		line_items: lineItemsResult.lineItems,
		mode: "subscription",
		// Só restringimos os métodos quando algum flag ativa um método explícito; caso
		// contrário omitimos para preservar os payment methods dinâmicos do Dashboard.
		...(restrictsPaymentMethods && {
			payment_method_types: [
				"card",
				...(acceptsPix ? ["pix"] : []),
				...(acceptsBoleto ? ["boleto"] : []),
			] as Stripe.Checkout.SessionCreateParams.PaymentMethodType[],
		}),
		allow_promotion_codes: true,
		success_url: successUrl,
		cancel_url: cancelUrl,
		// Teto do mandato PIX no maior combo mensal possível (plano-base mais caro + todos os
		// adicionais), para que trocar de plano ou contratar um adicional não exija reautorização.
		// O próprio mandato autoriza os débitos recorrentes — as renovações usam o método
		// salvo, sem precisar de payment_settings na sessão (parâmetro inexistente aqui).
		...(restrictsPaymentMethods && {
			payment_method_options: {
				...(acceptsPix && {
					pix: {
						mandate_options: {
							amount: PIX_MANDATE_MAX_AMOUNT_CENTS,
							amount_type: "maximum" as const,
							currency: "brl",
							payment_schedule: "monthly" as const,
							reference: "RecompraCRM Assinatura",
						},
					},
				}),
				...(acceptsBoleto && {
					boleto: { expires_after_days: BOLETO_EXPIRES_AFTER_DAYS },
				}),
			},
		}),
		metadata: controlMetadata,
		subscription_data: {
			metadata: {
				organizationId: organization.id,
				...controlMetadata,
				// Marca a assinatura como governada pelos itens (plano-base + adicionais).
				...MODULAR_SUBSCRIPTION_METADATA,
			},
		},
	});

	if (!checkoutSession.url) throw new createHttpError.InternalServerError("Erro ao criar sessão de checkout.");
	console.log("[INFO] [SUBSCRIPTION_CHECKOUT] Checkout session created:", { organizationId: organization.id, sessionId: checkoutSession.id });

	return { checkoutUrl: checkoutSession.url, checkoutSessionId: checkoutSession.id, stripeConta: salesAccount, reused: false };
}
export type TCreateOrganizationSubscriptionCheckoutResult = Awaited<ReturnType<typeof createOrganizationSubscriptionCheckout>>;

async function ensureOrganizationSalesAccountCustomer({
	organization,
	salesAccount,
	stripe,
	customerEmail,
	controlMetadata,
}: {
	organization: TSubscriptionCheckoutOrganization;
	salesAccount: TStripeAccount;
	stripe: Stripe;
	customerEmail: string | null;
	controlMetadata: Record<string, string>;
}) {
	const existingCustomerId =
		organization.stripeCustomerId && resolveStripeAccount(organization.stripeConta) === salesAccount ? organization.stripeCustomerId : null;

	if (existingCustomerId) {
		// Atualização oportunista: garante que customers criados antes da convenção
		// ctrl_* também fiquem identificáveis pelo Control. Falha não bloqueia o checkout.
		try {
			await stripe.customers.update(existingCustomerId, { metadata: { organizationId: organization.id, ...controlMetadata } });
		} catch (error) {
			console.error("[WARN] [SUBSCRIPTION_CHECKOUT] Falha ao atualizar metadata do customer:", error);
		}
		return existingCustomerId;
	}

	if (!customerEmail) throw new createHttpError.BadRequest("Email é necessário para criar assinatura.");

	if (organization.stripeCustomerId) {
		console.log("[INFO] [SUBSCRIPTION_CHECKOUT] Customer de outra conta Stripe substituído:", {
			organizationId: organization.id,
			previousCustomerId: organization.stripeCustomerId,
			previousAccount: resolveStripeAccount(organization.stripeConta),
			salesAccount,
		});
	}

	const stripeCustomer = await stripe.customers.create({
		email: customerEmail,
		name: organization.nome,
		metadata: { organizationId: organization.id, ...controlMetadata },
	});
	console.log("[INFO] [SUBSCRIPTION_CHECKOUT] Stripe customer created:", stripeCustomer.id);

	// Conta e customer na mesma escrita: o par é o que diz onde o customer vive.
	await db.update(organizations).set({ stripeCustomerId: stripeCustomer.id, stripeConta: salesAccount }).where(eq(organizations.id, organization.id));

	return stripeCustomer.id;
}

async function retrieveCheckoutSessionSafely({ stripe, sessionId }: { stripe: Stripe; sessionId: string }) {
	try {
		return await stripe.checkout.sessions.retrieve(sessionId);
	} catch (error) {
		console.warn("[WARN] [SUBSCRIPTION_CHECKOUT] Falha ao ler a sessão anterior:", sessionId, error);
		return null;
	}
}

// Best-effort: uma sessão que não expira aqui (já paga no mesmo instante, erro da API) não bloqueia
// o checkout novo — o mesmo trade-off do reissueDealCheckout.
async function expireOpenCheckoutSessions({ stripe, customerId, organizationId }: { stripe: Stripe; customerId: string; organizationId: string }) {
	try {
		const openSessions = await stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 20 });
		for (const openSession of openSessions.data) {
			try {
				await stripe.checkout.sessions.expire(openSession.id);
				console.log("[INFO] [SUBSCRIPTION_CHECKOUT] Sessão aberta anterior expirada:", { organizationId, sessionId: openSession.id });
			} catch (error) {
				console.warn("[WARN] [SUBSCRIPTION_CHECKOUT] Falha ao expirar sessão aberta:", openSession.id, error);
			}
		}
	} catch (error) {
		console.warn("[WARN] [SUBSCRIPTION_CHECKOUT] Falha ao listar sessões abertas do customer:", customerId, error);
	}
}
