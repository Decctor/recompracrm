#!/usr/bin/env node
// Runs every *.test.ts(x) file git knows about (tracked or new, not ignored). There is no per-suite list to keep in sync: a test file
// that exists is a test file that runs, in `npm test` and in CI.
//
// Server code imports `server-only`, so tests run under the `react-server` condition. The only
// exception is a test that renders with `react-dom/server`, which refuses that condition; such a
// file is detected by its import and runs without it.
//
// Usage: node scripts/checks/run-tests.mjs [path-substring ...]
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const filters = process.argv.slice(2);
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "*.test.ts", "*.test.tsx"], {
	encoding: "utf8",
})
	.split("\n")
	.filter((file, index, all) => file && all.indexOf(file) === index && existsSync(file))
	.filter((file) => filters.length === 0 || filters.some((filter) => file.includes(filter)));

if (files.length === 0) {
	console.error("Nenhum arquivo de teste corresponde aos filtros.");
	process.exit(1);
}

const plain = [];
const server = [];
for (const file of files) {
	(/from\s+["']react-dom\/server["']/.test(readFileSync(file, "utf8")) ? plain : server).push(file);
}

const groups = [
	{ files: server, args: ["--conditions=react-server", "--import", "tsx", "--import", "./scripts/checks/test-env.mjs"] },
	{ files: plain, args: ["--import", "tsx", "--import", "./scripts/checks/test-env.mjs"] },
];

let failed = false;
for (const group of groups) {
	if (group.files.length === 0) continue;
	const reporter = process.env.CI ? "spec" : "dot";
	const result = spawnSync(process.execPath, [...group.args, "--test", `--test-reporter=${reporter}`, ...group.files], {
		stdio: "inherit",
	});
	if (result.status !== 0) failed = true;
}
console.log(`\n${files.length} arquivos de teste (${server.length} react-server, ${plain.length} sem condição).`);
process.exit(failed ? 1 : 0);
