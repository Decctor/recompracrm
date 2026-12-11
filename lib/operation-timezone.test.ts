import assert from "node:assert/strict";
import { test } from "node:test";
import { PgDialect } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import {
	endOfOperationDay,
	formatDateTimeInOperationTimezone,
	inOperationTimezone,
	localDayKey,
	OPERATION_TIMEZONE,
	startOfOperationDay,
} from "./operation-timezone";

/**
 * O contrato destas expressões é textual, não semântico.
 *
 * O postgres casa `GROUP BY` com `SELECT` comparando o texto das expressões depois do parse. Enquanto
 * o fuso viajava como parâmetro vinculado, cada uso ganhava um placeholder diferente — `$1` no select,
 * `$6` no group by — e o planejador via duas expressões distintas, derrubando toda query agrupada por
 * dia com "column must appear in the GROUP BY clause".
 *
 * Um teste de valor de retorno nunca pegaria isso: as duas chamadas devolvem objetos equivalentes. O
 * que precisa ser verificado é o SQL gerado.
 */

const dialect = new PgDialect();

function serialize(expression: ReturnType<typeof inOperationTimezone>) {
	return dialect.sqlToQuery(expression);
}

test("a conversão de fuso não gera parâmetro vinculado", () => {
	const { params } = serialize(inOperationTimezone(sql`"vendas"."data_venda"`));
	assert.deepEqual(params, []);
});

test("o fuso aparece como literal dentro do SQL", () => {
	const { sql: text } = serialize(inOperationTimezone(sql`"vendas"."data_venda"`));
	assert.ok(text.includes(`at time zone '${OPERATION_TIMEZONE}'`), text);
	assert.ok(text.includes("at time zone 'UTC'"), text);
});

test("duas chamadas produzem texto idêntico, que é o que o GROUP BY exige", () => {
	const noSelect = serialize(sql`to_char(${inOperationTimezone(sql`"vendas"."data_venda"`)}, 'YYYY-MM-DD')`);
	const noGroupBy = serialize(sql`to_char(${inOperationTimezone(sql`"vendas"."data_venda"`)}, 'YYYY-MM-DD')`);

	assert.equal(noSelect.sql, noGroupBy.sql);
	assert.deepEqual(noSelect.params, []);
	assert.deepEqual(noGroupBy.params, []);
});

test("select e group by de uma query real saem com a mesma expressão", () => {
	// A query real tem parâmetros próprios (organização, natureza, datas). Eles podem existir; o que
	// não pode é a expressão de fuso consumir um deles e mudar de texto entre o select e o group by.
	const dayExpression = () => localDayKey(sql`"vendas"."data_venda"`);
	const query = sql`select ${dayExpression()}, sum("valor") from "vendas" where "org" = ${"org-1"} and "nat" = ${"SN01"} group by ${dayExpression()}`;
	const { sql: text, params } = serialize(query);

	// Os parâmetros da query são só os dela: a expressão de fuso não entra na numeração.
	assert.deepEqual(params, ["org-1", "SN01"]);

	const expected = `to_char((("vendas"."data_venda") at time zone 'UTC' at time zone '${OPERATION_TIMEZONE}'), 'YYYY-MM-DD')`;
	// Duas ocorrências textualmente idênticas — a condição exata que o postgres cobra do GROUP BY.
	assert.equal(text.split(expected).length - 1, 2, text);
});

test("a chave de dia local usa to_char sobre a data convertida", () => {
	const { sql: text, params } = serialize(localDayKey(sql`"vendas"."data_venda"`));
	assert.ok(text.startsWith("to_char("), text);
	assert.ok(text.includes("'YYYY-MM-DD'"), text);
	assert.deepEqual(params, []);
});

/**
 * O cupom de venda é impresso pelo servidor, que no Vercel roda em UTC. Formatar a hora no fuso do
 * processo entregava ao cliente um papel com três horas a mais do que o relógio da loja.
 */
test("a hora do dia é formatada no fuso da operação, não no do processo", () => {
	assert.equal(formatDateTimeInOperationTimezone(new Date("2026-09-03T00:28:00Z")), "02/09/2026 21:28");
	assert.equal(formatDateTimeInOperationTimezone("2026-09-02T21:28:00Z"), "02/09/2026 18:28");
});

test("a virada do dia não vira 24h nem escorrega de data", () => {
	assert.equal(formatDateTimeInOperationTimezone(new Date("2026-09-03T03:00:00Z")), "03/09/2026 00:00");
});

test("entrada ausente ou inválida não imprime lixo", () => {
	assert.equal(formatDateTimeInOperationTimezone(null), null);
	assert.equal(formatDateTimeInOperationTimezone(undefined), null);
	assert.equal(formatDateTimeInOperationTimezone("data qualquer"), null);
});

/**
 * O navegador manda o período já fechado no dia local. O servidor (UTC no Vercel) fazia
 * `dayjs(before).endOf("day")` e esticava o filtro até 20:59 do dia seguinte em São Paulo: na
 * Congelatte, cada dia filtrado sozinho trazia quase o dia seguinte inteiro (155 unidades somadas
 * dia a dia de um item que vendeu 79 nos três dias). Os asserts usam instantes UTC, então valem com
 * o processo em qualquer fuso — rode também com TZ=UTC.
 */
test("o fim do dia vindo do navegador continua no mesmo dia da operação", () => {
	// 07/12 23:59:59.999 em São Paulo.
	assert.equal(endOfOperationDay("2026-12-08T02:59:59.999Z").toISOString(), "2026-12-08T02:59:59.999Z");
	assert.equal(endOfOperationDay(new Date("2026-12-08T02:59:59.999Z")).toISOString(), "2026-12-08T02:59:59.999Z");
});

test("o início do dia vindo do navegador continua na meia-noite local", () => {
	assert.equal(startOfOperationDay("2026-12-07T03:00:00.000Z").toISOString(), "2026-12-07T03:00:00.000Z");
});

test("um instante da noite fecha o dia local, não o dia UTC", () => {
	// 07/12 22:00 em São Paulo já é 08/12 em UTC.
	assert.equal(startOfOperationDay("2026-12-08T01:00:00Z").toISOString(), "2026-12-07T03:00:00.000Z");
	assert.equal(endOfOperationDay("2026-12-08T01:00:00Z").toISOString(), "2026-12-08T02:59:59.999Z");
});

test("data sem hora é o dia do calendário da operação", () => {
	// "2026-12-07" é o dia 7 em São Paulo, não a meia-noite UTC (que ainda é dia 6 lá).
	assert.equal(startOfOperationDay("2026-12-07").toISOString(), "2026-12-07T03:00:00.000Z");
	assert.equal(endOfOperationDay("2026-12-07").toISOString(), "2026-12-08T02:59:59.999Z");
});
