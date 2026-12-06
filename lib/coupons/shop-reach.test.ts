import assert from "node:assert/strict";
import test from "node:test";
import { isCouponOutOfReachInShop, type TShopReachContext, type TShopReachCoupon } from "./shop-reach";

const baseCoupon: TShopReachCoupon = {
	validacaoModo: "AUTOMATICA",
	beneficioTipo: "DESCONTO_PERCENTUAL",
	beneficioAplicacao: "VENDA_TOTAL",
	condicaoModalidadesEntrega: null,
	condicaoAlvosOperador: "QUALQUER",
	alvos: [],
};

const baseContext: TShopReachContext = {
	modalidadesOferecidas: ["RETIRADA", "ENTREGA"],
	taxaEntregaSeEntrega: 8,
	produtos: [
		{ id: "acai", grupo: "AÇAÍ", variantes: [{ id: "acai-500" }] },
		{ id: "agua", grupo: "BEBIDAS", variantes: [] },
	],
};

test("an ordinary automatic coupon stays listed", () => {
	assert.equal(isCouponOutOfReachInShop(baseCoupon, baseContext), false);
});

test("manual coupons are out of reach: the shop order refuses them", () => {
	assert.equal(isCouponOutOfReachInShop({ ...baseCoupon, validacaoModo: "MANUAL" }, baseContext), true);
});

test("misconfigured gift and buy-x-take-y coupons are out of reach", () => {
	assert.equal(isCouponOutOfReachInShop({ ...baseCoupon, beneficioTipo: "BRINDE", beneficioAplicacao: "ITENS_ELEGIVEIS" }, baseContext), true);
	assert.equal(
		isCouponOutOfReachInShop(
			{ ...baseCoupon, beneficioTipo: "COMPRE_X_LEVE_Y", beneficioCompreQuantidade: 2, beneficioLeveQuantidade: 2 },
			baseContext,
		),
		true,
	);
	assert.equal(
		isCouponOutOfReachInShop(
			{ ...baseCoupon, beneficioTipo: "COMPRE_X_LEVE_Y", beneficioCompreQuantidade: 2, beneficioLeveQuantidade: 3 },
			baseContext,
		),
		false,
	);
});

test("a modality the shop does not serve is out of reach; one it serves stays listed even if not picked yet", () => {
	const pickupOnly = { ...baseContext, modalidadesOferecidas: ["RETIRADA" as const] };
	assert.equal(isCouponOutOfReachInShop({ ...baseCoupon, condicaoModalidadesEntrega: ["ENTREGA"] }, pickupOnly), true);
	assert.equal(isCouponOutOfReachInShop({ ...baseCoupon, condicaoModalidadesEntrega: ["ENTREGA"] }, baseContext), false);
	assert.equal(isCouponOutOfReachInShop({ ...baseCoupon, condicaoModalidadesEntrega: ["ENTREGA", "RETIRADA"] }, pickupOnly), false);
});

test("free shipping needs delivery and a fee to waive", () => {
	const freeShipping = { ...baseCoupon, beneficioTipo: "FRETE_GRATIS" };
	assert.equal(isCouponOutOfReachInShop(freeShipping, baseContext), false);
	assert.equal(isCouponOutOfReachInShop(freeShipping, { ...baseContext, modalidadesOferecidas: ["RETIRADA"] }), true);
	assert.equal(isCouponOutOfReachInShop(freeShipping, { ...baseContext, taxaEntregaSeEntrega: 0 }), true);
});

test("required products must exist in the shop menu, honoring the ALL/ANY operator", () => {
	const requires = (operator: "TODOS" | "QUALQUER", ids: string[]): TShopReachCoupon => ({
		...baseCoupon,
		condicaoAlvosOperador: operator,
		alvos: ids.map((produtoId) => ({ papel: "ELEGIVEL", produtoId, produtoVarianteId: null, grupo: null })),
	});
	assert.equal(isCouponOutOfReachInShop(requires("QUALQUER", ["fora-do-cardapio", "agua"]), baseContext), false);
	assert.equal(isCouponOutOfReachInShop(requires("TODOS", ["fora-do-cardapio", "agua"]), baseContext), true);
	assert.equal(isCouponOutOfReachInShop(requires("QUALQUER", ["fora-do-cardapio"]), baseContext), true);
});

test("variant and group targets match the menu; gift products outside the menu are out of reach", () => {
	const gift = (target: Partial<TShopReachCoupon["alvos"][number]>): TShopReachCoupon => ({
		...baseCoupon,
		beneficioTipo: "BRINDE",
		beneficioAplicacao: "ITENS_ELEGIVEIS",
		alvos: [{ papel: "BENEFICIADO", produtoId: null, produtoVarianteId: null, grupo: null, ...target }],
	});
	assert.equal(isCouponOutOfReachInShop(gift({ produtoId: "acai", produtoVarianteId: "acai-500" }), baseContext), false);
	assert.equal(isCouponOutOfReachInShop(gift({ produtoId: "acai", produtoVarianteId: "acai-1l" }), baseContext), true);
	assert.equal(isCouponOutOfReachInShop(gift({ grupo: "BEBIDAS" }), baseContext), false);
	assert.equal(isCouponOutOfReachInShop(gift({ grupo: "SOBREMESAS" }), baseContext), true);
});
