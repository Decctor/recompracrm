import assert from "node:assert/strict";
import test from "node:test";
import {
	describeCashbackDiscount,
	describeCashbackPrizeGap,
	estimatePurchaseToAccumulate,
	getCashbackRedemptionMaximum,
	getCashbackRedemptionMinimumBlockReason,
	getCashbackRedemptionRuleViolation,
	listCashbackRedemptionSurfaceLabels,
} from "./client-position";

const percentProgram = { acumuloTipo: "PERCENTUAL" as const, acumuloValor: 5, acumuloRegraValorMinimo: 20 };
const fixedProgram = { acumuloTipo: "FIXO" as const, acumuloValor: 10, acumuloRegraValorMinimo: 50 };

test("prize gap: eligible when the balance covers the prize", () => {
	const gap = describeCashbackPrizeGap({ program: percentProgram, prizeValue: 30, availableBalance: 38 });
	assert.deepEqual(gap, { resgatavel: true, falta: 0, compraEstimada: null });
});

test("prize gap: percentage accumulation estimates the purchase total that closes the gap", () => {
	const gap = describeCashbackPrizeGap({ program: percentProgram, prizeValue: 80, availableBalance: 38 });
	assert.equal(gap.resgatavel, false);
	assert.equal(gap.falta, 42);
	assert.equal(gap.compraEstimada?.valorCompras, 840);
	assert.equal(gap.compraEstimada?.quantidadeCompras, null);
	assert.match(gap.compraEstimada?.descricao ?? "", /840,00/);
	assert.match(gap.compraEstimada?.descricao ?? "", /estimativa/);
});

test("prize gap: a purchase below the program minimum accumulates nothing, so the estimate never goes below it", () => {
	const estimate = estimatePurchaseToAccumulate({ program: percentProgram, gap: 0.5 });
	assert.equal(estimate?.valorCompras, 20);
});

test("prize gap: fixed accumulation counts purchases and prices them by the minimum", () => {
	const gap = describeCashbackPrizeGap({ program: fixedProgram, prizeValue: 100, availableBalance: 75 });
	assert.equal(gap.falta, 25);
	assert.equal(gap.compraEstimada?.quantidadeCompras, 3);
	assert.equal(gap.compraEstimada?.valorCompras, 150);
	assert.match(gap.compraEstimada?.descricao ?? "", /3 compras de pelo menos R\$ 50,00/);
});

test("prize gap: fixed accumulation without a minimum has no purchase total", () => {
	const estimate = estimatePurchaseToAccumulate({ program: { ...fixedProgram, acumuloRegraValorMinimo: 0 }, gap: 10 });
	assert.equal(estimate?.quantidadeCompras, 1);
	assert.equal(estimate?.valorCompras, null);
	assert.match(estimate?.descricao ?? "", /^1 compra \(/);
});

test("prize gap: a program that does not accumulate has no path to the prize", () => {
	assert.equal(estimatePurchaseToAccumulate({ program: { ...percentProgram, acumuloValor: 0 }, gap: 10 }), null);
});

test("discount: percentage limit states the rule instead of a number", () => {
	const discount = describeCashbackDiscount({
		program: { terminologia: "DINHEIRO", modalidadeDescontosPermitida: true, resgateLimiteTipo: "PERCENTUAL", resgateLimiteValor: 30, resgateRegraValorMinimo: 0 },
		availableBalance: 38,
	});
	assert.equal(discount.permitido, true);
	assert.equal(discount.maximoPorCompra, null);
	assert.equal(discount.limitePercentualDaCompra, 30);
	assert.match(discount.regra, /R\$ 38,00/);
	assert.match(discount.regra, /30% do valor de cada compra/);
});

test("discount: fixed limit caps the balance per purchase", () => {
	const discount = describeCashbackDiscount({
		program: { terminologia: "DINHEIRO", modalidadeDescontosPermitida: true, resgateLimiteTipo: "FIXO", resgateLimiteValor: 20, resgateRegraValorMinimo: 0 },
		availableBalance: 38,
	});
	assert.equal(discount.maximoPorCompra, 20);
	assert.match(discount.regra, /R\$ 20,00/);
	assert.match(discount.regra, /próximas compras/);
});

test("discount: no limit uses the whole balance up to the purchase value", () => {
	const discount = describeCashbackDiscount({
		program: { terminologia: "DINHEIRO", modalidadeDescontosPermitida: true, resgateLimiteTipo: null, resgateLimiteValor: null, resgateRegraValorMinimo: 0 },
		availableBalance: 38,
	});
	assert.equal(discount.maximoPorCompra, 38);
	assert.match(discount.regra, /até o valor da compra/);
});

test("discount: points programs speak in points", () => {
	const discount = describeCashbackDiscount({
		program: { terminologia: "PONTOS", modalidadeDescontosPermitida: true, resgateLimiteTipo: null, resgateLimiteValor: null, resgateRegraValorMinimo: 0 },
		availableBalance: 120,
	});
	assert.match(discount.regra, /120 pontos/);
});

test("discount: empty balance and discount-less programs are stated, not computed", () => {
	const noBalance = describeCashbackDiscount({
		program: { terminologia: "DINHEIRO", modalidadeDescontosPermitida: true, resgateLimiteTipo: null, resgateLimiteValor: null, resgateRegraValorMinimo: 0 },
		availableBalance: 0,
	});
	assert.equal(noBalance.maximoPorCompra, 0);
	const notAllowed = describeCashbackDiscount({
		program: { terminologia: "DINHEIRO", modalidadeDescontosPermitida: false, resgateLimiteTipo: null, resgateLimiteValor: null, resgateRegraValorMinimo: 0 },
		availableBalance: 38,
	});
	assert.equal(notAllowed.permitido, false);
});

test("redemption surfaces are listed in words, only the enabled ones", () => {
	const labels = listCashbackRedemptionSurfaceLabels({
		resgatePermitirViaPos: true,
		resgatePermitirViaPontoIntegracao: false,
		resgatePermitirViaLojaDigital: true,
	});
	assert.equal(labels.length, 2);
	assert.match(labels[0] ?? "", /PDV/);
	assert.match(labels[1] ?? "", /loja digital/);
	assert.deepEqual(
		listCashbackRedemptionSurfaceLabels({
			resgatePermitirViaPos: false,
			resgatePermitirViaPontoIntegracao: false,
			resgatePermitirViaLojaDigital: false,
		}),
		[],
	);
});

test("redemption maximum: the smallest of balance, program limit and purchase value", () => {
	const fixed = { modalidadeDescontosPermitida: true, resgateLimiteTipo: "FIXO" as const, resgateLimiteValor: 15, resgateRegraValorMinimo: 0 };
	assert.equal(getCashbackRedemptionMaximum({ program: fixed, availableBalance: 40, valueBeforeCashback: 100 }), 15);
	assert.equal(getCashbackRedemptionMaximum({ program: fixed, availableBalance: 8.5, valueBeforeCashback: 100 }), 8.5);
	assert.equal(getCashbackRedemptionMaximum({ program: fixed, availableBalance: 40, valueBeforeCashback: 12 }), 12);
	const open = { modalidadeDescontosPermitida: true, resgateLimiteTipo: null, resgateLimiteValor: null, resgateRegraValorMinimo: 0 };
	assert.equal(getCashbackRedemptionMaximum({ program: open, availableBalance: 40, valueBeforeCashback: 100 }), 40);
});

test("redemption maximum: percentage limit floors to the cent and never passes the server ceiling", () => {
	const percent = { modalidadeDescontosPermitida: true, resgateLimiteTipo: "PERCENTUAL" as const, resgateLimiteValor: 10, resgateRegraValorMinimo: 0 };
	assert.equal(getCashbackRedemptionMaximum({ program: percent, availableBalance: 40, valueBeforeCashback: 33.33 }), 3.33);
	assert.equal(getCashbackRedemptionMaximum({ program: percent, availableBalance: 40, valueBeforeCashback: 34.99 }), 3.49);
});

test("redemption maximum: zero when the program does not redeem as discount", () => {
	const rewardsOnly = { modalidadeDescontosPermitida: false, resgateLimiteTipo: null, resgateLimiteValor: null, resgateRegraValorMinimo: 0 };
	assert.equal(getCashbackRedemptionMaximum({ program: rewardsOnly, availableBalance: 40, valueBeforeCashback: 100 }), 0);
});

test("redemption minimum: below the minimum purchase nothing becomes discount; from it on, the usual cap", () => {
	const belle = { modalidadeDescontosPermitida: true, resgateLimiteTipo: "PERCENTUAL" as const, resgateLimiteValor: 20, resgateRegraValorMinimo: 200 };
	assert.equal(getCashbackRedemptionMaximum({ program: belle, availableBalance: 500, valueBeforeCashback: 199.99 }), 0);
	assert.equal(getCashbackRedemptionMaximum({ program: belle, availableBalance: 500, valueBeforeCashback: 200 }), 40);
	assert.equal(getCashbackRedemptionMaximum({ program: belle, availableBalance: 500, valueBeforeCashback: 1000 }), 200);
	assert.match(getCashbackRedemptionMinimumBlockReason({ program: belle, valueBeforeCashback: 150 }) ?? "", /a partir de R\$\s?200,00/);
	assert.equal(getCashbackRedemptionMinimumBlockReason({ program: belle, valueBeforeCashback: 200 }), null);
	assert.equal(getCashbackRedemptionMinimumBlockReason({ program: { resgateRegraValorMinimo: 0 }, valueBeforeCashback: 1 }), null);
});

test("redemption rule violation: minimum first, then the limit; balance is not its business", () => {
	const belle = { modalidadeDescontosPermitida: true, resgateLimiteTipo: "PERCENTUAL" as const, resgateLimiteValor: 20, resgateRegraValorMinimo: 200 };
	const check = (redemptionValue: number, valueBeforeCashback: number) =>
		getCashbackRedemptionRuleViolation({ program: belle, redemptionValue, valueBeforeCashback, terminology: "DINHEIRO" });
	assert.match(check(10, 150) ?? "", /a partir de/);
	assert.match(check(50, 200) ?? "", /excede o limite/);
	assert.equal(check(40, 200), null);
	assert.equal(check(0, 150), null);
	// Sem limite nem mínimo, o resgate avulso sem valor de venda continua passando (o saldo é conferido no FIFO).
	const open = { modalidadeDescontosPermitida: true, resgateLimiteTipo: null, resgateLimiteValor: null, resgateRegraValorMinimo: 0 };
	assert.equal(getCashbackRedemptionRuleViolation({ program: open, redemptionValue: 30, valueBeforeCashback: 0, terminology: "DINHEIRO" }), null);
});

test("discount description names the minimum purchase for the agent", () => {
	const discount = describeCashbackDiscount({
		program: { terminologia: "DINHEIRO", modalidadeDescontosPermitida: true, resgateLimiteTipo: "PERCENTUAL", resgateLimiteValor: 20, resgateRegraValorMinimo: 200 },
		availableBalance: 100,
	});
	assert.equal(discount.valorMinimoCompra, 200);
	assert.match(discount.regra, /a partir de R\$\s?200,00/);
});

test("redemption rule violation keeps the strict comparison of the checks it replaced", () => {
	// 1% de R$ 9,99 = R$ 0,0999: as conferências antigas recusavam R$ 0,10.
	const onePercent = { modalidadeDescontosPermitida: true, resgateLimiteTipo: "PERCENTUAL" as const, resgateLimiteValor: 1, resgateRegraValorMinimo: 0 };
	assert.match(
		getCashbackRedemptionRuleViolation({ program: onePercent, redemptionValue: 0.1, valueBeforeCashback: 9.99, terminology: "DINHEIRO" }) ?? "",
		/excede o limite/,
	);
	// Ruído de float não recusa: 10% de 33,33 = 3,3329999…
	const tenPercent = { ...onePercent, resgateLimiteValor: 10 };
	assert.equal(getCashbackRedemptionRuleViolation({ program: tenPercent, redemptionValue: 3.333, valueBeforeCashback: 33.33, terminology: "DINHEIRO" }), null);
});

test("redemption maximum: the minimum can be checked on a different base than the cap (PDV surcharges)", () => {
	const belle = { modalidadeDescontosPermitida: true, resgateLimiteTipo: "PERCENTUAL" as const, resgateLimiteValor: 20, resgateRegraValorMinimo: 200 };
	// Itens R$ 190 + acréscimo R$ 10: a confirmação compara R$ 200 com o mínimo; o teto segue sobre os itens.
	assert.equal(getCashbackRedemptionMaximum({ program: belle, availableBalance: 500, valueBeforeCashback: 190, minimumBaseValue: 200 }), 38);
	assert.equal(getCashbackRedemptionMaximum({ program: belle, availableBalance: 500, valueBeforeCashback: 190 }), 0);
});
