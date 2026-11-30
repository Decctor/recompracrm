import assert from "node:assert/strict";
import test from "node:test";
import { CashbackProgramSchema } from "@/schemas/cashback-programs";

// O PUT do programa e o upsert do onboarding espalham o payload no UPDATE: um campo omitido precisa
// chegar como `undefined` (o Drizzle não o grava), nunca como 0 — senão zera o mínimo configurado.
test("resgateRegraValorMinimo omitted from the payload stays undefined, never defaults to 0", () => {
	const shape = CashbackProgramSchema.shape.resgateRegraValorMinimo;
	assert.equal(shape.parse(undefined), undefined);
	assert.equal(shape.parse(200), 200);
	assert.throws(() => shape.parse(-1));
});
