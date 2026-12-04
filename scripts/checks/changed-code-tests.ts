// A change to logic under lib/<module>/ comes with a changed or new test under the same module.
//
// Found by the agent-text ablation (docs/agent-context/report.md): in 7 of 9 runs of a cashback task,
// across every instruction set, the agent changed accumulation and reversal rules and added no test for
// them. No amount of prose fixed it; this check does.
//
// The diff is the branch against its merge base with origin/master (CHECK_BASE overrides), plus the
// working tree. A pure refactor opts out with a commit trailer naming the module:
//   No-Test: lib/cashback — rename only
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const SOURCE = /^lib\/.+\.(ts|tsx)$/;
const TEST = /\.test\.tsx?$/;
const NOT_LOGIC = /(^|\/)(types|constants|index)\.ts$|\.d\.ts$/;

export function moduleOf(file: string) {
	const [, module] = file.split("/");
	return `lib/${module}`;
}

export function untestedModules(changed: string[], optedOut: string[]) {
	const testedModules = new Set(changed.filter((file) => TEST.test(file) && file.startsWith("lib/")).map(moduleOf));
	const missing = new Map<string, string[]>();
	for (const file of changed) {
		if (!SOURCE.test(file) || TEST.test(file) || NOT_LOGIC.test(file)) continue;
		const module = moduleOf(file);
		if (testedModules.has(module) || optedOut.includes(module)) continue;
		missing.set(module, [...(missing.get(module) ?? []), file]);
	}
	return missing;
}

export function optOutsFrom(messages: string) {
	return [...messages.matchAll(/^No-Test:\s*(lib\/[\w-]+)/gim)].map((match) => match[1]);
}

function git(args: string[]) {
	try {
		return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
	} catch {
		return "";
	}
}

export function main() {
	const base = process.env.CHECK_BASE || git(["merge-base", "HEAD", "origin/master"]) || "HEAD";
	const changed = [
		...git(["diff", "--name-only", "--diff-filter=ACMR", base]).split("\n"),
		...git(["ls-files", "--others", "--exclude-standard"]).split("\n"),
	].filter((file) => file && existsSync(file));
	const optedOut = optOutsFrom(git(["log", "--format=%B", `${base}..HEAD`]));
	const missing = untestedModules([...new Set(changed)], optedOut);
	if (missing.size === 0) {
		console.log("Testes acompanham as mudanças de lógica.");
		return;
	}
	for (const [module, files] of missing) {
		console.error(`✖ ${module}: lógica alterada sem teste alterado no módulo`);
		for (const file of files.slice(0, 5)) console.error(`    ${file}`);
	}
	console.error(
		"    Adicione ou ajuste um *.test.ts no módulo que prove o novo comportamento. Refatoração pura: trailer `No-Test: lib/<módulo> — motivo` no commit.",
	);
	process.exit(1);
}
