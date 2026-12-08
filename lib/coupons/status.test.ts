import assert from "node:assert/strict";
import test from "node:test";
import { resolveCouponStatus } from "./status";

// 08/12/2026 é terça-feira; 15:00Z é meio-dia em São Paulo.
const tuesdayNoon = new Date("2026-12-08T15:00:00.000Z");
const base = { ativo: true, vigenciaInicio: null, vigenciaFim: null, condicaoCalendario: null };

test("inactive wins over every other state", () => {
	assert.equal(resolveCouponStatus({ ...base, ativo: false, vigenciaFim: "2026-01-01T00:00:00.000Z" }, tuesdayNoon).key, "INATIVO");
});

test("validity window decides expired and scheduled", () => {
	assert.equal(resolveCouponStatus({ ...base, vigenciaFim: "2026-12-08T14:59:00.000Z" }, tuesdayNoon).key, "EXPIRADO");
	assert.equal(resolveCouponStatus({ ...base, vigenciaInicio: "2026-12-09T03:00:00.000Z" }, tuesdayNoon).key, "AGENDADO");
});

test("calendar rules only matter while the coupon is valid", () => {
	const thursdaysOnly = [{ tipo: "SEMANAL" as const, diasSemana: ["QUINTA" as const] }];
	const tuesdaysOnly = [{ tipo: "SEMANAL" as const, diasSemana: ["TERCA" as const] }];
	assert.equal(resolveCouponStatus({ ...base, condicaoCalendario: thursdaysOnly }, tuesdayNoon).key, "FORA_DO_DIA");
	assert.equal(resolveCouponStatus({ ...base, condicaoCalendario: tuesdaysOnly }, tuesdayNoon).key, "ATIVO");
	assert.equal(
		resolveCouponStatus({ ...base, condicaoCalendario: thursdaysOnly, vigenciaFim: "2026-12-01T00:00:00.000Z" }, tuesdayNoon).key,
		"EXPIRADO",
	);
});
