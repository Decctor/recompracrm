import { getCurrentSession } from "@/lib/authentication/session";
import { appRoutes } from "@/lib/navigation/routes";
import { resolveGoalPermissions } from "@/lib/permissions/goals";
import { redirect } from "next/navigation";
import { CompetitionBuilder } from "../_module/builder/competition-builder";

/** Construtor de competição. Sem permissão de criar não há o que construir: a API recusaria o salvamento. */
export default async function NewCompetitionPage() {
	const sessionUser = await getCurrentSession();
	if (!sessionUser) redirect("/auth/signin");
	const membership = sessionUser.membership;
	if (!membership) redirect("/onboarding");
	if (!resolveGoalPermissions(membership.permissoes).criar) redirect(appRoutes.management.competitions());

	return <CompetitionBuilder organizationHasErp={membership.organizacao.configuracao.recursos.erp.acesso} organizationName={membership.organizacao.nome} />;
}
