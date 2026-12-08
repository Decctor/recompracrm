import assert from "node:assert/strict";
import test from "node:test";
import {
	type TShopFeaturedCandidate,
	type TShopFeaturedCoupon,
	buildFeaturedCouponPreview,
	describeFeaturedCoupon,
	formatFeaturedMoney,
	getShopHighlightIssue,
	resolveFeaturedTargetLabel,
	selectShopFeaturedCoupons,
} from "./shop-featured";
import type { TShopReachContext } from "./shop-reach";

const now = new Date("2026-12-08T12:00:00.000Z");

const baseCandidate: TShopFeaturedCandidate = {
	id: "frete",
	ativo: true,
	escopo: "GLOBAL",
	validacaoModo: "AUTOMATICA",
	vigenciaInicio: null,
	vigenciaFim: null,
	condicaoCalendario: null,
	limiteResgatesTotal: null,
	limiteResgatesPorCliente: 1,
	resgatePermitirViaPos: true,
	resgatePermitirViaPontoInteracao: false,
	resgatePermitirViaLojaDigital: true,
	destaqueLojaDigital: true,
	beneficioTipo: "FRETE_GRATIS",
	beneficioAplicacao: "VENDA_TOTAL",
	beneficioCompreQuantidade: null,
	beneficioLeveQuantidade: null,
	condicaoModalidadesEntrega: null,
	condicaoAlvosOperador: "QUALQUER",
	dataInsercao: new Date("2026-12-01T12:00:00.000Z"),
	alvos: [],
	quantidadeAudiencias: 0,
};

const reachContext: TShopReachContext = {
	modalidadesOferecidas: ["RETIRADA", "ENTREGA"],
	taxaEntregaSeEntrega: 8,
	produtos: [{ id: "agua", grupo: "BEBIDAS", variantes: [] }],
};

function select(coupons: TShopFeaturedCandidate[], options: { totals?: Map<string, number>; context?: TShopReachContext } = {}) {
	return selectShopFeaturedCoupons({
		coupons,
		totalRedemptionsByCouponId: options.totals ?? new Map(),
		reachContext: options.context ?? reachContext,
		now,
	}).map((coupon) => coupon.id);
}

test("a marked, public, automatic coupon that the shop can honor is featured", () => {
	assert.deepEqual(select([baseCandidate]), ["frete"]);
});

test("an unmarked coupon is never featured", () => {
	assert.deepEqual(select([{ ...baseCandidate, destaqueLojaDigital: false }]), []);
});

test("individual, manual, audience-restricted and shop-disabled coupons stay out of the storefront", () => {
	assert.deepEqual(select([{ ...baseCandidate, escopo: "INDIVIDUAL" }]), []);
	assert.deepEqual(select([{ ...baseCandidate, validacaoModo: "MANUAL" }]), []);
	assert.deepEqual(select([{ ...baseCandidate, quantidadeAudiencias: 1 }]), []);
	assert.deepEqual(select([{ ...baseCandidate, resgatePermitirViaLojaDigital: false }]), []);
});

test("an expired, not-yet-valid or exhausted coupon leaves the banner on its own", () => {
	assert.deepEqual(select([{ ...baseCandidate, vigenciaFim: new Date("2026-12-07T00:00:00.000Z") }]), []);
	assert.deepEqual(select([{ ...baseCandidate, vigenciaInicio: new Date("2026-12-09T00:00:00.000Z") }]), []);
	assert.deepEqual(select([{ ...baseCandidate, limiteResgatesTotal: 10 }], { totals: new Map([["frete", 10]]) }), []);
	assert.deepEqual(select([{ ...baseCandidate, limiteResgatesTotal: 10 }], { totals: new Map([["frete", 9]]) }), ["frete"]);
});

test("a coupon limited to certain days leaves the banner on the other days", () => {
	// `now` é terça-feira, 08/12, 09h em São Paulo.
	assert.deepEqual(select([{ ...baseCandidate, condicaoCalendario: [{ tipo: "SEMANAL", diasSemana: ["SEGUNDA", "TERCA", "QUARTA"] }] }]), ["frete"]);
	assert.deepEqual(select([{ ...baseCandidate, condicaoCalendario: [{ tipo: "SEMANAL", diasSemana: ["QUINTA"] }] }]), []);
});

test("free shipping is not advertised by a shop that doesn't deliver or charges no fee", () => {
	assert.deepEqual(select([baseCandidate], { context: { ...reachContext, modalidadesOferecidas: ["RETIRADA"] } }), []);
	assert.deepEqual(select([baseCandidate], { context: { ...reachContext, taxaEntregaSeEntrega: 0 } }), []);
});

test("the coupon ending soonest comes first, then the newest", () => {
	const endsSoon = { ...baseCandidate, id: "soon", vigenciaFim: new Date("2026-12-10T00:00:00.000Z") };
	const endsLater = { ...baseCandidate, id: "later", vigenciaFim: new Date("2026-12-31T00:00:00.000Z") };
	const openOld = { ...baseCandidate, id: "open-old" };
	const openNew = { ...baseCandidate, id: "open-new", dataInsercao: new Date("2026-12-05T00:00:00.000Z") };
	assert.deepEqual(select([openOld, endsLater, openNew, endsSoon]), ["soon", "later", "open-new", "open-old"]);
});

test("the highlight issue explains why a marked coupon cannot show", () => {
	assert.equal(getShopHighlightIssue(baseCandidate), null);
	assert.match(getShopHighlightIssue({ ...baseCandidate, escopo: "INDIVIDUAL" }) ?? "", /individuais/);
	assert.match(getShopHighlightIssue(baseCandidate, 2) ?? "", /público restrito/);
});

test("target labels come from the catalog: group, product or product + variant", () => {
	const products = [{ id: "camiseta", nome: "Camiseta", variantes: [{ id: "camiseta-p", nome: "P" }] }];
	assert.equal(resolveFeaturedTargetLabel({ papel: "ELEGIVEL", produtoId: null, produtoVarianteId: null, grupo: "BEBIDAS" }, products), "BEBIDAS");
	assert.equal(resolveFeaturedTargetLabel({ papel: "ELEGIVEL", produtoId: "camiseta", produtoVarianteId: null, grupo: null }, products), "Camiseta");
	assert.equal(
		resolveFeaturedTargetLabel({ papel: "ELEGIVEL", produtoId: "camiseta", produtoVarianteId: "camiseta-p", grupo: null }, products),
		"Camiseta P",
	);
	assert.equal(resolveFeaturedTargetLabel({ papel: "ELEGIVEL", produtoId: "sumiu", produtoVarianteId: null, grupo: null }, products), null);
});

const baseFeatured: TShopFeaturedCoupon = {
	id: "frete",
	titulo: "Frete grátis de Natal",
	descricao: null,
	imagemCapaUrl: null,
	beneficioTipo: "FRETE_GRATIS",
	beneficioAplicacao: "VENDA_TOTAL",
	beneficioValor: null,
	beneficioDescontoMaximo: null,
	beneficioCompreQuantidade: null,
	beneficioLeveQuantidade: null,
	condicaoValorMinimoVenda: 80,
	condicaoQuantidadeMinimaItens: null,
	condicaoModalidadesEntrega: [],
	condicaoPrimeiraCompra: false,
	condicaoAlvosOperador: "QUALQUER",
	condicaoCalendario: null,
	limiteResgatesPorCliente: 1,
	vigenciaFim: "2026-12-31T23:59:00.000-03:00",
	alvos: [],
};

test("free shipping reads as the offer, the minimum and every rule", () => {
	assert.deepEqual(describeFeaturedCoupon(baseFeatured), {
		resumo: "Entrega grátis acima de R$ 80",
		regras: ["Só em pedidos com entrega", "Pedido a partir de R$ 80", "Uma vez por cliente", "Válido até 31/12"],
	});
});

test("the days of use come right before the end date", () => {
	const { regras } = describeFeaturedCoupon({ ...baseFeatured, condicaoCalendario: [{ tipo: "SEMANAL", diasSemana: ["SEGUNDA", "TERCA", "QUARTA"] }] });
	assert.deepEqual(regras.slice(-2), ["Válido de segunda a quarta", "Válido até 31/12"]);
});

test("a capped percentage on a first purchase keeps the cap among the rules", () => {
	const { resumo, regras } = describeFeaturedCoupon({
		...baseFeatured,
		beneficioTipo: "DESCONTO_PERCENTUAL",
		beneficioValor: 10,
		beneficioDescontoMaximo: 50,
		condicaoValorMinimoVenda: null,
		condicaoPrimeiraCompra: true,
		vigenciaFim: null,
		limiteResgatesPorCliente: null,
	});
	assert.equal(resumo, "10% de desconto na primeira compra");
	assert.deepEqual(regras, ["Desconto máximo de R$ 50", "Só na primeira compra"]);
});

test("item-scoped offers name what they apply to", () => {
	const fixedPrice = describeFeaturedCoupon({
		...baseFeatured,
		beneficioTipo: "PRECO_FIXO",
		beneficioValor: 39.9,
		condicaoValorMinimoVenda: null,
		alvos: [{ papel: "ELEGIVEL", rotulo: "Camisetas" }],
	});
	assert.equal(fixedPrice.resumo, "Camisetas por R$ 39,90");
	assert.ok(fixedPrice.regras.includes("Vale para: Camisetas"));

	const buyMore = describeFeaturedCoupon({
		...baseFeatured,
		beneficioTipo: "COMPRE_X_LEVE_Y",
		beneficioCompreQuantidade: 2,
		beneficioLeveQuantidade: 3,
		condicaoValorMinimoVenda: null,
		alvos: [
			{ papel: "ELEGIVEL", rotulo: "Água" },
			{ papel: "ELEGIVEL", rotulo: "Suco" },
			{ papel: "ELEGIVEL", rotulo: "Refrigerante" },
		],
	});
	assert.equal(buyMore.resumo, "Leve 3, pague 2 em Água e mais 2");
	assert.ok(buyMore.regras.includes("Vale para: Água, Suco e Refrigerante"));
});

test("a discount on eligible items names the items instead of promising the whole order", () => {
	const onItems = describeFeaturedCoupon({
		...baseFeatured,
		beneficioTipo: "DESCONTO_PERCENTUAL",
		beneficioAplicacao: "ITENS_ELEGIVEIS",
		beneficioValor: 10,
		condicaoValorMinimoVenda: null,
		alvos: [
			{ papel: "ELEGIVEL", rotulo: "Pizza G" },
			{ papel: "BENEFICIADO", rotulo: "Refrigerantes" },
		],
	});
	assert.equal(onItems.resumo, "10% de desconto em Refrigerantes");
	assert.ok(onItems.regras.includes("Vale para: Refrigerantes"));
	assert.ok(onItems.regras.includes("Com Pizza G no carrinho"));

	const onOrder = describeFeaturedCoupon({
		...baseFeatured,
		beneficioTipo: "DESCONTO_FIXO",
		beneficioValor: 15,
		condicaoValorMinimoVenda: null,
		alvos: [{ papel: "ELEGIVEL", rotulo: "Pizza G" }],
	});
	assert.equal(onOrder.resumo, "R$ 15 de desconto");
	assert.ok(onOrder.regras.includes("Com Pizza G no carrinho"));
});

test("a gift names the product when there is only one, and the choice otherwise", () => {
	const single = describeFeaturedCoupon({
		...baseFeatured,
		beneficioTipo: "BRINDE",
		condicaoValorMinimoVenda: 60,
		alvos: [{ papel: "BENEFICIADO", rotulo: "Água" }],
	});
	assert.equal(single.resumo, "Água de brinde acima de R$ 60");
	const choice = describeFeaturedCoupon({
		...baseFeatured,
		beneficioTipo: "BRINDE",
		condicaoValorMinimoVenda: null,
		alvos: [
			{ papel: "BENEFICIADO", rotulo: "Água" },
			{ papel: "BENEFICIADO", rotulo: "Suco" },
			{ papel: "ELEGIVEL", rotulo: "Pizzas" },
		],
	});
	assert.equal(choice.resumo, "Brinde à sua escolha");
	assert.ok(choice.regras.includes("Brinde à escolha: Água e Suco"));
	assert.ok(choice.regras.includes("Com Pizzas no carrinho"));
});

test("money drops the cents only when they are zero", () => {
	assert.equal(formatFeaturedMoney(80), "R$ 80");
	assert.equal(formatFeaturedMoney(39.9), "R$ 39,90");
	assert.equal(formatFeaturedMoney(1250), "R$ 1.250");
});

test("the form preview reads like the shop strip, with target names from the form", () => {
	const preview = buildFeaturedCouponPreview({
		coupon: {
			titulo: "  ",
			imagemCapaUrl: "https://example.com/capa.webp",
			beneficioTipo: "PRECO_FIXO",
			beneficioAplicacao: "ITENS_ELEGIVEIS",
			beneficioValor: 39.9,
			condicaoPrimeiraCompra: false,
			condicaoAlvosOperador: "QUALQUER",
			vigenciaFim: new Date("2026-12-24T02:59:59.000Z"),
		},
		targets: [
			{ papel: "ELEGIVEL", produtoNome: "Camiseta", produtoVarianteNome: "Azul" },
			{ papel: "ELEGIVEL", grupo: "Bonés" },
			{ papel: "ELEGIVEL", produtoNome: "Removida", deletar: true },
		],
	});
	assert.equal(preview.titulo, "Título do cupom");
	assert.equal(preview.imagemCapaUrl, "https://example.com/capa.webp");
	assert.deepEqual(
		preview.alvos.map((target) => target.rotulo),
		["Camiseta Azul", "Bonés"],
	);
	const { resumo, regras } = describeFeaturedCoupon(preview);
	assert.equal(resumo, "Camiseta Azul e Bonés por R$ 39,90");
	assert.ok(regras.includes("Válido até 23/12"));
});
