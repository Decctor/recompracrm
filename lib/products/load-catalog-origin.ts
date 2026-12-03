import { getActiveDataSourceIntegrations, type TDataSourceExecutor } from "@/lib/integrations/data-sources";
import { CATALOG_OWNER_INTEGRATION_TYPES, type TCatalogOrigin, resolveOrganizationCatalogOrigin } from "@/lib/products/catalog-sync-owner";

/** A integração de catálogo ativa da organização, se houver. Ver `catalog-sync-owner.ts`. */
export async function loadOrganizationCatalogOrigin({
	executor,
	organizationId,
}: {
	executor: TDataSourceExecutor;
	organizationId: string;
}): Promise<TCatalogOrigin | null> {
	const active = await getActiveDataSourceIntegrations({ executor, organizationId, types: CATALOG_OWNER_INTEGRATION_TYPES });
	return resolveOrganizationCatalogOrigin(active.map((integration) => integration.tipo));
}
