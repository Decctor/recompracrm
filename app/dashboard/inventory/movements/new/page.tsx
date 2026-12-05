import UnauthorizedPage from "@/components/Utils/UnauthorizedPage";
import { requireDashboardCapability } from "@/lib/access/guards";
import { resolveInventoryPermissions } from "@/lib/permissions/inventory";
import { canViewCosts } from "@/lib/permissions/sensitive-data";
import { redirect } from "next/navigation";
import MovementBuilderPage from "../_module/builder/movement-builder-page";
import { MOVEMENT_DIRECTION_PARAM, type TMovementDirectionParam } from "../_module/builder/helpers/stages";

type NewStockMovementPageProps = {
	searchParams: Promise<{ direction?: string; productId?: string; productVariantId?: string }>;
};

export default async function NewStockMovementPage({ searchParams }: NewStockMovementPageProps) {
	const { sessionUser, unauthorized } = await requireDashboardCapability("inventory");
	if (unauthorized) return unauthorized;

	if (!sessionUser) redirect("/auth/signin");
	if (!sessionUser.membership) redirect("/onboarding");
	if (!sessionUser.membership.organizacao.configuracao.recursos.erp.acesso) {
		return <UnauthorizedPage message="Oops, sua organização não possui acesso a este recurso." />;
	}
	if (!resolveInventoryPermissions(sessionUser.membership.permissoes).movimentar) {
		return <UnauthorizedPage message="Você não possui permissão para movimentar o estoque." />;
	}

	const { direction, productId, productVariantId } = await searchParams;
	const initialDirection =
		direction && direction in MOVEMENT_DIRECTION_PARAM ? MOVEMENT_DIRECTION_PARAM[direction as TMovementDirectionParam] : "SAIDA";

	return (
		<MovementBuilderPage
			initialDirection={initialDirection}
			initialProductId={productId || null}
			initialProductVariantId={productVariantId || null}
			canViewCosts={canViewCosts(sessionUser.membership.permissoes)}
		/>
	);
}
