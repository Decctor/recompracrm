import { resolveInventoryPermissions } from "@/lib/permissions/inventory";
import UnauthorizedPage from "@/components/Utils/UnauthorizedPage";
import { requireDashboardCapability } from "@/lib/access/guards";
import { canEditProducts } from "@/lib/permissions/products";
import { canViewCosts } from "@/lib/permissions/sensitive-data";
import { resolveProductExportPermissions } from "@/lib/products/export-fields";
import { redirect } from "next/navigation";
import StocksPage from "./stocks-page";

export default async function Stocks() {
	const { sessionUser, unauthorized } = await requireDashboardCapability("inventory");
	if (unauthorized) return unauthorized;

	if (!sessionUser) redirect("/auth/signin");
	if (!sessionUser.membership) redirect("/onboarding");
	if (!sessionUser.membership.organizacao.configuracao.recursos.erp.acesso) {
		return <UnauthorizedPage message="Oops, sua organização não possui acesso a este recurso." />;
	}

	return (
		<StocksPage
			userId={sessionUser.user.id}
			organizationId={sessionUser.membership.organizacao.id}
			permissions={resolveInventoryPermissions(sessionUser.membership.permissoes)}
			canViewCosts={canViewCosts(sessionUser.membership.permissoes)}
			canEditProducts={canEditProducts(sessionUser.membership.permissoes)}
			canViewPurchases={sessionUser.membership.permissoes.compras.visualizar}
			exportPermissions={resolveProductExportPermissions({ permissoes: sessionUser.membership.permissoes, erp: true })}
		/>
	);
}
