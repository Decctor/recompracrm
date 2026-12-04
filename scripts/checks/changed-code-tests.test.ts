import assert from "node:assert/strict";
import test from "node:test";
import { optOutsFrom, untestedModules } from "./changed-code-tests";

test("logic changed in a module without a changed test in that module is reported", () => {
	const missing = untestedModules(
		[
			"lib/cashback/accumulation.ts",
			"lib/cashback/reverse-sale-cashback.ts",
			"lib/data-connectors/bling/mappers.ts",
			"lib/data-connectors/bling/mappers.test.ts",
		],
		[],
	);
	assert.deepEqual([...missing.keys()], ["lib/cashback"]);
	assert.deepEqual(missing.get("lib/cashback"), ["lib/cashback/accumulation.ts", "lib/cashback/reverse-sale-cashback.ts"]);
});

test("a test anywhere in the module, types-only changes and code outside lib/ pass", () => {
	assert.equal(untestedModules(["lib/whatsapp/connection-health.ts", "lib/whatsapp/connection-health-policy.test.ts"], []).size, 0);
	assert.equal(untestedModules(["lib/data-collecting-v2/types.ts", "app/api/foo/route.ts", "components/X.tsx"], []).size, 0);
});

test("a No-Test trailer opts one module out", () => {
	const optOuts = optOutsFrom("refactor: rename\n\nNo-Test: lib/cashback — rename only\n");
	assert.deepEqual(optOuts, ["lib/cashback"]);
	assert.equal(untestedModules(["lib/cashback/accumulation.ts"], optOuts).size, 0);
	assert.equal(untestedModules(["lib/coupons/engine.ts"], optOuts).size, 1);
});
