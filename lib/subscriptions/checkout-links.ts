import { AppSubscriptionPlans, SUBSCRIPTION_ADDONS } from "@/config";
import { getAppBaseUrl } from "@/lib/organizations/poi-qr-codes";
import { SUBSCRIPTION_CHECKOUT_ORGANIZATION_COLUMNS, createOrganizationSubscriptionCheckout } from "@/lib/subscriptions/checkout";
import { resolveSubscriptionCheckoutLinkSituation } from "@/lib/subscriptions/checkout-link-situation";
import { buildSubscriptionLineItems, getSubscriptionCycleTotal, normalizeSubscriptionAddons } from "@/lib/subscriptions/entitlements";
import { generatePublicToken, hashPublicToken } from "@/lib/tabs";
import type { TSubscriptionAddonEnum, TSubscriptionBasePlanEnum, TSubscriptionCycleEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import { subscriptionCheckoutLinks } from "@/services/drizzle/schema";
import { and, eq, isNull } from "drizzle-orm";
import createHttpError from "http-errors";

// ============================================================================
// Link de assinatura: a URL nossa, persistente, que a equipe manda para a loja no lugar do link do
// Stripe (que expira). A página (/assinar/[token]) mostra o plano e decide pelo estado da assinatura
// (checkout-link-situation.ts); o checkout só é criado no clique, nunca ao abrir a página — o
// WhatsApp abre o link para montar a prévia. Um link vivo por organização.
// ============================================================================

export type TSubscriptionCheckoutLinkSelection = {
	planoBase: TSubscriptionBasePlanEnum;
	ciclo: TSubscriptionCycleEnum;
	adicionais: TSubscriptionAddonEnum[];
};

/** Colunas da organização que a página e o checkout do link leem. */
export const SUBSCRIPTION_CHECKOUT_LINK_ORGANIZATION_COLUMNS = {
	...SUBSCRIPTION_CHECKOUT_ORGANIZATION_COLUMNS,
	logoUrl: true,
	autorId: true,
	dealId: true,
	assinaturaIsenta: true,
	assinaturaAcessoProvisorioFim: true,
} as const;

export function buildSubscriptionCheckoutLinkUrl(token: string) {
	return `${getAppBaseUrl()}/assinar/${token}`;
}

/** Plano, adicionais e valor por ciclo, como a página e o admin mostram. O valor vem do config na hora. */
export function describeSubscriptionCheckoutLinkSelection({ planoBase, ciclo, adicionais }: TSubscriptionCheckoutLinkSelection) {
	const addons = normalizeSubscriptionAddons(adicionais);
	const pricingKey = ciclo === "ANUAL" ? "yearly" : "monthly";
	return {
		plano: { chave: planoBase, nome: AppSubscriptionPlans[planoBase].name, descricao: AppSubscriptionPlans[planoBase].description },
		adicionais: addons.map((addon) => ({
			chave: addon,
			nome: SUBSCRIPTION_ADDONS[addon].name,
			valor: SUBSCRIPTION_ADDONS[addon].pricing[pricingKey]?.price ?? null,
		})),
		ciclo,
		valorPlano: AppSubscriptionPlans[planoBase].pricing[pricingKey].price,
		valorTotal: getSubscriptionCycleTotal({ basePlan: planoBase, addons, cycle: ciclo }),
		recursos: AppSubscriptionPlans[planoBase].pricingTableFeatures.filter((feature) => feature.checked).map((feature) => feature.label),
	};
}

export async function findActiveSubscriptionCheckoutLink({ organizationId }: { organizationId: string }) {
	return await db.query.subscriptionCheckoutLinks.findFirst({
		where: (fields, { and, eq, isNull }) => and(eq(fields.organizacaoId, organizationId), isNull(fields.dataCancelamento)),
		with: { autor: { columns: { id: true, nome: true } } },
	});
}

/** O link vivo da organização, no formato que o admin mostra. */
export async function getActiveSubscriptionCheckoutLinkSummary({ organizationId }: { organizationId: string }) {
	const link = await findActiveSubscriptionCheckoutLink({ organizationId });
	if (!link) return null;
	return {
		id: link.id,
		url: buildSubscriptionCheckoutLinkUrl(link.tokenPublico),
		planoBase: link.planoBase,
		ciclo: link.ciclo,
		adicionais: link.adicionais,
		valorTotal: describeSubscriptionCheckoutLinkSelection(link).valorTotal,
		dataExpiracao: link.dataExpiracao,
		dataUltimoCheckout: link.dataUltimoCheckout,
		dataInsercao: link.dataInsercao,
		autor: link.autor ?? null,
	};
}

/**
 * Emite o link da organização. Emitir de novo cancela o anterior — o link que a loja já recebeu deixa
 * de funcionar —, então o admin copia o link vivo em vez de reemitir só para ter a URL.
 */
export async function issueSubscriptionCheckoutLink({
	organizationId,
	selection,
	dataExpiracao,
	userId,
}: {
	organizationId: string;
	selection: TSubscriptionCheckoutLinkSelection;
	dataExpiracao: Date | null;
	userId: string;
}) {
	const organization = await db.query.organizations.findFirst({
		where: (fields, { eq }) => eq(fields.id, organizationId),
		columns: { id: true, dealId: true, assinaturaCobranca: true },
	});
	if (!organization) throw new createHttpError.NotFound("Organização não encontrada.");
	// A org de um deal é cobrada pela assinatura do deal; um checkout próprio criaria uma segunda cobrança.
	if (organization.dealId) throw new createHttpError.BadRequest("Esta organização pertence a um deal: a cobrança é a do deal.");
	if (organization.assinaturaCobranca === "MANUAL") {
		throw new createHttpError.BadRequest("A organização está em cobrança manual. Volte a cobrança para o Stripe antes de emitir o link.");
	}

	const adicionais = normalizeSubscriptionAddons(selection.adicionais);
	// Recusa na emissão o que o checkout recusaria no clique (consultoria no anual, price faltando):
	// o erro aparece para quem pode corrigir, não para a loja.
	const lineItems = buildSubscriptionLineItems({ basePlan: selection.planoBase, cycle: selection.ciclo, addons: adicionais });
	if (!lineItems.ok) {
		if (lineItems.reason === "ADDON_UNAVAILABLE_IN_CYCLE")
			throw new createHttpError.BadRequest("Este adicional está disponível apenas no ciclo mensal.");
		throw new createHttpError.InternalServerError("Price do Stripe não configurado para esta seleção neste ambiente.");
	}

	const token = generatePublicToken();
	const link = await db.transaction(async (trx) => {
		await trx
			.update(subscriptionCheckoutLinks)
			.set({ dataCancelamento: new Date() })
			.where(and(eq(subscriptionCheckoutLinks.organizacaoId, organizationId), isNull(subscriptionCheckoutLinks.dataCancelamento)));
		const [inserted] = await trx
			.insert(subscriptionCheckoutLinks)
			.values({
				organizacaoId: organizationId,
				tokenPublico: token,
				tokenPublicoHash: hashPublicToken(token),
				planoBase: selection.planoBase,
				ciclo: selection.ciclo,
				adicionais,
				dataExpiracao,
				autorId: userId,
			})
			.returning();
		if (!inserted) throw new createHttpError.InternalServerError("Erro ao emitir o link de assinatura.");
		return inserted;
	});

	return { link, url: buildSubscriptionCheckoutLinkUrl(token) };
}

export async function cancelSubscriptionCheckoutLink({ organizationId }: { organizationId: string }) {
	const [cancelled] = await db
		.update(subscriptionCheckoutLinks)
		.set({ dataCancelamento: new Date() })
		.where(and(eq(subscriptionCheckoutLinks.organizacaoId, organizationId), isNull(subscriptionCheckoutLinks.dataCancelamento)))
		.returning({ id: subscriptionCheckoutLinks.id });
	if (!cancelled) throw new createHttpError.NotFound("A organização não tem link de assinatura ativo.");
	return cancelled.id;
}

/** Link e organização pelo token bruto (busca pelo hash). Links cancelados também voltam: a página diz que estão indisponíveis. */
export async function resolveSubscriptionCheckoutLinkByToken({ token }: { token: string }) {
	const link = await db.query.subscriptionCheckoutLinks.findFirst({
		where: (fields, { eq }) => eq(fields.tokenPublicoHash, hashPublicToken(token)),
	});
	if (!link) return null;

	const organization = await db.query.organizations.findFirst({
		where: (fields, { eq }) => eq(fields.id, link.organizacaoId),
		columns: SUBSCRIPTION_CHECKOUT_LINK_ORGANIZATION_COLUMNS,
	});
	if (!organization) return null;

	return { link, organization, situacao: resolveSubscriptionCheckoutLinkSituation({ link, organization }) };
}

/**
 * O clique em "ir para o pagamento": confere de novo a situação (a página pode estar aberta desde
 * antes do pagamento) e devolve a sessão aberta do link ou uma nova.
 */
export async function openSubscriptionCheckoutLink({ token }: { token: string }) {
	const resolved = await resolveSubscriptionCheckoutLinkByToken({ token });
	if (!resolved) throw new createHttpError.NotFound("Link inválido ou não está mais disponível.");
	const { link, organization, situacao } = resolved;

	if (situacao !== "ASSINAR") throw new createHttpError.BadRequest(SITUATION_REFUSAL_MESSAGES[situacao]);
	if (organization.dealId) throw new createHttpError.BadRequest(SITUATION_REFUSAL_MESSAGES.INDISPONIVEL);

	// Sem e-mail na organização, o customer novo leva o e-mail de quem a criou.
	const fallbackEmail = organization.email ? null : await findOrganizationAuthorEmail(organization.autorId);

	const baseUrl = getAppBaseUrl();
	const checkout = await createOrganizationSubscriptionCheckout({
		organization,
		selection: { basePlan: link.planoBase, cycle: link.ciclo, addons: normalizeSubscriptionAddons(link.adicionais) },
		buyer: { email: fallbackEmail, phone: null },
		successUrl: `${baseUrl}/assinar/${token}?checkout=sucesso`,
		cancelUrl: `${baseUrl}/assinar/${token}`,
		reusableSession: { id: link.stripeCheckoutSessionId, account: link.stripeConta },
	});

	if (!checkout.reused) {
		await db
			.update(subscriptionCheckoutLinks)
			.set({ stripeConta: checkout.stripeConta, stripeCheckoutSessionId: checkout.checkoutSessionId, dataUltimoCheckout: new Date() })
			.where(eq(subscriptionCheckoutLinks.id, link.id));
	}

	return { checkoutUrl: checkout.checkoutUrl };
}

const SITUATION_REFUSAL_MESSAGES: Record<Exclude<ReturnType<typeof resolveSubscriptionCheckoutLinkSituation>, "ASSINAR">, string> = {
	INDISPONIVEL: "Este link não está mais disponível. Fale com a equipe RecompraCRM.",
	EXPIRADO: "Este link expirou. Fale com a equipe RecompraCRM para receber um novo.",
	COBRANCA_MANUAL: "A assinatura desta loja é cobrada diretamente pela equipe RecompraCRM.",
	ASSINATURA_ATIVA: "A assinatura desta loja já está ativa.",
	PAGAMENTO_PENDENTE: "A assinatura desta loja tem um pagamento pendente. Regularize pelo app, no botão do plano na barra lateral.",
	PAGAMENTO_EM_PROCESSAMENTO: "O pagamento da assinatura desta loja já foi emitido e está aguardando compensação.",
};

async function findOrganizationAuthorEmail(autorId: string | null) {
	if (!autorId) return null;
	const author = await db.query.users.findFirst({ where: (fields, { eq }) => eq(fields.id, autorId), columns: { email: true } });
	return author?.email ?? null;
}
