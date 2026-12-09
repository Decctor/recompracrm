import assert from "node:assert/strict";
import test from "node:test";
import { firstAnswer, withDeadline } from "./hedge";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Resolves after `ms`, or rejects when its race abandons it. */
function source<T>(ms: number, value: T, log?: { aborted: boolean }) {
	return (signal: AbortSignal) =>
		new Promise<T>((resolve, reject) => {
			const timer = setTimeout(() => resolve(value), ms);
			signal.addEventListener("abort", () => {
				clearTimeout(timer);
				if (log) log.aborted = true;
				reject(new Error("abandoned"));
			});
		});
}
const isEmpty = (places: string[]) => places.length === 0;

test("the first answer with content wins and the slow source is abandoned", async () => {
	const slow = { aborted: false };
	const started: string[] = [];
	const result = await firstAnswer<string[]>(
		[
			{ startAfterMs: 0, run: (signal) => (started.push("litescrape"), source(500, ["lento"], slow)(signal)) },
			{ startAfterMs: 0, run: (signal) => (started.push("anyapi"), source(5, ["TREZZ"])(signal)) },
			{ startAfterMs: 100, run: (signal) => (started.push("serpapi"), source(5, ["caro"])(signal)) },
		],
		{ isEmpty },
	);
	assert.deepEqual(result, ["TREZZ"]);
	assert.equal(slow.aborted, true);
	await sleep(150);
	assert.deepEqual(started, ["litescrape", "anyapi"], "the paid backup never starts once there is an answer");
});

test("a failure only brings the backup forward when nothing else is running", async () => {
	const started: string[] = [];
	const at = Date.now();
	const result = await firstAnswer<string[]>(
		[
			{ startAfterMs: 0, run: async () => (started.push("litescrape"), await sleep(80), ["lento mas certo"]) },
			{ startAfterMs: 0, run: async () => (started.push("anyapi"), Promise.reject(new Error("400"))) },
			{ startAfterMs: 200, run: async () => (started.push("serpapi"), ["caro"]) },
		],
		{ isEmpty },
	);
	// AnyAPI failed at once, but Litescrape was still running: SerpApi waited for its turn and never ran.
	assert.deepEqual(result, ["lento mas certo"]);
	assert.deepEqual(started, ["litescrape", "anyapi"]);
	assert.ok(Date.now() - at < 200);

	// With every cheap source down, the backup starts right away instead of waiting for its time.
	const early = Date.now();
	const rescued = await firstAnswer<string[]>(
		[
			{ startAfterMs: 0, run: async () => Promise.reject(new Error("504")) },
			{ startAfterMs: 0, run: async () => Promise.reject(new Error("400")) },
			{ startAfterMs: 5_000, run: async () => ["TREZZ"] },
		],
		{ isEmpty },
	);
	assert.deepEqual(rescued, ["TREZZ"]);
	assert.ok(Date.now() - early < 1_000);
});

test("two empty answers mean 'not on Maps' without paying for the backup", async () => {
	let backup = false;
	const result = await firstAnswer<string[]>(
		[
			{ startAfterMs: 0, run: async () => [] },
			{ startAfterMs: 0, run: async () => (await sleep(10), []) },
			{ startAfterMs: 50, run: async () => ((backup = true), ["caro"]) },
		],
		{ isEmpty },
	);
	assert.deepEqual(result, []);
	await sleep(80);
	assert.equal(backup, false);

	// One empty answer is not enough while the other source can still find the place.
	const found = await firstAnswer<string[]>(
		[
			{ startAfterMs: 0, run: async () => [] },
			{ startAfterMs: 0, run: async () => (await sleep(20), ["TREZZ"]) },
		],
		{ isEmpty },
	);
	assert.deepEqual(found, ["TREZZ"]);
});

test("every source failing rejects with the first error; a lone empty answer still counts", async () => {
	await assert.rejects(
		firstAnswer<string[]>(
			[
				{ startAfterMs: 0, run: async () => Promise.reject(new Error("primeiro")) },
				{ startAfterMs: 0, run: async () => (await sleep(5), Promise.reject(new Error("segundo"))) },
			],
			{ isEmpty },
		),
		/primeiro/,
	);
	const empty = await firstAnswer<string[]>(
		[
			{ startAfterMs: 0, run: async () => Promise.reject(new Error("504")) },
			{ startAfterMs: 0, run: async () => [] },
		],
		{ isEmpty },
	);
	assert.deepEqual(empty, []);
});

test("withDeadline gives up on a slow promise without leaking its failure", async () => {
	assert.equal(
		await withDeadline(
			sleep(200).then(() => "tarde"),
			20,
		),
		null,
	);
	assert.equal(await withDeadline(Promise.resolve("já"), 20), "já");
	assert.equal(await withDeadline(Promise.reject(new Error("falhou")), 20), null);
});
