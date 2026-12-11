import assert from "node:assert/strict";
import { test } from "node:test";
import dayjs from "dayjs";
import { resolveDefaultFinancePeriod, resolveFinancePeriod, toFinancePeriodUrlPatch } from "./url-state";

test("sem período na URL, o padrão é o mês corrente inteiro", () => {
	const period = resolveDefaultFinancePeriod("2026-12-11");
	assert.equal(dayjs(period.periodAfter).format("YYYY-MM-DD HH:mm"), "2026-12-01 00:00");
	assert.equal(dayjs(period.periodBefore).format("YYYY-MM-DD HH:mm:ss"), "2026-12-31 23:59:59");
});

test("o período da URL vence o padrão", () => {
	const periodAfter = new Date("2026-11-01T03:00:00.000Z");
	const periodBefore = new Date("2026-11-16T02:59:59.999Z");
	assert.deepEqual(resolveFinancePeriod({ periodAfter, periodBefore }, "2026-12-11"), { periodAfter, periodBefore });
});

test("o último dia escolhido no calendário entra inteiro", () => {
	// O calendário devolve a meia-noite do último dia; sem fechar o dia, o dia 15 sumia.
	const patch = toFinancePeriodUrlPatch({ after: dayjs("2026-12-01").toDate(), before: dayjs("2026-12-15").toDate() });
	assert.equal(dayjs(patch.periodAfter).format("YYYY-MM-DD HH:mm:ss.SSS"), "2026-12-01 00:00:00.000");
	assert.equal(dayjs(patch.periodBefore).format("YYYY-MM-DD HH:mm:ss.SSS"), "2026-12-15 23:59:59.999");
});

test("o primeiro clique do calendário só troca o início", () => {
	assert.deepEqual(Object.keys(toFinancePeriodUrlPatch({ after: dayjs("2026-12-01").toDate() })), ["periodAfter"]);
});
