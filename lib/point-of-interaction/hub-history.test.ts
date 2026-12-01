import assert from "node:assert/strict";
import test from "node:test";
import { mergePoiHubClientMovements, resolvePoiHubPrizeReach } from "./hub-client";
import {
	buildPoiHubHistory,
	getPoiHubDayKey,
	type TPoiHubCashbackSource,
	type TPoiHubCouponSource,
	type TPoiHubSaleSource,
} from "./hub-history";

const TZ = "America/Sao_Paulo";
const MARIANA = { id: "c-mariana", nome: "Mariana Costa" };
const PEDRO = { id: "c-pedro", nome: "Pedro Lima" };
const JOAO = { id: "s-joao", nome: "João Pereira" };
const ANA = { id: "s-ana", nome: "Ana Souza" };

function sale(id: string, iso: string, valorTotal: number, extra: Partial<TPoiHubSaleSource> = {}): TPoiHubSaleSource {
	return { id, data: new Date(iso), valorTotal, descontosTotal: 0, cliente: MARIANA, operador: JOAO, ...extra };
}

function cashback(id: string, vendaId: string | null, tipo: string, valor: number, extra: Partial<TPoiHubCashbackSource> = {}): TPoiHubCashbackSource {
	return {
		id,
		vendaId,
		tipo,
		valor,
		data: new Date("2026-12-01T15:00:00Z"),
		cliente: MARIANA,
		operador: JOAO,
		recompensa: null,
		recompensaAvulsaDescricao: null,
		...extra,
	};
}

const empty = { cashbackTransactions: [], couponRedemptions: [] as TPoiHubCouponSource[], rejectedRequests: [], signups: [] };

test("venda, acúmulo, resgate e cupom da mesma venda viram um evento só", () => {
	const days = buildPoiHubHistory({
		...empty,
		sales: [sale("v1", "2026-12-01T17:32:00Z", 72, { descontosTotal: 20 })],
		cashbackTransactions: [cashback("a1", "v1", "ACÚMULO", 3.6), cashback("r1", "v1", "RESGATE", -20)],
		timeZone: TZ,
	});
	assert.equal(days.length, 1);
	const [event] = days[0].eventos;
	assert.equal(days[0].eventos.length, 1);
	assert.equal(event.tipo, "DESCONTO");
	assert.equal(event.valorBruto, 92);
	assert.equal(event.valorFinal, 72);
	assert.equal(event.cashbackGerado, 3.6);
	assert.equal(event.saldoUsado, 20);
});

test("o tipo da venda segue o que aconteceu com o saldo: recompensa > desconto > cupom > pontuação", () => {
	const days = buildPoiHubHistory({
		...empty,
		sales: [
			sale("prize", "2026-12-01T14:00:00Z", 0, { descontosTotal: 30, cliente: { id: "c1", nome: "A" } }),
			sale("coupon", "2026-12-01T13:00:00Z", 126, { descontosTotal: 14, cliente: { id: "c2", nome: "B" } }),
			sale("plain", "2026-12-01T12:00:00Z", 186.4, { cliente: { id: "c3", nome: "C" } }),
		],
		cashbackTransactions: [cashback("r1", "prize", "RESGATE", -30, { recompensa: { titulo: "Café especial", quantidade: 2 } })],
		couponRedemptions: [{ id: "cr1", vendaId: "coupon", cupomCodigo: "BEMVINDO10", valorDesconto: 14 }],
		timeZone: TZ,
	});
	const kinds = days[0].eventos.map((event) => event.tipo);
	assert.deepEqual(kinds, ["RECOMPENSA", "CUPOM", "PONTUACAO"]);
	assert.deepEqual(days[0].eventos[0].recompensas, [{ titulo: "Café especial", quantidade: 2 }]);
	assert.equal(days[0].eventos[1].cupomCodigo, "BEMVINDO10");
	assert.equal(days[0].eventos[1].cupomDesconto, 14);
});

test("vendas que só pontuaram do mesmo cliente no mesmo dia viram um grupo", () => {
	const days = buildPoiHubHistory({
		...empty,
		sales: [
			sale("p1", "2026-12-01T13:02:00Z", 136, { cliente: PEDRO, operador: ANA }),
			sale("p2", "2026-12-01T14:15:00Z", 180, { cliente: PEDRO }),
			sale("p3", "2026-12-01T15:10:00Z", 96, { cliente: PEDRO }),
			sale("m1", "2026-12-01T16:00:00Z", 50),
		],
		cashbackTransactions: [cashback("a1", "p1", "ACÚMULO", 6.8), cashback("a2", "p2", "ACÚMULO", 9), cashback("a3", "p3", "ACÚMULO", 4.8)],
		timeZone: TZ,
	});
	const events = days[0].eventos;
	assert.equal(events.length, 2);
	const group = events.find((event) => event.agrupados.length > 0);
	assert.ok(group);
	assert.equal(group.agrupados.length, 3);
	assert.equal(group.valorFinal, 412);
	assert.equal(group.cashbackGerado, 20.6);
	assert.equal(group.data.toISOString(), "2026-12-01T15:10:00.000Z");
	assert.equal(group.operador, null, "operadores diferentes: cada venda agrupada traz o seu");
	assert.deepEqual(
		group.agrupados.map((child) => child.vendaId),
		["p3", "p2", "p1"],
	);
});

test("uma venda isolada e resgates nunca se agrupam", () => {
	const days = buildPoiHubHistory({
		...empty,
		sales: [sale("r1", "2026-12-01T13:00:00Z", 0, { descontosTotal: 15 }), sale("r2", "2026-12-01T14:00:00Z", 0, { descontosTotal: 15 })],
		cashbackTransactions: [
			cashback("t1", "r1", "RESGATE", -15, { recompensa: { titulo: "Café", quantidade: 1 } }),
			cashback("t2", "r2", "RESGATE", -15, { recompensa: { titulo: "Café", quantidade: 1 } }),
		],
		timeZone: TZ,
	});
	assert.equal(days[0].eventos.length, 2);
	assert.ok(days[0].eventos.every((event) => event.agrupados.length === 0));
});

test("recompensa avulsa, rejeição e cadastro viram eventos sem venda", () => {
	const days = buildPoiHubHistory({
		sales: [],
		cashbackTransactions: [cashback("ff", null, "RESGATE", -25, { recompensaAvulsaDescricao: "Brinde de aniversário" })],
		couponRedemptions: [],
		rejectedRequests: [{ id: "req", data: new Date("2026-12-01T14:02:00Z"), cliente: MARIANA, operador: ANA, valorBruto: 58, motivo: "Valor não confere com a compra" }],
		signups: [{ data: new Date("2026-12-01T12:00:00Z"), cliente: PEDRO }],
		timeZone: TZ,
	});
	const byKind = Object.fromEntries(days[0].eventos.map((event) => [event.tipo, event]));
	assert.equal(byKind.RECOMPENSA_AVULSA.saldoUsado, 25);
	assert.equal(byKind.RECOMPENSA_AVULSA.recompensaAvulsaDescricao, "Brinde de aniversário");
	assert.equal(byKind.REJEITADA.motivoRejeicao, "Valor não confere com a compra");
	assert.equal(byKind.CADASTRO.cliente?.nome, "Pedro Lima");
	assert.equal(days[0].resumo.vendas, 0);
	assert.equal(days[0].resumo.resgates, 1);
});

test("filtro escolhe o que aparece, mas o resumo é o do dia inteiro", () => {
	const days = buildPoiHubHistory({
		...empty,
		sales: [sale("v1", "2026-12-01T13:00:00Z", 100), sale("v2", "2026-12-01T14:00:00Z", 126, { descontosTotal: 14, cliente: PEDRO, operador: ANA })],
		cashbackTransactions: [cashback("a1", "v1", "ACÚMULO", 5)],
		couponRedemptions: [{ id: "cr", vendaId: "v2", cupomCodigo: "X", valorDesconto: 14 }],
		filters: { tipos: ["CUPOM"] },
		timeZone: TZ,
	});
	assert.equal(days[0].eventos.length, 1);
	assert.equal(days[0].eventos[0].tipo, "CUPOM");
	assert.deepEqual(days[0].resumo, { vendas: 2, valorVendido: 226, cashbackGerado: 5, resgates: 0 });

	const byOperator = buildPoiHubHistory({
		...empty,
		sales: [sale("v1", "2026-12-01T13:00:00Z", 100), sale("v2", "2026-12-01T14:00:00Z", 50, { cliente: PEDRO, operador: ANA })],
		filters: { operadorIds: [ANA.id] },
		timeZone: TZ,
	});
	assert.deepEqual(
		byOperator[0].eventos.map((event) => event.vendaId),
		["v2"],
	);
});

test("dias saem no fuso da operação, do mais recente para o mais antigo, e somem sem evento visível", () => {
	// 01:30 UTC do dia 2 ainda é dia 1 em São Paulo.
	assert.equal(getPoiHubDayKey(new Date("2026-12-02T01:30:00Z"), TZ), "2026-12-01");
	const days = buildPoiHubHistory({
		...empty,
		sales: [sale("ontem", "2026-11-30T15:00:00Z", 10), sale("hoje", "2026-12-01T15:00:00Z", 20, { cliente: PEDRO })],
		timeZone: TZ,
	});
	assert.deepEqual(
		days.map((day) => day.dia),
		["2026-12-01", "2026-11-30"],
	);
	const filtered = buildPoiHubHistory({
		...empty,
		sales: [sale("ontem", "2026-11-30T15:00:00Z", 10)],
		filters: { tipos: ["CADASTRO"] },
		timeZone: TZ,
	});
	assert.equal(filtered.length, 0);
});

test("movimentações do cliente juntam acúmulo e resgate da mesma venda", () => {
	const movements = mergePoiHubClientMovements(
		[
			{ id: "a", vendaId: "v1", tipo: "ACÚMULO", valor: 9.32, data: new Date("2026-12-01T15:00:00Z"), vendaValorTotal: 186.4, recompensa: null, recompensaAvulsaDescricao: null },
			{ id: "b", vendaId: "v2", tipo: "RESGATE", valor: -15, data: new Date("2026-11-24T15:00:00Z"), vendaValorTotal: 0, recompensa: { titulo: "Café", quantidade: 1 }, recompensaAvulsaDescricao: null },
			{ id: "c", vendaId: "v2", tipo: "ACÚMULO", valor: 1, data: new Date("2026-11-24T15:00:01Z"), vendaValorTotal: 0, recompensa: null, recompensaAvulsaDescricao: null },
			{ id: "d", vendaId: null, tipo: "EXPIRAÇÃO", valor: -2, data: new Date("2026-11-20T15:00:00Z"), vendaValorTotal: null, recompensa: null, recompensaAvulsaDescricao: null },
			{ id: "e", vendaId: null, tipo: "RESGATE", valor: -25, data: new Date("2026-11-10T15:00:00Z"), vendaValorTotal: null, recompensa: null, recompensaAvulsaDescricao: "Brinde" },
		],
		5,
	);
	assert.equal(movements.length, 3);
	assert.deepEqual(movements[1], {
		id: "venda:v2",
		data: new Date("2026-11-24T15:00:01Z"),
		vendaId: "v2",
		vendaValorTotal: 0,
		cashbackGerado: 1,
		saldoUsado: 15,
		recompensaDescricao: "Café",
	});
	assert.equal(movements[2].recompensaDescricao, "Brinde");
	assert.equal(mergePoiHubClientMovements([], 3).length, 0);
});

test("recompensas ao alcance: as que o saldo paga primeiro, depois as mais próximas", () => {
	const reach = resolvePoiHubPrizeReach(
		[
			{ id: "kit", titulo: "Kit presente", valor: 60, imagemCapaUrl: null },
			{ id: "caneca", titulo: "Caneca", valor: 40, imagemCapaUrl: null },
			{ id: "cafe", titulo: "Café", valor: 15, imagemCapaUrl: null },
			{ id: "bolsa", titulo: "Bolsa", valor: 200, imagemCapaUrl: null },
		],
		46.8,
		3,
	);
	assert.deepEqual(
		reach.map((prize) => [prize.id, prize.disponivel, prize.valorFaltante]),
		[
			["cafe", true, 0],
			["caneca", true, 0],
			["kit", false, 13.2],
		],
	);
});
