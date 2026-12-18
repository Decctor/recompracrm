import type { TAuthUserSession } from "@/lib/authentication/types";
import { canViewCampaigns } from "@/lib/permissions/campaigns";
import { canViewCashback } from "@/lib/permissions/cashback";
import { canViewClients } from "@/lib/permissions/clients";
import { canViewCommunication } from "@/lib/permissions/communication";
import { resolveDiscountAuthority } from "@/lib/permissions/discounts";
import { canViewFinances } from "@/lib/permissions/finances";
import { canViewInventory } from "@/lib/permissions/inventory";
import { canViewProductions } from "@/lib/permissions/productions";
import { canViewProducts } from "@/lib/permissions/products";

export const dashboardCapabilities = {
	dashboard: "dashboard",
	sales: "sales",
	salesResults: "salesResults",
	newSale: "newSale",
	cashSessions: "cashSessions",
	orders: "orders",
	preparation: "preparation",
	approvals: "approvals",
	agentApprovals: "agentApprovals",
	serviceAccounts: "serviceAccounts",
	purchases: "purchases",
	production: "production",
	products: "products",
	inventory: "inventory",
	customers: "customers",
	portfolios: "portfolios",
	segments: "segments",
	campaigns: "campaigns",
	audiences: "audiences",
	cashback: "cashback",
	coupons: "coupons",
	finance: "finance",
	fiscal: "fiscal",
	goals: "goals",
	sellers: "sellers",
	partners: "partners",
	whatsapp: "whatsapp",
	whatsappChannel: "whatsappChannel",
	aiAgent: "aiAgent",
	pointOfInteraction: "pointOfInteraction",
	store: "store",
	paidMedia: "paidMedia",
	visualKits: "visualKits",
	integrations: "integrations",
	settings: "settings",
} as const;

export type TDashboardCapability = (typeof dashboardCapabilities)[keyof typeof dashboardCapabilities];

export type TCapabilityContext = {
	organization: NonNullable<TAuthUserSession["membership"]>["organizacao"];
	permissions: NonNullable<TAuthUserSession["membership"]>["permissoes"];
};

function canViewIntegrations(context: TCapabilityContext) {
	return (
		context.organization.configuracao.recursos.integracoes.acesso &&
		(context.permissions.integracoes?.visualizar ?? context.permissions.empresa.visualizar)
	);
}

export function canAccessDashboardCapability(capability: TDashboardCapability, context: TCapabilityContext): boolean {
	const { organization, permissions } = context;
	const erp = organization.configuracao.recursos.erp.acesso;

	switch (capability) {
		case "dashboard":
		case "pointOfInteraction":
			return true;
		// Comunicação visual: sem restrição de plano por enquanto; a permissão do membro é comunicacao.visualizar.
		case "visualKits":
			return canViewCommunication(permissions);
		case "customers":
		case "segments":
			return canViewClients(permissions);
		case "products":
			return canViewProducts(permissions);
		case "sales":
			return permissions.vendas.visualizar;
		// Resultados de vendas existem para qualquer organização com permissão de resultados; os blocos
		// operacionais (recebimentos, fiscal) são condicionais ao ERP dentro da página.
		case "salesResults":
			return permissions.resultados.visualizar;
		// Abrir o PDV é vender: as rotas de criação/confirmação exigem vendas.criar.
		case "newSale":
			return erp && permissions.vendas.criar;
		case "cashSessions":
			return permissions.vendas.visualizar && organization.configuracao.preferencias.sessoesVenda?.habilitado === true;
		case "orders":
		case "preparation":
			return erp && permissions.vendas.visualizar;
		case "approvals":
			return erp && resolveDiscountAuthority(permissions).aprovar;
		case "agentApprovals":
			return permissions.empresa.editar;
		case "serviceAccounts":
			// Operar contas é vender: abrir, lançar, receber e fechar exigem vendas.criar nas rotas de /api/tabs.
			return erp && permissions.vendas.criar && organization.configuracao.preferencias.contasAtendimento?.habilitado === true;
		case "purchases":
			return erp && permissions.compras.visualizar;
		case "production":
			return erp && canViewProductions(permissions);
		case "inventory":
			return erp && canViewInventory(permissions);
		case "portfolios":
			return organization.configuracao.preferencias.carteirasClientes?.habilitado === true;
		case "campaigns":
		case "audiences":
		case "coupons":
			return organization.configuracao.recursos.campanhas.acesso && canViewCampaigns(permissions);
		case "cashback":
			return organization.configuracao.recursos.programasCashback.acesso && canViewCashback(permissions);
		case "finance":
			return erp && canViewFinances(permissions);
		case "fiscal":
			return erp && permissions.fiscal.visualizar;
		case "goals":
			return permissions.resultados.visualizarMetas;
		case "sellers":
			return permissions.usuarios.visualizar;
		case "partners":
			return permissions.empresa.visualizar;
		case "whatsapp":
			return organization.configuracao.recursos.hubAtendimentos.acesso && permissions.atendimentos.visualizar;
		// O canal (conectar e cuidar dos números) é da empresa, não do Hub: toda loja conecta o WhatsApp
		// para campanhas, com ou sem atendimento. Mudar exige empresa.editar / integracoes.gerenciar,
		// checados nas rotas.
		case "whatsappChannel":
			return permissions.empresa.visualizar;
		// Agente de IA: recurso do plano (o mesmo que os webhooks checam antes de executar) e ver a
		// empresa, como o GET do agente. Editar exige empresa.editar, checado na página e no PUT.
		case "aiAgent":
			return organization.configuracao.recursos.iaAtendimento.acesso && permissions.empresa.visualizar;
		case "store":
			return erp;
		case "paidMedia":
		case "integrations":
			return canViewIntegrations(context);
		case "settings":
			return permissions.empresa.visualizar;
	}
}

export function resolveDashboardCapabilities(context: TCapabilityContext): ReadonlySet<TDashboardCapability> {
	return new Set(
		(Object.values(dashboardCapabilities) as TDashboardCapability[]).filter((capability) => canAccessDashboardCapability(capability, context)),
	);
}
