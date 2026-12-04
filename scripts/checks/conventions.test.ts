import assert from "node:assert/strict";
import test from "node:test";
import { classNameStrings, compareWithBaseline, importSpecifiers, packageNameOf, RULES, type TRuleContext } from "./conventions";

function context(files: Record<string, string>): TRuleContext {
	return {
		files: Object.keys(files),
		read: (file) => {
			if (!(file in files)) throw new Error(`missing fixture ${file}`);
			return files[file];
		},
		exists: (file) => file in files,
	};
}

function run(ruleId: string, files: Record<string, string>) {
	const rule = RULES.find((candidate) => candidate.id === ruleId);
	assert.ok(rule, `rule ${ruleId}`);
	return rule.check(context(files)).map((violation) => violation.file);
}

const PACKAGE_JSON = JSON.stringify({ dependencies: { react: "19", zod: "3" }, devDependencies: { tsx: "4" } });

test("parses import specifiers but ignores the ones in comments", () => {
	const source = `/** @type {import('postcss-load-config').Config} */\n// import x from "nope";\nimport a from "react";\nimport type { B } from "zod";\nconst c = await import("@scope/pkg/sub");\nexport * from "./local";`;
	assert.deepEqual(
		importSpecifiers(source).map(({ specifier, typeOnly }) => [specifier, typeOnly]),
		[
			["react", false],
			["zod", true],
			["@scope/pkg/sub", false],
			["./local", false],
		],
	);
	assert.equal(packageNameOf("@scope/pkg/sub"), "@scope/pkg");
	assert.equal(packageNameOf("d3-ease"), "d3-ease");
	assert.equal(packageNameOf("@/lib/x"), null);
	assert.equal(packageNameOf("node:fs"), null);
});

test("declared-dependencies flags hoisted transitive imports only", () => {
	assert.deepEqual(
		run("declared-dependencies", {
			"package.json": PACKAGE_JSON,
			"lib/ok.ts": `import { z } from "zod";\nimport fs from "fs";\nimport x from "@/lib/x";`,
			"lib/bad.ts": `import { easeCubic } from "d3-ease";`,
		}),
		["lib/bad.ts"],
	);
});

test("npm-only flags any foreign lockfile", () => {
	assert.deepEqual(run("npm-only", { "package-lock.json": "{}", "pnpm-lock.yaml": "" }), ["pnpm-lock.yaml"]);
	assert.deepEqual(run("npm-only", { "package-lock.json": "{}" }), []);
});

test("app-route-handler requires appApiHandler and rejects pages-router APIs", () => {
	const good = `import { appApiHandler } from "@/lib/app-api";\nexport const GET = appApiHandler({ GET: getFoosRoute });`;
	const legacy = `import { apiHandler } from "@/lib/api";\nimport { appApiHandler } from "@/lib/app-api";`;
	assert.deepEqual(run("app-route-handler", { "app/api/foos/route.ts": good }), []);
	assert.deepEqual(run("app-route-handler", { "app/api/foos/route.ts": "export async function GET() {}" }), ["app/api/foos/route.ts"]);
	assert.deepEqual(run("app-route-handler", { "app/api/foos/route.ts": legacy }), ["app/api/foos/route.ts"]);
});

test("mutations-are-plain and no-pages-api-imports", () => {
	assert.deepEqual(run("mutations-are-plain", { "lib/mutations/foo.ts": `import { useMutation } from "@tanstack/react-query";` }), [
		"lib/mutations/foo.ts",
	]);
	assert.deepEqual(run("mutations-are-plain", { "lib/mutations/foo.ts": `import axios from "axios";` }), []);
	assert.deepEqual(run("no-pages-api-imports", { "lib/queries/foo.ts": `import type { T } from "@/pages/api/foo";` }), ["lib/queries/foo.ts"]);
});

test("drizzle rules: newTable, enum location, barrel", () => {
	assert.deepEqual(run("drizzle-new-table", { "services/drizzle/schema/foo.ts": `export const foo = pgTable("foo", {});` }), [
		"services/drizzle/schema/foo.ts",
	]);
	assert.deepEqual(run("pg-enum-location", { "services/drizzle/schema/foo.ts": `export const e = pgEnum("e", ["A"]);` }), [
		"services/drizzle/schema/foo.ts",
	]);
	assert.deepEqual(
		run("schema-barrel", {
			"services/drizzle/schema/index.ts": `export * from "./foo";`,
			"services/drizzle/schema/foo.ts": "",
			"services/drizzle/schema/bar.ts": "",
		}),
		["services/drizzle/schema/bar.ts"],
	);
});

test("zod rules count inline enums and primitives without messages", () => {
	const schema = `const A = z.object({ s: z.string({ required_error: "a", invalid_type_error: "b" }), n: z.number(), k: z.enum(["A", "B"]) });`;
	assert.deepEqual(run("zod-enum-location", { "schemas/foo.ts": schema, "schemas/enums.ts": `z.enum(["A"])` }), ["schemas/foo.ts"]);
	assert.deepEqual(run("zod-error-messages", { "schemas/foo.ts": schema }), ["schemas/foo.ts"]);
	assert.deepEqual(run("zod-error-messages", { "schemas/foo.ts": `z.string({ required_error: "a", invalid_type_error: "b" })` }), []);
});

test("brand-logo-import and stripe-client", () => {
	assert.deepEqual(run("brand-logo-import", { "components/Header.tsx": `import logo from "@/utils/svgs/logos/icon-black.svg";` }), [
		"components/Header.tsx",
	]);
	assert.deepEqual(run("brand-logo-import", { "components/Brand/BrandLogo.tsx": `import logo from "@/utils/svgs/logos/icon-black.svg";` }), []);
	assert.deepEqual(run("stripe-client", { "lib/billing.ts": `const s = new Stripe(key);` }), ["lib/billing.ts"]);
	assert.deepEqual(run("stripe-client", { "services/stripe/index.ts": `export const stripe = new Stripe(key);` }), ["services/stripe/index.ts"]);
});

test("hub rules: base grid column and today from a hook", () => {
	assert.deepEqual(classNameStrings(`<div className={cn("grid gap-2 sm:grid-cols-2", x)} />`), ["grid gap-2 sm:grid-cols-2"]);
	assert.deepEqual(run("hub-grid-base-column", { "app/dashboard/_hub/a.tsx": `<div className="grid gap-2 sm:grid-cols-2" />` }), [
		"app/dashboard/_hub/a.tsx",
	]);
	assert.deepEqual(run("hub-grid-base-column", { "app/dashboard/_hub/a.tsx": `<div className="grid grid-cols-1 sm:grid-cols-2" />` }), []);
	assert.deepEqual(run("hub-today-from-hook", { "app/dashboard/_hub/a.tsx": `const TODAY = new Date();\nexport function A() {}` }), [
		"app/dashboard/_hub/a.tsx",
	]);
	assert.deepEqual(run("hub-today-from-hook", { "app/dashboard/_hub/a.tsx": `export function A() { const now = new Date(); }` }), []);
});

test("help-guides-menu-placement, internal modals and state hook names", () => {
	assert.deepEqual(run("help-guides-menu-placement", { "app/x/page.tsx": `<ActionToolbar>\n<HelpGuidesMenu guides={g} />\n</ActionToolbar>` }), [
		"app/x/page.tsx",
	]);
	assert.deepEqual(run("help-guides-menu-placement", { "app/x/page.tsx": `<ActionToolbar></ActionToolbar>\n<HelpGuidesMenu />` }), []);
	assert.deepEqual(
		run("internal-modals-admin-only", {
			"app/dashboard/x.tsx": `import { NewFoo } from "@/components/Modals/Internal/Foo/NewFoo";`,
			"app/(admin)/admin-dashboard/x.tsx": `import { NewFoo } from "@/components/Modals/Internal/Foo/NewFoo";`,
		}),
		["app/dashboard/x.tsx"],
	);
	assert.deepEqual(run("state-hook-naming", { "state-hooks/use-internal-foo-state.tsx": "", "state-hooks/use-foo.tsx": "" }), [
		"state-hooks/use-foo.tsx",
	]);
	assert.deepEqual(run("route-type-names", { "app/api/x/route.ts": `export type GetFooInput = {};\nexport type TGetFooOutput = {};` }), [
		"app/api/x/route.ts",
	]);
});

test("baseline is a ratchet: new violations fail, fixed ones must be pruned", () => {
	const rule = RULES.find((candidate) => candidate.id === "zod-enum-location");
	assert.ok(rule);
	const violations = [
		{ rule: rule.id, file: "schemas/a.ts" },
		{ rule: rule.id, file: "schemas/a.ts" },
		{ rule: rule.id, file: "schemas/b.ts" },
	];
	const result = compareWithBaseline([rule], violations, { [rule.id]: { "schemas/a.ts": 1, "schemas/c.ts": 2 } });
	assert.deepEqual(
		result.added.map((item) => [item.file, item.found, item.allowed]),
		[
			["schemas/a.ts", 2, 1],
			["schemas/b.ts", 1, 0],
		],
	);
	assert.deepEqual(
		result.stale.map((item) => [item.file, item.found]),
		[["schemas/c.ts", 0]],
	);
});
