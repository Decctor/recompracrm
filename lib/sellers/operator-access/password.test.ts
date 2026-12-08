import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { drawOperatorPassword, isWeakOperatorPassword, resolveOperatorPasswordWeakness } from "./password";

describe("operator password strength", () => {
	it("accepts a random-looking 5-digit password", () => {
		assert.equal(resolveOperatorPasswordWeakness("48213"), null);
		assert.equal(resolveOperatorPasswordWeakness("01029"), null);
		assert.equal(resolveOperatorPasswordWeakness(" 90817 "), null);
	});

	it("rejects anything that is not 5 digits, including the old 0000 default", () => {
		assert.equal(resolveOperatorPasswordWeakness("0000"), "FORMATO");
		assert.equal(resolveOperatorPasswordWeakness(""), "FORMATO");
		assert.equal(resolveOperatorPasswordWeakness("123456"), "FORMATO");
		assert.equal(resolveOperatorPasswordWeakness("12a45"), "FORMATO");
	});

	it("rejects the invite sequence (below 01000)", () => {
		assert.equal(resolveOperatorPasswordWeakness("00001"), "SEQUENCIA_CADASTRO");
		assert.equal(resolveOperatorPasswordWeakness("00042"), "SEQUENCIA_CADASTRO");
		assert.equal(resolveOperatorPasswordWeakness("00999"), "SEQUENCIA_CADASTRO");
		assert.equal(resolveOperatorPasswordWeakness("00000"), "SEQUENCIA_CADASTRO");
	});

	it("rejects repeated digits and ascending/descending runs", () => {
		assert.equal(resolveOperatorPasswordWeakness("11111"), "REPETIDA");
		assert.equal(resolveOperatorPasswordWeakness("99999"), "REPETIDA");
		assert.equal(resolveOperatorPasswordWeakness("12345"), "ESCADA");
		assert.equal(resolveOperatorPasswordWeakness("56789"), "ESCADA");
		assert.equal(resolveOperatorPasswordWeakness("98765"), "ESCADA");
		assert.equal(resolveOperatorPasswordWeakness("43210"), "ESCADA");
	});
});

describe("operator password draw", () => {
	const sequence = (values: number[]) => {
		let index = 0;
		return (min: number, max: number) => {
			const value = values[index++ % values.length];
			assert.ok(value >= min && value < max, `${value} fora de [${min}, ${max})`);
			return value;
		};
	};

	it("pads to 5 digits and never draws below 01000", () => {
		assert.equal(drawOperatorPassword({ taken: new Set(), randomInt: sequence([1029]) }), "01029");
	});

	it("skips weak and taken candidates", () => {
		const password = drawOperatorPassword({ taken: new Set(["48213"]), randomInt: sequence([11111, 12345, 48213, 70512]) });
		assert.equal(password, "70512");
		assert.equal(isWeakOperatorPassword(password), false);
	});

	it("gives up instead of looping forever", () => {
		assert.throws(() => drawOperatorPassword({ taken: new Set(["48213"]), randomInt: sequence([48213]), maxAttempts: 5 }));
	});

	it("draws strong passwords with the real generator", async () => {
		const { randomInt } = await import("node:crypto");
		const taken = new Set<string>();
		for (let i = 0; i < 500; i++) {
			const password = drawOperatorPassword({ taken, randomInt });
			assert.equal(isWeakOperatorPassword(password), false);
			assert.equal(taken.has(password), false);
			taken.add(password);
		}
	});
});
