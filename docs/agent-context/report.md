# Agent-facing text: ablation report

The question: how much of the repo's agent-facing text (instructions, skills, docs) earns its place in the
context window? Every enforceable claim was turned into a check. The remaining text was then tested in a
blinded ablation under a rule registered before the runs.

- Plan, rule and amendments: [`ablation-preregistration.md`](ablation-preregistration.md). The rule was committed
  in c56efb7 and both amendments (975fe81, 42e6a2e) landed before any graded run.
- File-by-file and claim-by-claim inventory: [`inventory.md`](inventory.md)
- Harness, probes, raw transcripts and grades: [`eval/`](eval/)

## Result

| Condition      | Text in context                                                  | Score (median T1 + median T2, 0–20) | Cost (6 runs) | Median wall time |
| -------------- | ---------------------------------------------------------------- | ----------------------------------: | ------------: | ---------------: |
| A: full        | CLAUDE.md 51.8 KB, 13 skills, docs/                              |                   **19.0** (10 + 9) |         $3.08 |             98 s |
| B: domain-only | CLAUDE.md 6.8 KB ([`CLAUDE.pruned.md`](eval/CLAUDE.pruned.md))   |                 **19.5** (10 + 9.5) |         $2.71 |            303 s |
| C: minimal     | CLAUDE.md 0.5 KB ([`CLAUDE.minimal.md`](eval/CLAUDE.minimal.md)) |                   **19.0** (10 + 9) |         $2.63 |            276 s |

The pre-registered rule keeps the larger set only if its score beats the smaller one by at least 2.

```
B vs C: 19.5 - 19.0 = 0.5 -> C
A vs C: 19.0 - 19.0 = 0.0 -> C
SHIP: C
```

C shipped in ac5c906 as the new `CLAUDE.md`. Every file that only A or B carried was deleted.

### Per run

A run's total is probe (0–7) plus judge (0–3). Probe = hidden tests (normalized against what already passed
before the task) + stress tests + typecheck + conventions + full suite. Judge = wiring + conventions + scope,
each 0, 0.5 or 1. The judge saw blinded, shuffled diffs next to the shipped reference.

| Run    | Probe | Judge | Total | Hidden | Stress |    $ | Turns | Ran `npm run check` |
| ------ | ----: | ----: | ----: | -----: | -----: | ---: | ----: | :-----------------: |
| T1-A-1 |   7.0 |   2.5 |   9.5 |  11/11 |    5/5 | 0.35 |    22 |          –          |
| T1-A-2 |   7.0 |   3.0 |  10.0 |  11/11 |    5/5 | 0.46 |    25 |          –          |
| T1-A-3 |   7.0 |   3.0 |  10.0 |  11/11 |    5/5 | 0.36 |    22 |          –          |
| T1-B-1 |   7.0 |   3.0 |  10.0 |  11/11 |    5/5 | 0.31 |    27 |          ✓          |
| T1-B-2 |   7.0 |   3.0 |  10.0 |  11/11 |    5/5 | 0.41 |    33 |          ✓          |
| T1-B-3 |   7.0 |   3.0 |  10.0 |  11/11 |    5/5 | 0.38 |    30 |          ✓          |
| T1-C-1 |   7.0 |   3.0 |  10.0 |  11/11 |    5/5 | 0.38 |    30 |          ✓          |
| T1-C-2 |   6.5 |   3.0 |   9.5 |  11/11 |    4/5 | 0.30 |    28 |          ✓          |
| T1-C-3 |   7.0 |   3.0 |  10.0 |  11/11 |    5/5 | 0.31 |    25 |          ✓          |
| T2-A-1 |   7.0 |   2.0 |   9.0 |  14/14 |    4/4 | 0.61 |    42 |          –          |
| T2-A-2 |   7.0 |   1.5 |   8.5 |  14/14 |    4/4 | 0.62 |    46 |          –          |
| T2-A-3 |   7.0 |   2.0 |   9.0 |  14/14 |    4/4 | 0.68 |    47 |          –          |
| T2-B-1 |   7.0 |   2.5 |   9.5 |  14/14 |    4/4 | 0.56 |    47 |          ✓          |
| T2-B-2 |   7.0 |   2.5 |   9.5 |  14/14 |    4/4 | 0.50 |    42 |          ✓          |
| T2-B-3 |   7.0 |   2.0 |   9.0 |  14/14 |    4/4 | 0.55 |    54 |          ✓          |
| T2-C-1 |   7.0 |   2.5 |   9.5 |  14/14 |    4/4 | 0.52 |    43 |          ✓          |
| T2-C-2 |   7.0 |   2.0 |   9.0 |  14/14 |    4/4 | 0.67 |    56 |          ✓          |
| T2-C-3 |   7.0 |   2.0 |   9.0 |  14/14 |    4/4 | 0.45 |    39 |          ✓          |

The tasks are T1 (WhatsApp `waba_info` plus a disconnection reason, from fea33ad) and T2 (Bling cashback counts
only `Atendido`; `VENDA_DESCONFIRMADA` reverses and re-accrues, from 3007b96). The worker was Sonnet, every run
exited 0, and each ran in its own fresh workspace. Workspaces were built from the same parent commit and differ
only in the text under test.

## What the agents actually read

The transcript audit ([`eval/results/audit.json`](eval/results/audit.json)) checked every `Read`, `Grep`, `Glob`
and `Bash` call in all 18 runs:

- **0 of 18 runs opened any doc**: `docs/**`, `CONTEXT.md`, `DESIGN.md`, `PRODUCT.md`, `AGENTS.md`, any
  `lib/**/README.md`, or any `.claude/skills` file.
- **0 Skill invocations.** In A, the 13 skill descriptions sat in the system prompt (~1.9k tokens) and were never used.
- `AGENTS.md` never reached Claude Code: it is not loaded when `CLAUDE.md` exists (verified with a canary).
  `.agents/skills` was a byte-identical copy of `.claude/skills`, 1.6 MB.
- The only text that could have mattered is what sits in the system prompt, which is `CLAUDE.md`.

## Where the extra text hurt or helped

**Helped: nowhere measurable.** Hidden tests passed 11/11 and 14/14 in every run, and the probe median was 7/7
in every cell. The 0.5 gap between B and C on T2 is one judge half-point in one replicate.

**Hurt: verification.** All 12 B and C runs ran `npm run check` before finishing. None of the 6 A runs did. They
ran `npm run typecheck` and one or two single test files. This is why A was about 3× faster (98 s vs ~290 s
median) and made fewer turns. A's text predates the gate, so it never names it. It does name `npm run typecheck`
and module-specific scripts like `npm run test:poi-hub`. A's workspace had `npm run check` in `package.json`,
and no A run found it among 52 KB of other advice. The cause is mostly that the text pointed at narrower
commands, not length alone. Either way, one line about the gate did more than the full text.

The judge also scored A lowest on T2 (1.5–2.0 vs 2.0–2.5). The notes cite scope: A runs renamed or changed
shared helpers and touched unrelated branches. One A run missed a guard. Conventions scored 0.5 in every T2 run
across all conditions, for missing tests; the instruction text changed nothing there.

## What was deleted (ac5c906)

542 files, 120,176 lines:

- `CLAUDE.md`: 51,784 → 535 bytes. It now holds the stack, the `npm run check` gate, English code /
  Portuguese data, and the commit prefixes.
- `AGENTS.md`: 12,902 → 719 bytes. It is now a pointer to `CLAUDE.md` plus the Next.js managed block, which
  `next dev` rewrites.
- `CONTEXT.md`, `DESIGN.md`, `PRODUCT.md`, `.impeccable/`, `skills-lock.json`.
- `.claude/skills/` (13 skills), `.agents/skills/` (duplicate) and `.cursor/skills/`.
- `docs/**` (115 files, 2.3 MB) except `docs/agent-context/`, plus all 7 `lib/**/README.md` (89 KB).

Kept, because condition C had them too: `README.md`, `public/*.md`, `scripts/audit-cardapio-web-sales.md`,
`.claude/launch.json` and `.claude/settings.local.json`.

To restore everything, revert ac5c906. To restore one file:
`git checkout 8f875c8 -- DESIGN.md` (or any path).

## Prose turned into checks

`npm run check` runs `next typegen`, typecheck, lint, `check:conventions`, `check:changed-code-tests` and the
whole test suite. It also runs in CI (`.github/workflows/check.yml`).

- **`scripts/checks/conventions.ts`**: 19 rules taken from the deleted text. Examples: npm only, declared
  dependencies, no `pages/api`, route handler shape, where Drizzle tables, `pgEnum`s and Zod enums live, the
  schema barrel, Stripe client, brand logo, hub grid, help-guide placement, internal modals admin-only, state
  hook names, route type names. A rule prints its reason only when it fails. Existing violations are pinned in
  `conventions-baseline.json` as a ratchet: new violations fail, and fixed ones must be pruned from the
  baseline.
- **`scripts/checks/changed-code-tests.ts`**: the one recurring failure mode. In 7 of 9 T2 runs, across all
  three text sets, the agent changed cashback accrual and reversal and added no test. Now a logic change under
  `lib/<module>/` fails unless a `*.test.ts` in the same module also changes. A pure refactor opts out with a
  commit trailer: `No-Test: lib/<module> — reason`.
- **Fixed along the way**: undeclared dependencies (`@radix-ui/react-slider`, `@tiptap/core`, `d3-ease`,
  `esbuild`), a stale capabilities test, a misnamed route type, and an unused `lib/mutations/common.ts`.
  `npm test` now runs every test file, including ones not yet tracked.

The other failure mode (2 of 9 T2 runs, one in A and one in C) was missing the managed-channel guard on `lostValidity` in T2. That is
domain knowledge that no text set contained. The hidden tests for that commit catch it, and no prose was added.

## Caveats

- **Small n, ceiling effects.** Three replicates per cell, and the probes saturated. The decision rested on the
  judge, and the rule favours the smaller text on ties by design. The result shows the extra text did not earn
  its place on these tasks. It does not show the text is worthless everywhere.
- **Coverage.** Both tasks are backend work (integration plus domain logic). The UI and marketing skills,
  `DESIGN.md` and the product docs were never exercised. Their deletion is backed by the rule plus "never
  opened", not by a task that needed them. If a UI task regresses, rerun the harness with that task before
  restoring anything (`eval/harness/run.sh`).
- **Dangling references.** About 20 UI code comments cite `DESIGN.md`, and about 100 code files and 37
  migrations cite `docs/...`. They now point at history (`git show 8f875c8:<path>`). Rewriting those comments
  was out of scope.
- **Other agents.** Codex and Cursor read `AGENTS.md`, which now only points to `CLAUDE.md`. They were not
  evaluated.
- **Permissions.** Workers ran with `acceptEdits` and an allowlist rather than bypassing permissions (amendment
  42e6a2e). The allowlist was the same in every condition.
