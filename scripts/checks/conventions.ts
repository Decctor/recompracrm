// Repository conventions as code. Each rule replaces a paragraph that used to live in CLAUDE.md or
// AGENTS.md: the `why` is printed only when the rule fails, which is when it is worth reading.
//
// Pre-existing violations live in `conventions-baseline.json` (a ratchet). A new violation fails;
// a baseline entry that no longer violates also fails, so the baseline only shrinks. Run
// `npm run check:conventions -- --prune-baseline` after fixing one. Adding an entry is a reviewed,
// hand-written change to the JSON, never a flag.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";

export type TViolation = { rule: string; file: string; detail?: string };
export type TRuleContext = { files: string[]; read: (file: string) => string; exists: (file: string) => boolean };
export type TRule = {
	id: string;
	why: string;
	/** "file": the baseline lists files. "count": the baseline caps occurrences per file. */
	baseline: "file" | "count";
	check: (context: TRuleContext) => TViolation[];
};

const SOURCE_EXTENSIONS = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const IGNORED_DIRECTORIES = /^(node_modules|\.next|\.agents|\.claude|\.cursor|\.impeccable|public|drizzle|scripts\/checks)\//;

function sourceFiles(context: TRuleContext) {
	return context.files.filter((file) => SOURCE_EXTENSIONS.test(file) && !IGNORED_DIRECTORIES.test(file));
}

/** Import/export/require/dynamic-import specifiers, with their line numbers. */
export function importSpecifiers(rawSource: string) {
	// Block comments and whole-line comments hold JSDoc `import("x")` types and examples, not imports.
	const source = rawSource.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " ")).replace(/^\s*\/\/.*$/gm, "");
	const result: { specifier: string; line: number; typeOnly: boolean }[] = [];
	const pattern =
		/(?:^|[\s;])(?:import|export)\s+(type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"']+)["']|(?:require|import)\(\s*["']([^"']+)["']\s*\)/g;
	for (const match of source.matchAll(pattern)) {
		const specifier = match[2] ?? match[3];
		if (!specifier) continue;
		const line = source.slice(0, match.index).split("\n").length;
		result.push({ specifier, line, typeOnly: Boolean(match[1]) });
	}
	return result;
}

export function packageNameOf(specifier: string) {
	if (specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("@/")) return null;
	if (specifier.startsWith("node:")) return null;
	const parts = specifier.split("/");
	return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/** Class strings in a file: className="...", className={cn("...", "...")}, and template literals. */
export function classNameStrings(source: string) {
	const result: string[] = [];
	for (const match of source.matchAll(/className=(?:"([^"]*)"|\{([\s\S]*?)\}\s*(?:\/?>|\w+=))/g)) {
		if (match[1] !== undefined) result.push(match[1]);
		else for (const literal of match[2].matchAll(/["'`]([^"'`]*)["'`]/g)) result.push(literal[1]);
	}
	return result;
}

/** Text between an opening JSX tag and its matching close, for each occurrence. */
export function jsxElementBodies(source: string, tag: string) {
	const bodies: string[] = [];
	const open = new RegExp(`<${tag}[\\s>]`, "g");
	for (const match of source.matchAll(open)) {
		const start = match.index ?? 0;
		const end = source.indexOf(`</${tag}>`, start);
		if (end > start) bodies.push(source.slice(start, end));
	}
	return bodies;
}

function zodCallsMissingMessages(source: string) {
	let missing = 0;
	const pattern = /\bz\.(string|number|boolean|date|bigint)\(/g;
	for (const match of source.matchAll(pattern)) {
		let depth = 1;
		let index = (match.index ?? 0) + match[0].length;
		const start = index;
		while (index < source.length && depth > 0) {
			const char = source[index];
			if (char === "(") depth++;
			else if (char === ")") depth--;
			index++;
		}
		const args = source.slice(start, index - 1);
		if (!args.includes("required_error") || !args.includes("invalid_type_error")) missing++;
	}
	return missing;
}

export const RULES: TRule[] = [
	{
		id: "npm-only",
		why: "Vercel picks the package manager from the lockfile. A pnpm/yarn/bun lockfile switches the build to a strict node_modules and breaks imports nobody touched. Delete the stray lockfile and use npm.",
		baseline: "file",
		check: (context) =>
			["pnpm-lock.yaml", "yarn.lock", "bun.lockb", "bun.lock"].filter((file) => context.exists(file)).map((file) => ({ rule: "npm-only", file })),
	},
	{
		id: "declared-dependencies",
		why: "Every package you import must be in package.json. npm hoists transitive packages so the import works locally, then breaks under any stricter install. Add it with `npm install <pkg>`.",
		baseline: "file",
		check: (context) => {
			const manifest = JSON.parse(context.read("package.json"));
			const declared = new Set(
				Object.keys({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies, ...manifest.peerDependencies }),
			);
			const builtins = new Set(builtinModules);
			const violations: TViolation[] = [];
			for (const file of sourceFiles(context)) {
				if (file.startsWith("scripts/") || file.startsWith("utils/scripts/")) continue;
				for (const { specifier, line, typeOnly } of importSpecifiers(context.read(file))) {
					const name = packageNameOf(specifier);
					if (!name || typeOnly || builtins.has(name) || declared.has(name)) continue;
					violations.push({ rule: "declared-dependencies", file, detail: `${name} (linha ${line})` });
				}
			}
			return violations;
		},
	},
	{
		id: "no-pages-api",
		why: "API routes live in app/api/**/route.ts (App Router). Do not add pages/api routes.",
		baseline: "file",
		check: (context) => context.files.filter((file) => file.startsWith("pages/api/")).map((file) => ({ rule: "no-pages-api", file })),
	},
	{
		id: "no-pages-api-imports",
		why: "Client queries and mutations import route types from @/app/api/**/route, never from @/pages/api.",
		baseline: "file",
		check: (context) =>
			sourceFiles(context)
				.filter((file) => importSpecifiers(context.read(file)).some(({ specifier }) => specifier.startsWith("@/pages/api")))
				.map((file) => ({ rule: "no-pages-api-imports", file })),
	},
	{
		id: "app-route-handler",
		why: "App Router routes export handlers through appApiHandler (@/lib/app-api) and read the session with getCurrentSessionUncached (@/lib/authentication/session). apiHandler, NextApiRequest/NextApiResponse and pages-session belong to the removed pages router.",
		baseline: "file",
		check: (context) =>
			context.files
				.filter((file) => /^app\/api\/.*\/route\.ts$/.test(file))
				.flatMap((file) => {
					const source = context.read(file);
					const problems: string[] = [];
					if (!source.includes("appApiHandler")) problems.push("sem appApiHandler");
					if (/pages-session|NextApiRequest|NextApiResponse|\bapiHandler\b/.test(source)) problems.push("API do pages router");
					return problems.map((detail) => ({ rule: "app-route-handler", file, detail }));
				}),
	},
	{
		id: "mutations-are-plain",
		why: "lib/mutations/** are plain Axios wrappers typed from the route's exported types. useMutation lives in the component or modal that calls them.",
		baseline: "file",
		check: (context) =>
			sourceFiles(context)
				.filter((file) => file.startsWith("lib/mutations/"))
				.filter((file) => importSpecifiers(context.read(file)).some(({ specifier }) => specifier === "@tanstack/react-query"))
				.map((file) => ({ rule: "mutations-are-plain", file })),
	},
	{
		id: "drizzle-new-table",
		why: "Declare tables with newTable from services/drizzle/schema/common.ts: it adds the ampmais_ prefix every table has.",
		baseline: "file",
		check: (context) =>
			context.files
				.filter((file) => /^services\/drizzle\/schema\/.*\.ts$/.test(file) && !file.endsWith("/common.ts"))
				.filter((file) => /\bpgTable\(/.test(context.read(file)))
				.map((file) => ({ rule: "drizzle-new-table", file })),
	},
	{
		id: "pg-enum-location",
		why: "Drizzle pgEnums live in services/drizzle/schema/enums.ts, not next to the table.",
		baseline: "file",
		check: (context) =>
			sourceFiles(context)
				.filter((file) => file !== "services/drizzle/schema/enums.ts" && /\bpgEnum\(/.test(context.read(file)))
				.map((file) => ({ rule: "pg-enum-location", file })),
	},
	{
		id: "schema-barrel",
		why: "Every Drizzle schema file is re-exported from services/drizzle/schema/index.ts, or db.query and relations will not see it.",
		baseline: "file",
		check: (context) => {
			const barrel = context.read("services/drizzle/schema/index.ts");
			return context.files
				.filter((file) => /^services\/drizzle\/schema\/[^/]+\.ts$/.test(file) && !file.endsWith("/index.ts"))
				.filter((file) => !barrel.includes(`"./${path.basename(file, ".ts")}"`))
				.map((file) => ({ rule: "schema-barrel", file }));
		},
	},
	{
		id: "zod-enum-location",
		why: "Zod enums live in schemas/enums.ts (export FooEnum + TFooEnum), not inline in entity schemas, so the same set is not declared twice.",
		baseline: "count",
		check: (context) =>
			context.files
				.filter((file) => /^schemas\/.*\.ts$/.test(file) && file !== "schemas/enums.ts" && !file.endsWith(".test.ts"))
				.flatMap((file) => [...context.read(file).matchAll(/\bz\.enum\(\s*\[/g)].map(() => ({ rule: "zod-enum-location", file }))),
	},
	{
		id: "zod-error-messages",
		why: 'Zod primitives in schemas/** carry required_error and invalid_type_error in Portuguese: z.string({ required_error: "Nome não informado.", invalid_type_error: "Tipo não válido para nome." }). The message reaches the user through the toast.',
		baseline: "count",
		check: (context) =>
			context.files
				.filter((file) => /^schemas\/.*\.ts$/.test(file) && !file.endsWith(".test.ts"))
				.flatMap((file) => Array.from({ length: zodCallsMissingMessages(context.read(file)) }, () => ({ rule: "zod-error-messages", file }))),
	},
	{
		id: "brand-logo-import",
		why: "Logo files are rendered through <BrandLogo lockup tone> (components/Brand/BrandLogo.tsx) or brandLogoSource(); server templates use BRAND_LOGOS (lib/brand/assets.ts). Its types forbid the lockup/tone pairs that disappear on light backgrounds.",
		baseline: "file",
		check: (context) =>
			sourceFiles(context)
				.filter((file) => !["components/Brand/BrandLogo.tsx", "lib/brand/assets.ts"].includes(file))
				.filter((file) => importSpecifiers(context.read(file)).some(({ specifier }) => specifier.includes("svgs/logos/")))
				.map((file) => ({ rule: "brand-logo-import", file })),
	},
	{
		id: "stripe-client",
		why: "Platform billing spans two Stripe accounts. Build clients only through getStripeClient(resolveStripeAccount(row.stripeConta)) in services/stripe; a default client is how a legacy subscriber's call hits the wrong account.",
		baseline: "file",
		check: (context) => {
			const violations: TViolation[] = sourceFiles(context)
				.filter((file) => file !== "services/stripe/index.ts" && !file.endsWith(".test.ts"))
				.filter((file) => /\bnew Stripe\(/.test(context.read(file)))
				.map((file) => ({ rule: "stripe-client", file, detail: "new Stripe() fora de services/stripe" }));
			if (context.exists("services/stripe/index.ts")) {
				const source = context.read("services/stripe/index.ts");
				if (/export\s+(const|let)\s+stripe\b|export\s+default\s+new\s+Stripe/.test(source))
					violations.push({ rule: "stripe-client", file: "services/stripe/index.ts", detail: "cliente padrão exportado" });
			}
			return violations;
		},
	},
	{
		id: "hub-grid-base-column",
		why: "Every responsive grid in the dashboard hub declares grid-cols-1 (or another explicit template) at the base breakpoint. Without it the implicit auto column grows to the widest nowrap line and the page scrolls sideways on phones.",
		baseline: "count",
		check: (context) =>
			context.files
				.filter((file) => file.startsWith("app/dashboard/_hub/") && file.endsWith(".tsx"))
				.flatMap((file) =>
					classNameStrings(context.read(file))
						.filter((value) => {
							const tokens = value.split(/\s+/);
							return tokens.includes("grid") && tokens.some((token) => /^\w+:grid-cols-/.test(token)) && !tokens.some((token) => /^grid-cols-/.test(token));
						})
						.map((value) => ({ rule: "hub-grid-base-column", file, detail: value })),
				),
	},
	{
		id: "hub-today-from-hook",
		why: "The hub stays open all day on a counter tablet: 'today' comes from useDayKey() + resolveTodayRange(), never a module-level new Date().",
		baseline: "file",
		check: (context) =>
			context.files
				.filter((file) => file.startsWith("app/dashboard/_hub/") && /\.tsx?$/.test(file))
				.filter((file) => /^(export\s+)?(const|let)\s+\w+\s*=\s*(new Date\(|dayjs\(\))/m.test(context.read(file)))
				.map((file) => ({ rule: "hub-today-from-hook", file })),
	},
	{
		id: "help-guides-menu-placement",
		why: "HelpGuidesMenu never goes inside ActionToolbar: on mobile the toolbar keeps only Primary/Action children and drops it. Put it beside the toolbar or in the VOLTAR row.",
		baseline: "file",
		check: (context) =>
			sourceFiles(context)
				.filter((file) => file.endsWith(".tsx"))
				.filter((file) => jsxElementBodies(context.read(file), "ActionToolbar").some((body) => /<HelpGuidesMenu[\s/>]/.test(body)))
				.map((file) => ({ rule: "help-guides-menu-placement", file })),
	},
	{
		id: "internal-modals-admin-only",
		why: "components/Modals/Internal is for admin and platform-internal UI. Modals the organization's users see go in components/Modals/{Domain}/.",
		baseline: "file",
		check: (context) =>
			sourceFiles(context)
				.filter((file) => !/^(app\/\(admin\)\/|components\/Modals\/Internal\/|components\/Admin)/.test(file))
				.filter((file) => importSpecifiers(context.read(file)).some(({ specifier }) => specifier.includes("Modals/Internal")))
				.map((file) => ({ rule: "internal-modals-admin-only", file })),
	},
	{
		id: "state-hook-naming",
		why: "Form state hooks are state-hooks/use-internal-{entity}-state.tsx and export TUseInternal{Entity}State = ReturnType<typeof useInternal{Entity}State>.",
		baseline: "file",
		check: (context) =>
			context.files
				.filter((file) => /^state-hooks\/[^/]+$/.test(file))
				.filter((file) => !/^state-hooks\/use-internal-[a-z0-9-]+-state\.tsx$/.test(file))
				.map((file) => ({ rule: "state-hook-naming", file })),
	},
	{
		id: "route-type-names",
		why: "Route input/output types are exported as T{Verb}{Resource}Input / T{Verb}{Resource}Output (TGetSalesInput, TCreateSaleOutput) and the output is Awaited<ReturnType<typeof serviceFn>>.",
		baseline: "count",
		check: (context) =>
			context.files
				.filter((file) => /^app\/api\/.*\/route\.ts$/.test(file))
				.flatMap((file) =>
					[...context.read(file).matchAll(/export\s+type\s+(\w*(?:Input|Output)\w*)\s*=/g)]
						.filter((match) => !/^T[A-Z]/.test(match[1]))
						.map((match) => ({ rule: "route-type-names", file, detail: match[1] })),
				),
	},
];

type TBaseline = Record<string, Record<string, number>>;

export function tally(violations: TViolation[]) {
	const counts: TBaseline = {};
	for (const violation of violations) {
		counts[violation.rule] ??= {};
		counts[violation.rule][violation.file] = (counts[violation.rule][violation.file] ?? 0) + 1;
	}
	return counts;
}

export function compareWithBaseline(rules: TRule[], violations: TViolation[], baseline: TBaseline) {
	const counts = tally(violations);
	const added: { rule: TRule; file: string; found: number; allowed: number; details: string[] }[] = [];
	const stale: { rule: string; file: string; found: number; allowed: number }[] = [];
	for (const rule of rules) {
		const found = counts[rule.id] ?? {};
		const allowed = baseline[rule.id] ?? {};
		for (const [file, count] of Object.entries(found)) {
			const limit = allowed[file] ?? 0;
			const over = rule.baseline === "file" ? limit === 0 : count > limit;
			if (over)
				added.push({
					rule,
					file,
					found: count,
					allowed: limit,
					details: violations.filter((v) => v.rule === rule.id && v.file === file && v.detail).map((v) => v.detail as string),
				});
		}
		for (const [file, limit] of Object.entries(allowed)) {
			const count = found[file] ?? 0;
			const under = rule.baseline === "file" ? count === 0 : count < limit;
			if (under) stale.push({ rule: rule.id, file, found: count, allowed: limit });
		}
	}
	return { added, stale, counts };
}

function listFiles() {
	const output = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" });
	return [...new Set(output.split("\n").filter(Boolean))].filter((file) => existsSync(file));
}

export function main() {
	const args = process.argv.slice(2);
	const baselinePath = path.join("scripts", "checks", "conventions-baseline.json");
	const baseline: TBaseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : {};
	const cache = new Map<string, string>();
	const context: TRuleContext = {
		files: listFiles(),
		read: (file) => {
			if (!cache.has(file)) cache.set(file, readFileSync(file, "utf8"));
			return cache.get(file) as string;
		},
		exists: (file) => existsSync(file),
	};
	const violations = RULES.flatMap((rule) => rule.check(context));
	const { added, stale, counts } = compareWithBaseline(RULES, violations, baseline);

	if (args.includes("--write-baseline")) {
		// Bootstrapping only: refuses to grow an existing baseline.
		if (existsSync(baselinePath) && added.length > 0) {
			console.error("--write-baseline não adiciona violações novas a uma baseline existente. Corrija-as.");
			process.exit(1);
		}
		writeFileSync(baselinePath, `${JSON.stringify(counts, null, "\t")}\n`);
		console.log(`Baseline gravada em ${baselinePath}.`);
		return;
	}
	if (args.includes("--prune-baseline")) {
		const next: TBaseline = {};
		for (const [rule, files] of Object.entries(baseline))
			for (const [file, limit] of Object.entries(files)) {
				const count = Math.min(limit, counts[rule]?.[file] ?? 0);
				if (count > 0) (next[rule] ??= {})[file] = count;
			}
		writeFileSync(baselinePath, `${JSON.stringify(next, null, "\t")}\n`);
		console.log("Baseline reduzida às violações que ainda existem.");
		if (added.length === 0) return;
	}

	for (const item of added) {
		const where = item.rule.baseline === "count" ? `${item.found} ocorrências, baseline ${item.allowed}` : "";
		console.error(`✖ [${item.rule.id}] ${item.file}${where ? ` (${where})` : ""}`);
		for (const detail of item.details.slice(0, 5)) console.error(`    ${detail}`);
		console.error(`    ${item.rule.why}`);
	}
	if (!args.includes("--prune-baseline"))
		for (const item of stale)
			console.error(
				`✖ [baseline] ${item.rule} ${item.file}: ${item.found}/${item.allowed}. Melhorou — rode \`npm run check:conventions -- --prune-baseline\` para travar o ganho.`,
			);
	if (added.length > 0 || (stale.length > 0 && !args.includes("--prune-baseline"))) process.exit(1);
	console.log(`Convenções ok (${RULES.length} regras, ${context.files.length} arquivos).`);
}
