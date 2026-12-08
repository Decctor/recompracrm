import UnauthorizedPage from "@/components/Utils/UnauthorizedPage";
import { getCurrentSession } from "@/lib/authentication/session";
import { canEditFinances } from "@/lib/permissions/finances";
import { resolveGoalPermissions } from "@/lib/permissions/goals";
import { redirect } from "next/navigation";
import CompetitionsPage from "./competitions-page";

/**
 * Competições de vendedores. Quem tem permissão de metas gerencia; um membro vinculado a um
 * vendedor, sem essa permissão, vê o próprio placar (com o anonimato da competição).
 */
export default async function Competitions() {
	const sessionUser = await getCurrentSession();
	if (!sessionUser) redirect("/auth/signin");
	const membership = sessionUser.membership;
	if (!membership) redirect("/onboarding");
	const goalPermissions = resolveGoalPermissions(membership.permissoes);
	if (!goalPermissions.visualizar && !membership.usuarioVendedorId) {
		return <UnauthorizedPage message="Oops, aparentemente você não possui permissão para visualizar competições." />;
	}
	return (
		<CompetitionsPage
			goalPermissions={goalPermissions}
			isSellerView={!goalPermissions.visualizar}
			organizationHasErp={membership.organizacao.configuracao.recursos.erp.acesso}
			canEditFinances={canEditFinances(membership.permissoes)}
		/>
	);
}
