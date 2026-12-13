import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPoolerCapacityError, retryOnPoolerCapacity } from "./pooler-capacity";

function drizzleWrapped(cause: unknown) {
	return new Error('Failed query: select "id" from "x" limit $1\nparams: 1', { cause });
}

describe("isPoolerCapacityError", () => {
	it("reconhece o EMAXCONN do Supavisor embrulhado pelo Drizzle", () => {
		const driverError = Object.assign(new Error("(EMAXCONN) max client connections reached, limit: 200"), { code: "XX000" });
		assert.equal(isPoolerCapacityError(drizzleWrapped(driverError)), true);
	});

	it("reconhece too_many_connections do Postgres pelo SQLSTATE", () => {
		const driverError = Object.assign(new Error("sorry"), { code: "53300" });
		assert.equal(isPoolerCapacityError(drizzleWrapped(driverError)), true);
	});

	it("não confunde outros erros de query", () => {
		const driverError = Object.assign(new Error('duplicate key value violates unique constraint "x"'), { code: "23505" });
		assert.equal(isPoolerCapacityError(drizzleWrapped(driverError)), false);
		assert.equal(isPoolerCapacityError(new Error("Request failed with status code 400")), false);
		assert.equal(isPoolerCapacityError(null), false);
		assert.equal(isPoolerCapacityError(undefined), false);
	});
});

describe("retryOnPoolerCapacity", () => {
	const capacityError = drizzleWrapped(new Error("(EMAXCONN) max client connections reached, limit: 200"));

	it("repete enquanto o pooler recusa e devolve o resultado", async () => {
		let calls = 0;
		const sleeps: number[] = [];
		const result = await retryOnPoolerCapacity(
			async () => {
				calls += 1;
				if (calls < 3) throw capacityError;
				return "ok";
			},
			{ delaysMs: [100, 200, 400], sleep: async (ms) => void sleeps.push(ms), random: () => 0.5 },
		);
		assert.equal(result, "ok");
		assert.equal(calls, 3);
		assert.deepEqual(sleeps, [100, 200]);
	});

	it("desiste depois do último atraso e propaga o erro original", async () => {
		let calls = 0;
		await assert.rejects(
			retryOnPoolerCapacity(
				async () => {
					calls += 1;
					throw capacityError;
				},
				{ delaysMs: [10, 20], sleep: async () => {} },
			),
			(error) => error === capacityError,
		);
		assert.equal(calls, 3);
	});

	it("não repete erros que não são de capacidade", async () => {
		let calls = 0;
		const other = new Error("violação de regra");
		await assert.rejects(
			retryOnPoolerCapacity(
				async () => {
					calls += 1;
					throw other;
				},
				{ delaysMs: [10, 20], sleep: async () => {} },
			),
			(error) => error === other,
		);
		assert.equal(calls, 1);
	});

	it("aplica jitter de ±50% sobre o atraso base", async () => {
		const sleeps: number[] = [];
		let calls = 0;
		const randoms = [0, 0.999];
		await retryOnPoolerCapacity(
			async () => {
				calls += 1;
				if (calls < 3) throw capacityError;
			},
			{ delaysMs: [1000, 1000], sleep: async (ms) => void sleeps.push(ms), random: () => randoms.shift() ?? 0 },
		);
		assert.deepEqual(sleeps, [500, 1499]);
	});
});
