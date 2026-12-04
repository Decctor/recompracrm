import { requireDashboardCapability } from "@/lib/access/guards";
import { canAccessDashboardCapability } from "@/lib/access/capabilities";
import { redirect } from "next/navigation";
import AiAgentPage from "./ai-agent-page";

export default async function AiAgent() {
	const { sessionUser, unauthorized } = await requireDashboardCapability("aiAgent");
	if (unauthorized) return unauthorized;
	if (!sessionUser) redirect("/auth/signin");
	if (!sessionUser.membership) redirect("/onboarding");

	const { membership } = sessionUser;
	return (
		<AiAgentPage
			canEdit={membership.permissoes.empresa.editar}
			isPlatformAdmin={sessionUser.user.admin}
			// Os resultados vêm das estatísticas de atendimento, que pedem o hub e `atendimentos.visualizar`.
			canViewResults={canAccessDashboardCapability("whatsapp", { organization: membership.organizacao, permissions: membership.permissoes })}
		/>
	);
}
