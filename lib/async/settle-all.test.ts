import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { settleAllInSequence } from "./settle-all";

describe("settleAllInSequence", () => {
	it("roda as etapas uma de cada vez, na ordem, e devolve os valores", async () => {
		const events: string[] = [];
		let running = 0;
		let maxRunning = 0;
		const step = (name: string, value: number) => async () => {
			running += 1;
			maxRunning = Math.max(maxRunning, running);
			events.push(`start:${name}`);
			await new Promise((resolve) => setTimeout(resolve, 5));
			events.push(`end:${name}`);
			running -= 1;
			return value;
		};
		const values = await settleAllInSequence([step("a", 1), step("b", 2), step("c", 3)]);
		assert.deepEqual(values, [1, 2, 3]);
		assert.equal(maxRunning, 1);
		assert.deepEqual(events, ["start:a", "end:a", "start:b", "end:b", "start:c", "end:c"]);
	});

	it("roda todas mesmo com falha e relança a primeira", async () => {
		const ran: string[] = [];
		const first = new Error("primeira");
		await assert.rejects(
			settleAllInSequence([
				async () => {
					ran.push("a");
					throw first;
				},
				async () => {
					ran.push("b");
					throw new Error("segunda");
				},
				async () => {
					ran.push("c");
				},
			]),
			(error) => error === first,
		);
		assert.deepEqual(ran, ["a", "b", "c"]);
	});
});
