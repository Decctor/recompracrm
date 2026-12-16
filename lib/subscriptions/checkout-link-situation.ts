// ============================================================================
// O que a página do link de assinatura mostra. Pura (testada por npm run test:subscriptions):
// a página e a rota que gera o checkout leem a mesma decisão, então nenhuma das duas
// oferece pagamento a quem já assina.
// ============================================================================

export type TSubscriptionCheckoutLinkSituation =
	/** Link cancelado pelo admin, ou de outra organização. */
	| "INDISPONIVEL"
	/** A cobrança é feita pela nossa equipe (boleto/PIX fora do Stripe). */
	| "COBRANCA_MANUAL"
	/** Assinatura ativa ou isenta: nada a pagar aqui. */
	| "ASSINATURA_ATIVA"
	/** Assinatura em atraso: o caminho é regularizar no portal, dentro do app, nunca um checkout novo. */
	| "PAGAMENTO_PENDENTE"
	/** Boleto/PIX da primeira cobrança emitido e ainda não compensado. */
	| "PAGAMENTO_EM_PROCESSAMENTO"
	| "EXPIRADO"
	| "ASSINAR";

export type TSubscriptionCheckoutLinkSituationInput = {
	link: { dataCancelamento: Date | string | null; dataExpiracao: Date | string | null };
	organization: {
		stripeSubscriptionStatus: string | null;
		assinaturaCobranca: string | null;
		assinaturaIsenta: boolean | null;
		assinaturaAcessoProvisorioFim: Date | string | null;
	};
	now?: Date;
};

const ACTIVE_STATUSES = new Set(["active", "trialing"]);
const PAST_DUE_STATUSES = new Set(["past_due", "unpaid"]);

/**
 * Ordem: link cancelado → estado da assinatura → validade do link → assinar. O estado da assinatura
 * vem antes da validade de propósito: quem já paga e abre um link vencido deve ler "sua assinatura
 * está ativa", não "link expirado".
 *
 * Não usa `resolveOrganizationSubscriptionAccess`: aquela decisão diz se a loja entra no app (o teste
 * entra), esta diz se cabe um checkout novo (o teste cabe). Cortesia e assinatura cancelada também
 * cabem: é a loja voltando a pagar.
 */
export function resolveSubscriptionCheckoutLinkSituation({
	link,
	organization,
	now = new Date(),
}: TSubscriptionCheckoutLinkSituationInput): TSubscriptionCheckoutLinkSituation {
	if (link.dataCancelamento) return "INDISPONIVEL";

	if (organization.assinaturaCobranca === "MANUAL") return "COBRANCA_MANUAL";
	if (organization.assinaturaIsenta) return "ASSINATURA_ATIVA";

	const status = organization.stripeSubscriptionStatus;
	if (status && ACTIVE_STATUSES.has(status)) return "ASSINATURA_ATIVA";
	if (status && PAST_DUE_STATUSES.has(status)) return "PAGAMENTO_PENDENTE";
	// A primeira cobrança por boleto deixa a assinatura `incomplete` até compensar; a janela
	// provisória é o sinal de que há um voucher em aberto. Outro checkout seria uma segunda assinatura.
	if (status === "incomplete" && isOnOrAfter(organization.assinaturaAcessoProvisorioFim, now)) return "PAGAMENTO_EM_PROCESSAMENTO";

	if (link.dataExpiracao && !isOnOrAfter(link.dataExpiracao, now)) return "EXPIRADO";

	return "ASSINAR";
}

function isOnOrAfter(date: Date | string | null, now: Date) {
	if (!date) return false;
	return new Date(date).getTime() >= now.getTime();
}
