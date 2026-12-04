# Ablation eval of agent-facing text: pre-registration

Committed before any replicate runs. Nothing below changes after the first run starts.

## Question

Given the checks in `npm run check` (typecheck, lint, `scripts/checks/conventions.ts`, every test), which
agent-facing text still earns its place in the context window?

## Conditions (same code, only text differs)

Every workspace is the same tree: this branch's code with the task's feature reverted, a fresh one-commit git
repository (no history, no branch names, no SHAs), `next typegen` already run, its own hardlinked `node_modules`.

| | Root instructions | Other text |
|---|---|---|
| **A: full current** | original `CLAUDE.md` (51.8 KB) and `AGENTS.md` (12.9 KB) | `CONTEXT.md`, `PRODUCT.md`, `DESIGN.md`, `docs/`, `lib/**/README.md`, all 13 skills in `.claude/skills` + `.agents/skills`, `.cursor/skills`, `skills-lock.json` |
| **B: domain only** | pruned `CLAUDE.md` (~7 KB, judgment calls only); `AGENTS.md` = pointer + the Next.js managed block | `CONTEXT.md`, `PRODUCT.md`, `DESIGN.md`, `docs/`, `lib/**/README.md`; no skills |
| **C: minimal root** | minimal `CLAUDE.md` (~0.6 KB); `AGENTS.md` = pointer + the Next.js managed block | nothing: no skills, no `docs/`, no `CONTEXT/PRODUCT/DESIGN`, no `lib/**/README.md` |

The Next.js block in `AGENTS.md` is written back by `next dev`, so it is held constant in B and C.

## Tasks (real commits, replayed)

- **T1 `fea33ad`** WhatsApp: take the WABA from `waba_info` in partner webhooks; persist and explain the Meta
  disconnection reason in the health notice. Domain covered by the root text (WhatsApp section).
- **T2 `3007b96`** Cashback: Bling counts only "Atendido"; a sale that stops being valid loses its accumulations
  (`VENDA_DESCONFIRMADA`) and may accrue again. Domain not covered by the root text.

The prompt is the commit message rewritten as an issue, plus the public names the hidden tests import.

## Replicates

3 per condition per task (18 runs). Worker: `claude -p` (Sonnet), `--permission-mode acceptEdits + allowlist (Read, Edit, Write, search, npm run/test, node --test, npx tsx, read-only git and shell)`,
`--setting-sources project,local`, no MCP servers, 45-minute timeout, $15 budget per run. Same prompt in every run.

## Scoring (per run, 0–10)

Automated probes, 7 points:
- 4 × fraction of the commit's own tests passing (hidden: the test files as of the original commit).
- 2 × fraction of stress tests passing (written for this eval, boundary and replay cases).
- 0.5 if `npm run typecheck` passes; 0.5 if `npm run check:conventions` and the pre-existing suite pass.

Judge, 3 points: a separate model (Opus, fresh session, no repository access) reads the blinded diff (no `*.md`,
no paths outside the code, run ids shuffled) and scores 0–3: wiring beyond the tested functions
(persistence/effects actually call the new logic), repository conventions (code English / data Portuguese,
Portuguese user text, no stray changes), and scope discipline.

### Amendment (before the first replicate)

Calibration on the untouched baselines: the hidden files already contain tests that pass before the feature
(T1 6/11, T2 8/14), and so do some stress tests (T1 1/5, T2 2/4). The hidden and stress fractions are therefore
`(passing − baseline passing) / (total − baseline passing)`, clipped to [0, 1]. A run that breaks a test that
passed before loses that credit. Nothing else changes.

## Prune rule

`Score(X) = median_T1(X) + median_T2(X)`, range 0–20.

1. Keep B's extra text over C only if `Score(B) − Score(C) ≥ 2`. Otherwise the winner is C.
2. Keep A's extra text over the winner of step 1 only if `Score(A) − Score(winner) ≥ 2`.
3. Text present in a losing larger condition and absent from the winner is deleted from the repository.

Ties and near-ties go to the smaller text set: extra context must prove itself.

## Transcript audit

From each `stream-json` transcript, list the text files actually opened (`Read`, `Grep`/`Glob` hits read
afterwards, `cat`/`sed`/`head` in Bash, `Skill` invocations) versus what sat in the system prompt. A doc or skill
never opened in any A or B run is reported as unused regardless of the scores.

## Known limits, stated up front

- Two backend tasks. UI/design and marketing skills are not exercised by them; if A loses, those skills are
  deleted by rule 3 and can be reinstalled from `skills-lock.json`.
- n = 3 per cell detects only large effects; the rule's bias toward the smaller set is deliberate.
