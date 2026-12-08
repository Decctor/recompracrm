import assert from "node:assert/strict";
import test from "node:test";
import { CouponSchema } from "@/schemas/coupons";
import {
	couponCalendarMatchesDay,
	describeCouponCalendar,
	formatCouponCalendarLabel,
	getCouponCalendarIssue,
	isCouponCalendarOpen,
	listNextCouponCalendarDays,
} from "./calendar";
import { getCouponAvailabilityIssue } from "./engine";

const mondayToWednesday = [{ tipo: "SEMANAL" as const, diasSemana: ["SEGUNDA" as const, "TERCA" as const, "QUARTA" as const] }];
const thirdThursday = [{ tipo: "MENSAL_ORDINAL" as const, ordinal: 3 as const, diaSemana: "QUINTA" as const }];

test("no rules means every day", () => {
	assert.equal(couponCalendarMatchesDay(null, "2026-12-10"), true);
	assert.equal(couponCalendarMatchesDay([], "2026-12-10"), true);
	assert.equal(describeCouponCalendar(null), null);
	assert.equal(getCouponCalendarIssue(null, new Date("2026-12-10T15:00:00.000Z")), null);
});

test("weekly rule matches only the chosen weekdays", () => {
	// 07/12/2026 é segunda-feira.
	assert.deepEqual(
		["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"].map((day) =>
			couponCalendarMatchesDay(mondayToWednesday, day),
		),
		[true, true, true, false, false, false, false],
	);
});

test("the day is the operation's local day, not the UTC day", () => {
	// 23h30 de quarta em São Paulo já é quinta em UTC.
	assert.equal(isCouponCalendarOpen(mondayToWednesday, new Date("2026-12-10T02:30:00.000Z")), true);
	// 00h30 de quinta em São Paulo.
	assert.equal(isCouponCalendarOpen(mondayToWednesday, new Date("2026-12-10T03:30:00.000Z")), false);
	// 21h30 de domingo em São Paulo já é segunda em UTC.
	assert.equal(isCouponCalendarOpen(mondayToWednesday, new Date("2026-12-14T00:30:00.000Z")), false);
});

test("nth weekday of the month counts occurrences from the first day", () => {
	assert.deepEqual(listNextCouponCalendarDays(thirdThursday, "2026-12-01", 3), ["2026-12-17", "2027-01-21", "2027-02-18"]);
	assert.equal(couponCalendarMatchesDay(thirdThursday, "2026-12-10"), false);
	assert.equal(couponCalendarMatchesDay(thirdThursday, "2026-12-24"), false);
});

test("last weekday of the month is the one with no other after it", () => {
	const lastThursday = [{ tipo: "MENSAL_ORDINAL" as const, ordinal: -1 as const, diaSemana: "QUINTA" as const }];
	// Dezembro/2026 tem cinco quintas (31 é a última); fevereiro/2027 tem quatro (25).
	assert.deepEqual(listNextCouponCalendarDays(lastThursday, "2026-12-01", 3), ["2026-12-31", "2027-01-28", "2027-02-25"]);
	const fourthThursday = [{ tipo: "MENSAL_ORDINAL" as const, ordinal: 4 as const, diaSemana: "QUINTA" as const }];
	assert.equal(couponCalendarMatchesDay(fourthThursday, "2026-12-24"), true);
	assert.equal(couponCalendarMatchesDay(fourthThursday, "2026-12-31"), false);
});

test("day-of-month rule is literal: day 31 skips shorter months", () => {
	const monthEnd = [{ tipo: "MENSAL_DIA" as const, diasMes: [31] }];
	assert.deepEqual(listNextCouponCalendarDays(monthEnd, "2027-01-01", 3), ["2027-01-31", "2027-03-31", "2027-05-31"]);
});

test("any rule is enough to open the day", () => {
	const calendar = [...thirdThursday, { tipo: "MENSAL_DIA" as const, diasMes: [10] }];
	assert.equal(couponCalendarMatchesDay(calendar, "2026-12-10"), true);
	assert.equal(couponCalendarMatchesDay(calendar, "2026-12-17"), true);
	assert.equal(couponCalendarMatchesDay(calendar, "2026-12-11"), false);
});

test("descriptions read naturally in Portuguese", () => {
	assert.equal(formatCouponCalendarLabel(mondayToWednesday), "Válido de segunda a quarta");
	assert.equal(describeCouponCalendar(thirdThursday), "na terceira quinta-feira do mês");
	assert.equal(describeCouponCalendar([{ tipo: "MENSAL_ORDINAL", ordinal: -1, diaSemana: "SABADO" }]), "no último sábado do mês");
	assert.equal(describeCouponCalendar([{ tipo: "SEMANAL", diasSemana: ["QUARTA", "SEGUNDA"] }]), "às segundas e quartas");
	assert.equal(describeCouponCalendar([{ tipo: "SEMANAL", diasSemana: ["DOMINGO", "SABADO"] }]), "aos sábados e domingos");
	assert.equal(describeCouponCalendar([{ tipo: "SEMANAL", diasSemana: ["SEXTA", "SABADO"] }]), "às sextas e aos sábados");
	assert.equal(describeCouponCalendar([{ tipo: "SEMANAL", diasSemana: ["SEXTA", "SABADO", "DOMINGO"] }]), "de sexta a domingo");
	assert.equal(describeCouponCalendar([{ tipo: "MENSAL_DIA", diasMes: [15, 1] }]), "nos dias 1 e 15 de cada mês");
	assert.equal(describeCouponCalendar([...mondayToWednesday, { tipo: "MENSAL_DIA", diasMes: [10] }]), "de segunda a quarta e no dia 10 de cada mês");
	assert.equal(
		describeCouponCalendar([{ tipo: "SEMANAL", diasSemana: ["SEGUNDA", "TERCA", "QUARTA", "QUINTA", "SEXTA", "SABADO", "DOMINGO"] }]),
		null,
	);
});

test("the engine refuses the coupon on a day outside its calendar", () => {
	const coupon = {
		ativo: true,
		escopo: "GLOBAL" as const,
		vigenciaInicio: null,
		vigenciaFim: null,
		condicaoCalendario: mondayToWednesday,
		limiteResgatesTotal: null,
		limiteResgatesPorCliente: null,
		resgatePermitirViaPos: true,
		resgatePermitirViaPontoInteracao: true,
		resgatePermitirViaLojaDigital: true,
	};
	assert.equal(getCouponAvailabilityIssue({ coupon, surface: "POS", now: new Date("2026-12-09T15:00:00.000Z") }), null);
	assert.equal(
		getCouponAvailabilityIssue({ coupon, surface: "LOJA_DIGITAL", now: new Date("2026-12-10T15:00:00.000Z") }),
		"Cupom válido somente de segunda a quarta.",
	);
});

test("the schema stores an empty calendar as null and rejects malformed rules", () => {
	const base = { titulo: "Cupom", codigo: "x", beneficioTipo: "DESCONTO_FIXO", beneficioValor: 5 };
	assert.equal(CouponSchema.parse({ ...base, condicaoCalendario: [] }).condicaoCalendario, null);
	assert.deepEqual(CouponSchema.parse({ ...base, condicaoCalendario: thirdThursday }).condicaoCalendario, thirdThursday);
	assert.equal(CouponSchema.safeParse({ ...base, condicaoCalendario: [{ tipo: "SEMANAL", diasSemana: [] }] }).success, false);
	assert.equal(CouponSchema.safeParse({ ...base, condicaoCalendario: [{ tipo: "MENSAL_DIA", diasMes: [32] }] }).success, false);
	assert.equal(CouponSchema.safeParse({ ...base, condicaoCalendario: [{ tipo: "MENSAL_ORDINAL", ordinal: 5, diaSemana: "QUINTA" }] }).success, false);
});
