import "server-only";
import createHttpError from "http-errors";

/**
 * Release gate for remote charges (Pagar.me links, shop online checkout, Bradesco boleto) while
 * provider homologation is pending. Off by default: without the env var no organization can connect
 * Pagar.me or Bradesco, generate a charge, or turn on online checkout, and the screens hide the
 * features. Charges that already exist keep being synchronized by the cron either way.
 *
 * PAYMENT_CHARGES_ORGANIZATIONS: empty/absent = nobody; comma-separated organization ids = only
 * those (homologation); "*" = everyone (release). Remove this gate once released for all.
 */
export function isPaymentChargesEnabled(organizationId: string) {
	const raw = process.env.PAYMENT_CHARGES_ORGANIZATIONS?.trim();
	if (!raw) return false;
	if (raw === "*") return true;
	return raw
		.split(",")
		.map((item) => item.trim())
		.includes(organizationId);
}

export function assertPaymentChargesEnabled(organizationId: string) {
	if (!isPaymentChargesEnabled(organizationId)) throw new createHttpError.Forbidden("Cobranças online ainda não estão disponíveis para esta empresa.");
}
