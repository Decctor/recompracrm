import type { TSubscriptionAccess } from "@/config";
import type { TSubscriptionBillingModeEnum } from "@/schemas/enums";

export type TSubscriptionAccessTone = "success" | "info" | "warn" | "fail";

/**
 * Rótulo da situação de acesso para o admin (lista de organizações e modal de acesso e cobrança).
 * Sai da mesma decisão que a sessão usa, então mostra isenção, cortesia e cobrança manual, que o
 * status do Stripe sozinho não mostra.
 */
export function describeSubscriptionAccess({
	motivo,
	diasRestantes,
	assinaturaCobranca,
	stripeSubscriptionStatus,
}: {
	motivo: TSubscriptionAccess["reason"];
	diasRestantes: number | null;
	assinaturaCobranca: TSubscriptionBillingModeEnum;
	stripeSubscriptionStatus: string | null;
}): { label: string; tone: TSubscriptionAccessTone } {
	const days = diasRestantes ?? 0;
	const remaining = `${days}D RESTANTE${days !== 1 ? "S" : ""}`;
	switch (motivo) {
		case "ISENTO":
			return { label: "ISENTA", tone: "success" };
		case "PAGO":
			return { label: assinaturaCobranca === "MANUAL" ? "PAGANDO (MANUAL)" : "ASSINATURA ATIVA", tone: "success" };
		case "CORTESIA":
			return { label: `CORTESIA (${remaining})`, tone: "info" };
		case "PROVISORIO":
			return { label: "CONFIRMANDO PAGAMENTO", tone: "warn" };
		case "GRACE_PAST_DUE":
			return { label: `PAGAMENTO PENDENTE (${remaining})`, tone: "warn" };
		case "GRACE_COBRANCA_MANUAL":
			return { label: `BOLETO EM ATRASO (${remaining})`, tone: "warn" };
		case "TRIAL":
			return { label: `TRIAL ATIVO (${remaining})`, tone: "info" };
		case "TRIAL_GRACE":
			return { label: `TRIAL ENCERRADO, CARÊNCIA (${remaining})`, tone: "warn" };
		case "BLOQUEADO":
			if (assinaturaCobranca === "MANUAL") return { label: "BLOQUEADA (SEM PAGAMENTO)", tone: "fail" };
			if (stripeSubscriptionStatus === "canceled" || stripeSubscriptionStatus === "incomplete_expired")
				return { label: "BLOQUEADA (CANCELADA)", tone: "fail" };
			if (stripeSubscriptionStatus) return { label: "BLOQUEADA (PAGAMENTO PENDENTE)", tone: "fail" };
			return { label: "BLOQUEADA (SEM ASSINATURA)", tone: "fail" };
	}
}

export const SUBSCRIPTION_ACCESS_TONE_CLASSES: Record<TSubscriptionAccessTone, string> = {
	success: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
	info: "bg-blue-500/15 text-blue-600 dark:text-blue-400",
	warn: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
	fail: "bg-red-500/15 text-red-600 dark:text-red-400",
};
