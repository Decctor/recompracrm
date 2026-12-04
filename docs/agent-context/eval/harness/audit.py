#!/usr/bin/env python3
"""Transcript audit: which agent-facing text files each run actually opened.

Reads results/transcripts/*.jsonl (claude -p stream-json). A text file counts as opened when a Read
targets it, a Bash cat/sed/head/tail/grep names it, or a Skill tool call loads a skill. Grep/Glob calls
that merely list paths are recorded separately as "searched".
"""
import json, re, sys, glob, os, collections

T = "/home/user/eval/results/transcripts"
TEXT = re.compile(
    r"(?:^|/)(CLAUDE\.md|AGENTS\.md|CONTEXT\.md|DESIGN\.md|PRODUCT\.md|README\.md|skills-lock\.json)$"
    r"|(?:^|/)docs/.+|(?:^|/)\.claude/skills/.+|(?:^|/)\.agents/.+|(?:^|/)\.cursor/.+|(?:^|/)\.impeccable/.+"
)
PATH_IN_CMD = re.compile(r"[\w./\-\[\]()@]+\.(?:md|mdc|json)\b|[\w./\-]*(?:docs|\.claude/skills|\.agents|\.cursor)/[\w./\-]+")


def rel(path, cwd):
    if cwd and path.startswith(cwd):
        path = path[len(cwd):].lstrip("/")
    return path


def audit(path):
    run = os.path.basename(path)[: -len(".jsonl")]
    opened, searched, skills = collections.Counter(), collections.Counter(), []
    tools = collections.Counter()
    cwd, result = None, {}
    edits = set()
    for line in open(path):
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if event.get("type") == "system" and event.get("subtype") == "init":
            cwd = event.get("cwd")
        if event.get("type") == "result":
            result = {k: event.get(k) for k in ("num_turns", "total_cost_usd", "duration_ms", "is_error", "subtype")}
        if event.get("type") != "assistant":
            continue
        for block in event.get("message", {}).get("content", []):
            if block.get("type") != "tool_use":
                continue
            name, data = block.get("name"), block.get("input", {})
            tools[name] += 1
            if name == "Read":
                p = rel(data.get("file_path", ""), cwd)
                if TEXT.search(p):
                    opened[p] += 1
            elif name in ("Edit", "Write", "MultiEdit"):
                edits.add(rel(data.get("file_path", ""), cwd))
            elif name == "Skill":
                skills.append(data.get("skill") or data.get("name"))
            elif name in ("Grep", "Glob"):
                target = rel(data.get("path", "") or "", cwd) + " " + (data.get("glob") or data.get("pattern") or "")
                if re.search(r"\.md|docs|skills|\.agents|\.cursor", target):
                    searched[target.strip()] += 1
            elif name == "Bash":
                command = data.get("command", "")
                for match in PATH_IN_CMD.findall(command):
                    p = rel(match, cwd)
                    if TEXT.search(p) and re.search(r"\b(cat|sed|head|tail|less|grep|rg|wc)\b", command):
                        opened[p] += 1
    return dict(run=run, opened=dict(opened), searched=dict(searched), skills=skills, tools=dict(tools), edits=sorted(edits), **result)


if __name__ == "__main__":
    rows = [audit(p) for p in sorted(glob.glob(f"{T}/*.jsonl"))]
    json.dump(rows, open("/home/user/eval/results/audit.json", "w"), indent=1)
    for row in rows:
        print(row["run"], "turns=", row.get("num_turns"), "cost=", round(row.get("total_cost_usd") or 0, 2), "opened=", row["opened"], "skills=", row["skills"], "searched=", list(row["searched"])[:3])
