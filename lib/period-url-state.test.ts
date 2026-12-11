import assert from "node:assert/strict";
import { test } from "node:test";
import dayjs from "dayjs";
import {
	resolveClearableMonthPeriod,
	resolveDefaultMonthPeriod,
	resolveMonthPeriod,
	toClearableMonthPeriodUrlPatch,
	toMonthPeriodUrlPatch,
} from "./period-url-state";

test("sem período na URL, o padrão é o mês corrente inteiro", () => {
	const period = resolveDefaultMonthPeriod("2026-12-11");
	assert.equal(dayjs(period.periodAfter).format("YYYY-MM-DD HH:mm"), "2026-12-01 00:00");
	assert.equal(dayjs(period.periodBefore).format("YYYY-MM-DD HH:mm:ss"), "2026-12-31 23:59:59");
});

test("o período da URL vence o padrão", () => {
	const periodAfter = new Date("2026-11-01T03:00:00.000Z");
	const periodBefore = new Date("2026-11-16T02:59:59.999Z");
	assert.deepEqual(resolveMonthPeriod({ periodAfter, periodBefore }, "2026-12-11"), { periodAfter, periodBefore });
});

test("o último dia escolhido no calendário entra inteiro", () => {
	// O calendário devolve a meia-noite do último dia; sem fechar o dia, o dia 15 sumia.
	const patch = toMonthPeriodUrlPatch({ after: dayjs("2026-12-01").toDate(), before: dayjs("2026-12-15").toDate() });
	assert.equal(dayjs(patch.periodAfter).format("YYYY-MM-DD HH:mm:ss.SSS"), "2026-12-01 00:00:00.000");
	assert.equal(dayjs(patch.periodBefore).format("YYYY-MM-DD HH:mm:ss.SSS"), "2026-12-15 23:59:59.999");
});

test("o primeiro clique do calendário só troca o início", () => {
	assert.deepEqual(Object.keys(toMonthPeriodUrlPatch({ after: dayjs("2026-12-01").toDate() })), ["periodAfter"]);
});

test("período limpável: sem nada na URL, o mês corrente", () => {
	const period = resolveClearableMonthPeriod({ periodAfter: null, periodBefore: null, allTime: null }, "2026-12-11");
	assert.equal(dayjs(period.periodAfter).format("YYYY-MM-DD"), "2026-12-01");
	assert.equal(dayjs(period.periodBefore).format("YYYY-MM-DD"), "2026-12-31");
});

test("período limpável: limpar vira todo o histórico, não o mês", () => {
	const patch = toClearableMonthPeriodUrlPatch(null);
	assert.deepEqual(patch, { periodAfter: null, periodBefore: null, allTime: true });
	assert.deepEqual(resolveClearableMonthPeriod({ periodAfter: null, periodBefore: null, allTime: true }, "2026-12-11"), {
		periodAfter: null,
		periodBefore: null,
	});
});

test("período limpável: escolher datas desfaz o todo o histórico", () => {
	const patch = toClearableMonthPeriodUrlPatch({ after: dayjs("2026-11-01").toDate(), before: dayjs("2026-11-10").toDate() });
	assert.equal(patch.allTime, null);
	assert.equal(dayjs(patch.periodBefore).format("YYYY-MM-DD HH:mm:ss"), "2026-11-10 23:59:59");
});
