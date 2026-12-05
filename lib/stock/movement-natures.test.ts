import assert from "node:assert/strict";
import test from "node:test";
import { StockMovementNatureEnum } from "@/schemas/enums";
import {
	getStockMovementDateIssue,
	getStockMovementSignedQuantity,
	getStockMovementTypeForNature,
	inferStockMovementNature,
	resolveBalanceAtDate,
	resolveOutflowFromRemaining,
	STOCK_MOVEMENT_NATURES,
	STOCK_MOVEMENT_NATURES_BY_DIRECTION,
} from "./movement-natures";

test("toda natureza aparece em exatamente uma direção, a sua", () => {
	for (const natureza of StockMovementNatureEnum.options) {
		const direction = STOCK_MOVEMENT_NATURES[natureza].direction;
		assert.ok(STOCK_MOVEMENT_NATURES_BY_DIRECTION[direction].includes(natureza), natureza);
		const other = direction === "ENTRADA" ? "SAIDA" : "ENTRADA";
		assert.ok(!STOCK_MOVEMENT_NATURES_BY_DIRECTION[other].includes(natureza), natureza);
	}
});

test("o tipo derivado mantém os relatórios que leem o tipo", () => {
	assert.equal(getStockMovementTypeForNature("PERDA"), "DESCARTE");
	assert.equal(getStockMovementTypeForNature("INSUMO_PRODUCAO"), "SAIDA_PRODUCAO");
	assert.equal(getStockMovementTypeForNature("VENDA"), "SAIDA");
	assert.equal(getStockMovementTypeForNature("BONIFICACAO"), "ENTRADA_AQUISICAO");
	assert.equal(getStockMovementTypeForNature("DEVOLUCAO_CLIENTE"), "ENTRADA_DEVOLUCAO");
});

test("entradas somam e saídas subtraem, independente do sinal informado", () => {
	assert.equal(getStockMovementSignedQuantity({ natureza: "COMPRA", quantity: 5 }), 5);
	assert.equal(getStockMovementSignedQuantity({ natureza: "DEVOLUCAO_CLIENTE", quantity: -5 }), 5);
	assert.equal(getStockMovementSignedQuantity({ natureza: "VENDA", quantity: 3 }), -3);
	assert.equal(getStockMovementSignedQuantity({ natureza: "PERDA", quantity: 2.5 }), -2.5);
});

test("natureza inferida dos processos do app", () => {
	assert.equal(inferStockMovementNature({ tipo: "SAIDA", origem: "SISTEMA", vendaId: "v1" }), "VENDA");
	assert.equal(inferStockMovementNature({ tipo: "SAIDA", origem: "SISTEMA", compraId: "c1" }), "DEVOLUCAO_FORNECEDOR");
	assert.equal(inferStockMovementNature({ tipo: "SAIDA", origem: "MANUAL" }), "USO_CONSUMO");
	assert.equal(inferStockMovementNature({ tipo: "SAIDA", origem: "SISTEMA" }), null);
	assert.equal(inferStockMovementNature({ tipo: "ENTRADA_DEVOLUCAO", origem: "SISTEMA", vendaId: "v1" }), "DEVOLUCAO_CLIENTE");
	assert.equal(inferStockMovementNature({ tipo: "DESCARTE", origem: "SISTEMA" }), "PERDA");
	assert.equal(inferStockMovementNature({ tipo: "AJUSTE", origem: "SISTEMA" }), null);
});

test("data retroativa: futuro, teto de 31 dias e última recontagem", () => {
	const now = new Date("2026-12-05T12:00:00Z");
	assert.equal(getStockMovementDateIssue({ date: new Date("2026-12-04T23:59:00Z"), now }), null);
	assert.equal(getStockMovementDateIssue({ date: new Date("2026-12-05T12:03:00Z"), now }), null);
	assert.match(getStockMovementDateIssue({ date: new Date("2026-12-06T12:00:00Z"), now }) ?? "", /futuro/);
	assert.match(getStockMovementDateIssue({ date: new Date("2026-11-03T12:00:00Z"), now }) ?? "", /31 dias/);
	assert.match(
		getStockMovementDateIssue({ date: new Date("2026-12-03T10:00:00Z"), now, lastAdjustmentAt: new Date("2026-12-04T08:00:00Z") }) ?? "",
		/recontagem/,
	);
	assert.equal(getStockMovementDateIssue({ date: new Date("2026-12-04T10:00:00Z"), now, lastAdjustmentAt: new Date("2026-12-04T08:00:00Z") }), null);
});

test("saldo na data desconta o que aconteceu depois, inclusive vendas da manhã", () => {
	// Fechou ontem com 3 cubas; hoje de manhã vendeu 0,5 e produziu 2. Saldo atual: 4,5.
	assert.equal(resolveBalanceAtDate({ currentBalance: 4.5, laterDeltas: [-0.5, 2] }), 3);
	assert.equal(resolveBalanceAtDate({ currentBalance: 7, laterDeltas: [] }), 7);
});

test("modo sobrou: saída = saldo na data menos a sobra", () => {
	assert.equal(resolveOutflowFromRemaining({ balanceAtDate: 3, remaining: 1.5 }), 1.5);
	assert.equal(resolveOutflowFromRemaining({ balanceAtDate: 0.3, remaining: 0.1 }), 0.2);
	assert.equal(resolveOutflowFromRemaining({ balanceAtDate: 2, remaining: 2 }), 0);
	assert.ok(resolveOutflowFromRemaining({ balanceAtDate: 2, remaining: 3 }) < 0);
});
