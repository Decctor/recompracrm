import assert from "node:assert/strict";
import test from "node:test";
import { buildCreateStockMovementPayload, resolveMovementLine, type TMovementLine, type TMovementLineContext } from "./lines";

const now = new Date("2026-12-05T12:00:00Z");

function line(overrides: Partial<TMovementLine> = {}): TMovementLine {
	return {
		key: "p1:",
		productId: "p1",
		productVariantId: null,
		nome: "Gelato Pistache",
		varianteNome: null,
		unidade: "KG",
		imagemCapaUrl: null,
		nature: null,
		lossReason: null,
		mode: null,
		quantity: null,
		remaining: null,
		unitCost: null,
		lotId: null,
		newLot: null,
		...overrides,
	};
}

function context(overrides: Partial<TMovementLineContext> = {}): TMovementLineContext {
	return {
		rastreamentoEstoqueAtivo: true,
		saldoAtual: 4.5,
		saldoNaData: 3,
		precoCusto: 20,
		ultimaRecontagem: null,
		baixaPorVenda: false,
		lotes: [],
		...overrides,
	};
}

const base = { direction: "SAIDA" as const, defaultNature: "VENDA" as const, globalMode: "SAIU" as const, movementDate: null, now };

test("modo sobrou calcula a saída sobre o saldo na data", () => {
	const resolved = resolveMovementLine({ ...base, globalMode: "SOBROU", line: line({ remaining: 1.5 }), context: context() });
	assert.equal(resolved.quantity, 1.5);
	assert.equal(resolved.issue, null);
});

test("sobra igual ao saldo: nada saiu, o item é ignorado", () => {
	const resolved = resolveMovementLine({ ...base, globalMode: "SOBROU", line: line({ remaining: 3 }), context: context() });
	assert.equal(resolved.ignored, true);
	assert.equal(resolved.issue, null);
});

test("sobra maior que o saldo bloqueia", () => {
	const resolved = resolveMovementLine({ ...base, globalMode: "SOBROU", line: line({ remaining: 4 }), context: context() });
	assert.match(resolved.issue ?? "", /sobra passa do saldo/);
});

test("o modo do item vence o geral", () => {
	const resolved = resolveMovementLine({ ...base, globalMode: "SOBROU", line: line({ mode: "SAIU", quantity: 2 }), context: context() });
	assert.equal(resolved.mode, "SAIU");
	assert.equal(resolved.quantity, 2);
});

test("saída acima do saldo atual bloqueia", () => {
	const resolved = resolveMovementLine({ ...base, line: line({ quantity: 5 }), context: context() });
	assert.match(resolved.issue ?? "", /Saldo insuficiente/);
});

test("venda em item que já baixa pelo PDV avisa, sem bloquear", () => {
	const resolved = resolveMovementLine({ ...base, line: line({ quantity: 1 }), context: context({ baixaPorVenda: true }) });
	assert.equal(resolved.issue, null);
	assert.match(resolved.warning ?? "", /PDV/);
	const usage = resolveMovementLine({ ...base, line: line({ quantity: 1, nature: "USO_CONSUMO" }), context: context({ baixaPorVenda: true }) });
	assert.equal(usage.warning, null);
});

test("data anterior à última recontagem bloqueia", () => {
	const resolved = resolveMovementLine({
		...base,
		movementDate: new Date("2026-12-03T23:59:00Z"),
		line: line({ quantity: 1 }),
		context: context({ ultimaRecontagem: "2026-12-04T09:00:00Z" }),
	});
	assert.match(resolved.issue ?? "", /recontagem/);
});

test("bonificação entra a custo zero; entrada sem custo usa o médio", () => {
	const inbound = { ...base, direction: "ENTRADA" as const, defaultNature: "COMPRA" as const };
	assert.equal(resolveMovementLine({ ...inbound, line: line({ quantity: 2, nature: "BONIFICACAO", unitCost: 9 }), context: context() }).unitCost, 0);
	assert.equal(resolveMovementLine({ ...inbound, line: line({ quantity: 2 }), context: context() }).unitCost, 20);
	assert.equal(resolveMovementLine({ ...inbound, line: line({ quantity: 2, unitCost: 15 }), context: context() }).unitCost, 15);
});

test("payload manda só o que vale para a direção e o modo", () => {
	const payload = buildCreateStockMovementPayload({
		direction: "SAIDA",
		defaultNature: "VENDA",
		globalMode: "SOBROU",
		movementDate: new Date("2026-12-04T23:59:00Z"),
		notes: "  ",
		lines: [
			line({ remaining: 1, quantity: 9, unitCost: 3, newLot: { code: "L1", expirationDate: null } }),
			line({ key: "p2:", productId: "p2", mode: "SAIU", quantity: 2, nature: "PERDA", lossReason: "AVARIA" }),
		],
		canViewCosts: true,
	});
	assert.equal(payload.notes, null);
	assert.equal(payload.movementDate, "2026-12-04T23:59:00.000Z");
	assert.deepEqual(
		payload.items.map((item) => [item.quantity, item.remaining, item.unitCost, item.newLot, item.lossReason]),
		[
			[null, 1, null, null, null],
			[2, null, null, null, "AVARIA"],
		],
	);
});
