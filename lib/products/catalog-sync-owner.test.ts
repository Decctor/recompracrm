import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeCatalogOrigin, resolveOrganizationCatalogOrigin, resolveProductCatalogOrigin } from "./catalog-sync-owner";

describe("catalog sync owner", () => {
	it("sem integração de catálogo ativa, nenhum produto é da integração", () => {
		assert.equal(resolveOrganizationCatalogOrigin([]), null);
		// ERP e iFood não regravam o cadastro.
		assert.equal(resolveOrganizationCatalogOrigin(["ONLINE-SOFTWARE", "IFOOD"]), null);
	});

	it("uma integração de catálogo dá nome à origem", () => {
		assert.equal(resolveOrganizationCatalogOrigin(["CARDAPIO-WEB", "ONLINE-SOFTWARE"]), "CARDAPIO-WEB");
		assert.equal(resolveOrganizationCatalogOrigin(["NUVEM-SHOP", "NUVEM-SHOP"]), "NUVEM-SHOP");
	});

	it("duas integrações de catálogo viram origem genérica", () => {
		assert.equal(resolveOrganizationCatalogOrigin(["CARDAPIO-WEB", "NUVEM-SHOP"]), "MULTIPLAS");
	});

	it("só trava o produto que a sincronização já gravou", () => {
		assert.equal(resolveProductCatalogOrigin({ dataUltimaSincronizacao: null, organizationOrigin: "CARDAPIO-WEB" }), null);
		assert.equal(resolveProductCatalogOrigin({ dataUltimaSincronizacao: new Date(), organizationOrigin: "CARDAPIO-WEB" }), "CARDAPIO-WEB");
	});

	it("carimbo antigo de quem desconectou não trava", () => {
		assert.equal(resolveProductCatalogOrigin({ dataUltimaSincronizacao: new Date(), organizationOrigin: null }), null);
	});

	it("a frase usa a preposição de cada origem", () => {
		assert.equal(describeCatalogOrigin("CARDAPIO-WEB"), "pelo Cardápio Web");
		assert.equal(describeCatalogOrigin("NUVEM-SHOP"), "pela Nuvem Shop");
		assert.equal(describeCatalogOrigin("MULTIPLAS"), "pela integração de catálogo");
	});
});
