import ErrorComponent from "@/components/Layouts/ErrorComponent";
import { getCurrentSession } from "@/lib/authentication/session";
import { appRoutes } from "@/lib/navigation/routes";
import { canEditFinances } from "@/lib/permissions/finances";
import { resolveGoalPermissions } from "@/lib/permissions/goals";
import { redirect } from "next/navigation";
import CompetitionByIdPage from "./competition-by-id-page";

/** Página da competição. É do gestor: o vendedor vê o próprio placar na página de competições. */
export default async function CompetitionPage({ params }: { params: Promise<{ competitionId: string }> }) {
	const { competitionId } = await params;
	if (!competitionId) return <ErrorComponent msg="ID inválido" />;
	const sessionUser = await getCurrentSession();
	if (!sessionUser) redirect("/auth/signin");
	const membership = sessionUser.membership;
	if (!membership) redirect("/onboarding");
	const goalPermissions = resolveGoalPermissions(membership.permissoes);
	if (!goalPermissions.visualizar) redirect(appRoutes.management.competitions());

	return (
		<CompetitionByIdPage
			competitionId={competitionId}
			goalPermissions={goalPermissions}
			organizationHasErp={membership.organizacao.configuracao.recursos.erp.acesso}
			canEditFinances={canEditFinances(membership.permissoes)}
		/>
	);
}
