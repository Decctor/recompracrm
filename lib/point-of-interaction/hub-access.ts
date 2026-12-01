import { canAccessDashboardCapability, type TCapabilityContext } from "@/lib/access/capabilities";
import { canViewCashback } from "@/lib/permissions/cashback";
import { canLookupClients, canRegisterClients } from "@/lib/permissions/clients";

/**
 * Quem vê cada bloco do hub do ponto de interação. A página e as rotas leem daqui, para que um
 * bloco que não aparece também não seja calculado. Cada atalho de "Configurar" segue a capacidade do
 * módulo dono — a mesma da sidebar —, e editar operador segue a regra de `PUT /api/sellers`.
 */
export type TPoiHubAccess = {
	consultarClientes: boolean;
	cadastrarClientes: boolean;
	historico: boolean;
	cashback: boolean;
	cupons: boolean;
	vendedores: boolean;
	editarVendedores: boolean;
	regrasPonto: boolean;
};

export function resolvePoiHubAccess(context: TCapabilityContext): TPoiHubAccess {
	const { permissions } = context;
	return {
		consultarClientes: canLookupClients(permissions),
		cadastrarClientes: canRegisterClients(permissions),
		// Quem vê vendas ou o programa de cashback vê o que passou pelo balcão.
		historico: permissions.vendas.visualizar || canViewCashback(permissions),
		cashback: canAccessDashboardCapability("cashback", context),
		cupons: canAccessDashboardCapability("coupons", context),
		vendedores: canAccessDashboardCapability("sellers", context),
		editarVendedores: permissions.usuarios.editar,
		// As regras do ponto moram nas configurações da empresa.
		regrasPonto: permissions.empresa.editar,
	};
}
