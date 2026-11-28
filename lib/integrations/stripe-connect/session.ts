import "server-only";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { canManageIntegrations, canViewIntegrations } from "@/lib/integrations/mask";
import createHttpError from "http-errors";

export async function requireStripeIntegrationSession(manage: boolean) {
	const session = await getCurrentSessionUncached();
	if (!session?.membership) throw new createHttpError.Unauthorized("Você não está autenticado.");
	const permissions = session.membership.permissoes;
	if (
		manage
			? !canManageIntegrations(permissions)
			: !canViewIntegrations(permissions) && !canManageIntegrations(permissions) && !permissions.vendas.criar && !permissions.vendas.visualizar
	)
		throw new createHttpError.Forbidden("Você não possui permissão para esta integração.");
	return session;
}
