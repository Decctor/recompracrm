import { SUBSCRIPTION_ACCESS_ORGANIZATION_COLUMNS, resolveOrganizationSubscriptionAccess } from "@/config";
import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { getSubscriptionActivationContext } from "@/lib/onboarding/activation-status";
import { resolveBuiltSummary, resolveTrialNarrative, type TBuiltSummaryItem, type TTrialNarrative } from "@/lib/subscriptions/activation-narrative";
import { db } from "@/services/drizzle";
import dayjs from "dayjs";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";

type TSubscriptionStatusMode = "success" | "warn" | "fail";

/**
 * O que a superfície de assinatura deve oferecer como ação principal. `ATUALIZAR_PAGAMENTO`
 * só aparece quando existe uma cobrança em aberto que o portal do Stripe resolve — quem teve
 * o cartão recusado não precisa escolher plano de novo, precisa trocar o meio de pagamento.
 * Criar um segundo checkout nesse estado gera assinatura duplicada no Stripe.
 * `FALAR_COM_SUPORTE` é a de quem é cobrado pela nossa equipe (cobrança manual) ou isento: o
 * checkout é recusado para eles, e o caminho é falar com a gente.
 */
export type TSubscriptionStatusAction = "ASSINAR" | "ATUALIZAR_PAGAMENTO" | "FALAR_COM_SUPORTE";

type TSubscriptionStatusData = {
	ativa: boolean;
	status: string;
	modo: TSubscriptionStatusMode;
	mensagem: string;
	acao: TSubscriptionStatusAction;
	/** Antes da ativação, o selo leva ao próximo passo da loja em vez de abrir os planos. */
	proximoPasso: TTrialNarrative["proximoPasso"];
	/** O que a loja já construiu, com números exatos; vazio fora do fim do teste e do bloqueio. */
	construido: TBuiltSummaryItem[];
};

async function getSubscriptionStatus(): Promise<{ data: TSubscriptionStatusData; message: string }> {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Não autenticado.");
	if (!session.membership) throw new createHttpError.BadRequest("Nenhuma organização associada.");

	const orgId = session.membership.organizacao.id;
	const org = await db.query.organizations.findFirst({
		where: (fields, { eq }) => eq(fields.id, orgId),
		// Only what the access decision and the action read — the full row carries the POI QR code
		// data URLs and the configuration jsonb, and this endpoint runs on most page loads.
		columns: { ...SUBSCRIPTION_ACCESS_ORGANIZATION_COLUMNS, stripeCustomerId: true },
	});

	if (!org) throw new createHttpError.NotFound("Organização não encontrada.");

	// Decisão de acesso centralizada (mesma função usada em assinaturaAtiva da sessão) — aqui só
	// traduzimos o resultado em status/mensagem para o banner e o paywall.
	const access = resolveOrganizationSubscriptionAccess(org);
	console.log("[INFO] [SUBSCRIPTION_STATUS]", {
		orgId,
		billingMode: org.assinaturaCobranca,
		stripeStatus: org.stripeSubscriptionStatus,
		reason: access.reason,
		mode: access.mode,
		daysRemaining: access.daysRemaining,
	});

	// Cobrança manual: o checkout é recusado (boleto e cartão ao mesmo tempo) e o portal do Stripe
	// não tem o que mostrar — toda ação leva à nossa equipe.
	const manualBilling = org.assinaturaCobranca === "MANUAL";
	const acaoPadrao: TSubscriptionStatusAction = manualBilling ? "FALAR_COM_SUPORTE" : "ASSINAR";
	// O portal do Stripe exige um customer — sem ele a rota `billing-portal` responde 400, então
	// o fallback é sempre o checkout.
	const canUseBillingPortal = !!org.stripeCustomerId;
	const acaoDeCobrancaPendente: TSubscriptionStatusAction = canUseBillingPortal ? "ATUALIZAR_PAGAMENTO" : "ASSINAR";
	const formatDate = (date: Date | null) => (date ? dayjs(date).format("DD/MM/YYYY") : null);

	const respond = (
		data: Omit<TSubscriptionStatusData, "proximoPasso" | "construido"> & Partial<Pick<TSubscriptionStatusData, "proximoPasso" | "construido">>,
	) => ({
		data: { proximoPasso: null, construido: [], ...data },
		message: "Status da assinatura obtido com sucesso.",
	});

	// Perto do fim do teste, na carência e no bloqueio depois do teste, o texto depende da ativação
	// (lib/subscriptions/activation-narrative.ts). É a única parte cara do endpoint, por isso só roda
	// nesses estados, e uma falha nela nunca derruba o selo nem o paywall: cai no texto de sempre.
	const trialNarrativeNeeded = (access.reason === "TRIAL" && access.mode !== "success") || access.reason === "TRIAL_GRACE";
	const trialExpired = access.reason === "BLOQUEADO" && !!org.periodoTesteInicio && !!org.periodoTesteFim && !org.stripeSubscriptionStatus;
	let narrative: TTrialNarrative | null = null;
	let construido: TBuiltSummaryItem[] = [];
	if ((trialNarrativeNeeded || trialExpired) && org.periodoTesteFim) {
		try {
			const context = await getSubscriptionActivationContext({ executor: db, organizationId: orgId });
			if (trialNarrativeNeeded && (access.reason === "TRIAL" || access.reason === "TRIAL_GRACE")) {
				narrative = resolveTrialNarrative({
					reason: access.reason,
					daysRemaining: access.daysRemaining ?? 0,
					trialEnd: org.periodoTesteFim,
					activation: context.activation,
				});
			}
			if (access.reason === "TRIAL_GRACE" || trialExpired)
				construido = resolveBuiltSummary({ segmento: context.activation.segmento, counts: context.counts });
		} catch (error) {
			console.error("[WARN] [SUBSCRIPTION_STATUS] Falha ao calcular a ativação:", error);
		}
	}
	const plural = (days: number) => (days !== 1 ? "s" : "");

	if (access.reason === "ISENTO") {
		return respond({
			ativa: true,
			status: "Acesso liberado",
			modo: "success",
			mensagem: "O acesso da sua organização foi liberado pela equipe RecompraCRM.",
			acao: "FALAR_COM_SUPORTE",
		});
	}

	if (access.reason === "PAGO") {
		const paidUntil = manualBilling ? formatDate(org.assinaturaManualPagoFim) : null;
		return respond({
			ativa: true,
			status: "Assinatura ativa",
			modo: "success",
			mensagem: manualBilling
				? `Sua assinatura é cobrada diretamente pela equipe RecompraCRM.${paidUntil ? ` Pagamento confirmado até ${paidUntil}.` : ""}`
				: "Sua assinatura está ativa.",
			acao: acaoPadrao,
		});
	}

	if (access.reason === "CORTESIA") {
		const until = formatDate(org.assinaturaCortesiaFim);
		return respond({
			ativa: true,
			status: "Acesso cortesia",
			modo: access.mode,
			mensagem: manualBilling
				? `Sua organização tem acesso cortesia${until ? ` até ${until}` : ""}. Fale com a gente para combinar a continuidade.`
				: `Sua organização tem acesso cortesia${until ? ` até ${until}` : ""}. Contrate um plano para continuar depois dessa data.`,
			acao: acaoPadrao,
		});
	}

	if (access.reason === "GRACE_COBRANCA_MANUAL") {
		const daysRemaining = access.daysRemaining ?? 0;
		return respond({
			ativa: true,
			status: "Pagamento pendente",
			modo: "warn",
			mensagem: `Não identificamos o pagamento da sua mensalidade. O acesso será suspenso em ${daysRemaining} dia${plural(daysRemaining)}. Se você já pagou, envie o comprovante para a gente.`,
			acao: "FALAR_COM_SUPORTE",
		});
	}

	if (access.reason === "PROVISORIO") {
		// Boleto emitido ou PIX aguardando confirmação — acesso otimista com data-limite local.
		const limitDate = org.assinaturaAcessoProvisorioFim ? dayjs(org.assinaturaAcessoProvisorioFim).format("DD/MM/YYYY") : null;
		return respond({
			ativa: true,
			status: "Confirmando pagamento",
			modo: "warn",
			mensagem: limitDate
				? `Aguardando a confirmação do seu pagamento. Se você pagou por boleto, a compensação pode levar até 2 dias úteis. Seu acesso está garantido até ${limitDate}.`
				: "Aguardando a confirmação do seu pagamento. Isso pode levar alguns minutos.",
			acao: acaoDeCobrancaPendente,
		});
	}

	if (access.reason === "GRACE_PAST_DUE") {
		const daysRemaining = access.daysRemaining ?? 0;
		return respond({
			ativa: true,
			status: "Pagamento pendente",
			modo: "warn",
			mensagem: `Pagamento pendente. O acesso será suspenso em ${daysRemaining} dia${plural(daysRemaining)} — regularize sua assinatura.`,
			acao: acaoDeCobrancaPendente,
		});
	}

	if (access.reason === "TRIAL") {
		const daysRemaining = access.daysRemaining ?? 0;
		if (access.mode === "success") {
			return respond({
				ativa: true,
				status: "Período de teste ativo",
				modo: "success",
				mensagem: `Período de teste ativo. Restam ${daysRemaining} dias.`,
				acao: acaoPadrao,
			});
		}
		return respond({
			ativa: true,
			status: narrative?.status ?? `Período de teste encerra em ${daysRemaining} dia${plural(daysRemaining)}`,
			modo: "warn",
			mensagem:
				narrative?.mensagem ?? `Seu período de teste encerra em ${daysRemaining} dia${plural(daysRemaining)}. Adquira um plano para não perder o acesso.`,
			acao: acaoPadrao,
			proximoPasso: narrative?.proximoPasso ?? null,
		});
	}

	if (access.reason === "TRIAL_GRACE") {
		const daysRemaining = access.daysRemaining ?? 0;
		return respond({
			ativa: true,
			status: narrative?.status ?? "Teste encerrado",
			modo: "warn",
			mensagem:
				narrative?.mensagem ?? `Seu período de teste encerrou. Regularize em até ${daysRemaining} dia${plural(daysRemaining)} para manter o acesso.`,
			acao: acaoPadrao,
			proximoPasso: narrative?.proximoPasso ?? null,
			construido,
		});
	}

	// BLOQUEADO — a mensagem varia com o motivo do bloqueio.
	// Na cobrança manual o status do Stripe não é lido (pode ser de uma assinatura antiga).
	if (manualBilling && org.assinaturaManualPagoFim) {
		return respond({
			ativa: false,
			status: "Acesso suspenso",
			modo: "fail",
			mensagem: "Não identificamos o pagamento da sua mensalidade. Fale com a gente para regularizar. Se você já pagou, envie o comprovante.",
			acao: "FALAR_COM_SUPORTE",
		});
	}

	if (!manualBilling && org.stripeSubscriptionStatus === "past_due") {
		return respond({
			ativa: false,
			status: "Acesso suspenso",
			modo: "fail",
			mensagem: "Pagamento pendente há mais de 15 dias. Acesso suspenso — regularize sua assinatura.",
			acao: acaoDeCobrancaPendente,
		});
	}

	if (
		!manualBilling &&
		(org.stripeSubscriptionStatus === "incomplete" ||
			org.stripeSubscriptionStatus === "incomplete_expired" ||
			org.stripeSubscriptionStatus === "unpaid")
	) {
		// `incomplete_expired` é terminal: a fatura inicial morreu e o portal não tem o que abrir,
		// então esse caso volta para o checkout mesmo tendo customer no Stripe.
		const expirou = org.stripeSubscriptionStatus === "incomplete_expired";
		return respond({
			ativa: false,
			status: "Pagamento não confirmado",
			modo: "fail",
			mensagem: "Não conseguimos confirmar o pagamento da sua assinatura. Regularize para continuar utilizando a plataforma.",
			acao: expirou ? "ASSINAR" : acaoDeCobrancaPendente,
		});
	}

	if (!manualBilling && org.stripeSubscriptionStatus === "canceled") {
		return respond({
			ativa: false,
			status: "Assinatura cancelada",
			modo: "fail",
			mensagem: "Sua assinatura foi cancelada. Adquira um plano para continuar utilizando a plataforma.",
			acao: "ASSINAR",
		});
	}

	if (org.periodoTesteInicio && org.periodoTesteFim) {
		return respond({
			ativa: false,
			status: "Acesso suspenso",
			modo: "fail",
			mensagem: manualBilling
				? "Seu período de teste e o prazo de regularização expiraram. Fale com a gente para continuar."
				: "Seu período de teste e o prazo de regularização expiraram. Adquira um plano para continuar.",
			acao: acaoPadrao,
			construido,
		});
	}

	return respond({
		ativa: false,
		status: "Sem assinatura",
		modo: "fail",
		mensagem: manualBilling
			? "Nenhum pagamento registrado para a sua organização. Fale com a gente para regularizar."
			: "Nenhuma assinatura encontrada. Adquira um plano para utilizar a plataforma.",
		acao: acaoPadrao,
	});
}

export type TGetSubscriptionStatusOutput = Awaited<ReturnType<typeof getSubscriptionStatus>>;

async function getSubscriptionStatusRoute(_request: NextRequest) {
	const result = await getSubscriptionStatus();
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getSubscriptionStatusRoute });
