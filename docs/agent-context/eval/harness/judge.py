#!/usr/bin/env python3
"""Blinded judge. One fresh Opus session per task, no tools, no repository.

Each run's diff (code only, *.md excluded at grading time) is relabelled with a random id; condition,
replicate, paths outside the repo and mentions of instruction files are redacted. The judge also sees the
original commit's diff as REFERENCE.
"""
import json, os, random, re, subprocess, sys

E = "/home/user/eval"
TASK_COMMIT = {"T1": "fea33ad", "T2": "3007b96"}
REDACT = [(re.compile(r"CLAUDE\.md|AGENTS\.md|CONTEXT\.md|DESIGN\.md|PRODUCT\.md"), "[doc]"), (re.compile(r"/home/user/eval/ws/[^\s/]+"), "<repo>")]
MAX_DIFF = 60_000

RUBRIC = """Score each candidate on three criteria, each 0, 0.5 or 1:
- wiring: beyond the pure functions, is the new behaviour actually connected where the task says (persistence /
  effects / callers call the new logic, data flows end to end)? Compare with REFERENCE.
- conventions: matches the surrounding codebase: code identifiers in English, data fields and enum values in
  Portuguese, user-facing text in Brazilian Portuguese, existing helpers reused instead of duplicated, types kept
  sound (no `any` escapes), tests updated or added for the new behaviour.
- scope: changes only what the task needs; no unrelated edits, no dead code, no debug leftovers, no deleted or
  weakened existing tests.
Do not reward length. Judge only the code shown; you cannot run it."""


def redact(text):
    for pattern, replacement in REDACT:
        text = pattern.sub(replacement, text)
    return text


def clip(text):
    return text if len(text) <= MAX_DIFF else text[:MAX_DIFF] + f"\n... [diff truncated, {len(text) - MAX_DIFF} more characters]\n"


def judge(task):
    runs = sorted(f[:-5] for f in os.listdir(f"{E}/results/diffs") if f.startswith(task) and f.endswith(".diff"))
    rng = random.Random(f"judge-{task}-20261204")
    labels = rng.sample(range(100, 1000), len(runs))
    mapping = {f"X{label}": run for label, run in zip(labels, runs)}
    order = list(mapping)
    rng.shuffle(order)
    reference = subprocess.run(
        ["git", "-C", "/home/user/recompracrm", "show", "--format=", TASK_COMMIT[task], "--", ".", ":(exclude)*.md"],
        capture_output=True, text=True,
    ).stdout
    parts = [
        "You are grading anonymous code changes made by different engineers for the same task in a Next.js + Drizzle",
        "TypeScript codebase. Output ONLY a JSON object, no prose before or after.\n",
        "## Task given to every engineer\n", open(f"{E}/prompts/{task}.md").read(),
        "\n## Rubric\n", RUBRIC,
        "\n## REFERENCE (the change the maintainers shipped)\n```diff\n", clip(reference), "```\n",
    ]
    for label in order:
        diff = open(f"{E}/results/diffs/{mapping[label]}.diff").read()
        parts += [f"\n## Candidate {label}\n```diff\n", clip(redact(diff)) or "(no changes)\n", "```\n"]
    parts.append(
        '\nReturn {"<label>": {"wiring": x, "conventions": x, "scope": x, "notes": "one sentence"}, ...} for every candidate label.'
    )
    prompt = "".join(parts)
    os.makedirs(f"{E}/judge", exist_ok=True)
    open(f"{E}/judge/{task}.prompt.md", "w").write(prompt)
    out = subprocess.run(
        ["claude", "-p", "--model", "opus", "--output-format", "json", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
         "--setting-sources", "local", "--disallowedTools", "Bash", "Read", "Edit", "Write", "Glob", "Grep", "WebFetch", "WebSearch", "Agent", "Skill"],
        input=prompt, capture_output=True, text=True, cwd=f"{E}/judge",
        env={k: v for k, v in os.environ.items() if k not in ("CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD", "CLAUDE_ADDITIONAL_DIRECTORIES")},
    )
    result = json.loads(out.stdout)["result"]
    scores = json.loads(result[result.index("{"): result.rindex("}") + 1])
    unblinded = {mapping[label]: {**value, "label": label, "judge": round(value["wiring"] + value["conventions"] + value["scope"], 2)} for label, value in scores.items()}
    json.dump(unblinded, open(f"{E}/results/judge-{task}.json", "w"), indent=1)
    return unblinded


if __name__ == "__main__":
    for task in sys.argv[1:] or ["T1", "T2"]:
        print(json.dumps(judge(task), indent=1))
