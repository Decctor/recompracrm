import assert from "node:assert/strict";
import test from "node:test";
import dayjs from "dayjs";
import { OPERATION_TIMEZONE } from "@/lib/operation-timezone";
import { DEFAULT_PERIOD_DAYS, resolvePeriod } from "./period";

/** Lê o instante no calendário da operação: o teste não pode depender do fuso da máquina. */
const local = (date: Date) => dayjs(date).tz(OPERATION_TIMEZONE);

test("sem período, usa a janela padrão terminando hoje", () => {
	// O default precisa ser o mesmo em todo cliente: sem isso, Claude e ChatGPT respondem
	// faturamentos diferentes para a mesma pergunta.
	const period = resolvePeriod(null);
	assert.equal(dayjs(period.before).diff(dayjs(period.after), "days"), DEFAULT_PERIOD_DAYS);
});

test("fim fecha no último instante do dia", () => {
	// "até 31/03" quer dizer o dia 31 inteiro; cortar em 00:00 perderia um dia de vendas calado.
	const period = resolvePeriod({ inicio: "2026-03-01", fim: "2026-03-31" });
	assert.equal(local(period.before).hour(), 23);
	assert.equal(local(period.before).minute(), 59);
	assert.equal(local(period.after).hour(), 0);
});

test("datas sem hora são dias de São Paulo, não meia-noite UTC", () => {
	// No Vercel (UTC), "31/03" virava 31/03 00:00 UTC — 30/03 21h em São Paulo — e o período
	// inteiro escorregava três horas para trás.
	const period = resolvePeriod({ inicio: "2026-03-01", fim: "2026-03-31" });
	assert.equal(period.after.toISOString(), "2026-03-01T03:00:00.000Z");
	assert.equal(period.before.toISOString(), "2026-04-01T02:59:59.999Z");
});

test("intervalo invertido é normalizado em vez de devolver zero venda", () => {
	const period = resolvePeriod({ inicio: "2026-03-31", fim: "2026-03-01" });
	assert.ok(dayjs(period.after).isBefore(dayjs(period.before)));
	assert.equal(local(period.after).date(), 1);
	assert.equal(local(period.before).date(), 31);
});

test("data inválida cai no default em vez de propagar Invalid Date", () => {
	const period = resolvePeriod({ inicio: "mês passado", fim: null });
	assert.ok(dayjs(period.after).isValid());
	assert.equal(dayjs(period.before).diff(dayjs(period.after), "days"), DEFAULT_PERIOD_DAYS);
});

test("só o início informado estende o período até hoje", () => {
	const period = resolvePeriod({ inicio: "2026-01-01", fim: null });
	assert.equal(local(period.after).year(), 2026);
	assert.equal(local(period.before).format("YYYY-MM-DD"), dayjs().tz(OPERATION_TIMEZONE).format("YYYY-MM-DD"));
});
