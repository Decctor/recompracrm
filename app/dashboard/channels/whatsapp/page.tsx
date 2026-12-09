import { canAccessDashboardCapability } from "@/lib/access/capabilities";
import { requireDashboardCapability } from "@/lib/access/guards";
import { redirect } from "next/navigation";
import WhatsappPage from "./whatsapp-page";

export default async function WhatsappChannel() {
	const { sessionUser, unauthorized } = await requireDashboardCapability("whatsappChannel");
	if (unauthorized) return unauthorized;
	if (!sessionUser) redirect("/auth/signin");
	if (!sessionUser.membership) redirect("/onboarding");

	const { membership } = sessionUser;
	const recursos = membership.organizacao.configuracao.recursos;
	return (
		<WhatsappPage
			permissions={{
				canEdit: membership.permissoes.empresa.editar,
				canManage: !!membership.permissoes.integracoes?.gerenciar,
				hasHub: recursos.hubAtendimentos.acesso,
				hasAiAgent: recursos.iaAtendimento.acesso,
				canViewConversations: canAccessDashboardCapability("whatsapp", { organization: membership.organizacao, permissions: membership.permissoes }),
			}}
			storeName={membership.organizacao.nome}
			userFirstName={sessionUser.user.nome?.split(" ")[0] || "você"}
		/>
	);
}
