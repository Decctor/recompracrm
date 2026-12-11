import assert from "node:assert/strict";
import test from "node:test";
import dayjs from "dayjs";
import { resolveStatsPeriod, toStatsPeriodUrlPatch } from "./stats-period-url-state";

test("sem período na URL, o padrão é o mês inteiro do dia de referência", () => {
	const period = resolveStatsPeriod({ startDate: null, endDate: null }, dayjs("2026-12-11").toDate());
	assert.equal(dayjs(period.startDate).format("YYYY-MM-DD HH:mm"), "2026-12-01 00:00");
	assert.equal(dayjs(period.endDate).format("YYYY-MM-DD HH:mm"), "2026-12-31 23:59");
});

test("período só pela metade na URL cai no padrão em vez de virar um intervalo aberto", () => {
	const period = resolveStatsPeriod({ startDate: dayjs("2026-11-05").toDate(), endDate: null }, dayjs("2026-12-11").toDate());
	assert.equal(dayjs(period.startDate).format("YYYY-MM-DD"), "2026-12-01");
});

test("o último dia escolhido no calendário entra inteiro", () => {
	const patch = toStatsPeriodUrlPatch({ startDate: dayjs("2026-12-01").toDate(), endDate: dayjs("2026-12-15").toDate() });
	assert.equal(dayjs(patch.startDate).format("YYYY-MM-DD HH:mm:ss.SSS"), "2026-12-01 00:00:00.000");
	assert.equal(dayjs(patch.endDate).format("YYYY-MM-DD HH:mm:ss.SSS"), "2026-12-15 23:59:59.999");
});
