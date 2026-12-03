/**
 * Quem manda no cadastro de um produto. As sincronizações de catálogo do Cardápio Web e da Nuvem
 * Shop regravam situação, nome, preço e grupo a cada execução (`lib/data-connectors/*\/catalog-sync.ts`):
 * uma edição feita aqui num produto delas volta na sincronização seguinte. A listagem usa isto para
 * travar a edição rápida e dizer onde alterar; a rota de edição rápida recusa pelo mesmo critério.
 *
 * O produto é da integração quando as duas coisas valem:
 * - ele já foi gravado por uma sincronização de catálogo (`dataUltimaSincronizacao`, que só essas
 *   duas sincronizações carimbam no produto; a de ERP só cria o que falta e não regrava cadastro);
 * - a organização tem hoje uma integração de catálogo ativa. Quem desconectou fica com o carimbo
 *   antigo, mas nada mais regrava os produtos, então eles voltam a ser editáveis aqui.
 */

export const CATALOG_OWNER_INTEGRATION_TYPES = ["CARDAPIO-WEB", "NUVEM-SHOP"] as const;
export type TCatalogOwnerIntegrationType = (typeof CATALOG_OWNER_INTEGRATION_TYPES)[number];

/** Origem do catálogo da organização; `MULTIPLAS` quando há mais de uma integração de catálogo ativa. */
export type TCatalogOrigin = TCatalogOwnerIntegrationType | "MULTIPLAS";

export function resolveOrganizationCatalogOrigin(activeTypes: readonly string[]): TCatalogOrigin | null {
	const types = new Set(
		activeTypes.filter((type): type is TCatalogOwnerIntegrationType => (CATALOG_OWNER_INTEGRATION_TYPES as readonly string[]).includes(type)),
	);
	if (types.size === 0) return null;
	if (types.size > 1) return "MULTIPLAS";
	return [...types][0];
}

export function resolveProductCatalogOrigin({
	dataUltimaSincronizacao,
	organizationOrigin,
}: {
	dataUltimaSincronizacao: Date | string | null;
	organizationOrigin: TCatalogOrigin | null;
}): TCatalogOrigin | null {
	if (!organizationOrigin || !dataUltimaSincronizacao) return null;
	return organizationOrigin;
}

const ORIGIN_PHRASES: Record<TCatalogOrigin, string> = {
	"CARDAPIO-WEB": "pelo Cardápio Web",
	"NUVEM-SHOP": "pela Nuvem Shop",
	MULTIPLAS: "pela integração de catálogo",
};

/** "Gerenciado pelo Cardápio Web": a frase com a preposição certa para cada origem. */
export function describeCatalogOrigin(origin: TCatalogOrigin) {
	return ORIGIN_PHRASES[origin];
}
