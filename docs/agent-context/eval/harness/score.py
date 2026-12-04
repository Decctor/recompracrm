#!/usr/bin/env python3
"""Scorecard: probe (0-7) + judge (0-3) per run; Score(X) = median_T1 + median_T2; pre-registered prune rule."""
import json, os, statistics

E = "/home/user/eval/results"
grades = {f[:-5]: json.load(open(f"{E}/grades/{f}")) for f in os.listdir(f"{E}/grades") if f.endswith(".json")}
judge = {}
for task in ("T1", "T2"):
    if os.path.exists(f"{E}/judge-{task}.json"):
        judge.update(json.load(open(f"{E}/judge-{task}.json")))
audit = {row["run"]: row for row in json.load(open(f"{E}/audit.json"))} if os.path.exists(f"{E}/audit.json") else {}

rows = []
for run, grade in sorted(grades.items()):
    task, cond, rep = run.split("-")
    j = judge.get(run, {}).get("judge")
    a = audit.get(run, {})
    rows.append(dict(run=run, task=task, cond=cond, rep=rep, probe=grade["probe"], judge=j,
                     total=round(grade["probe"] + (j or 0), 2), hidden=f'{grade["hidden_pass"]}', stress=f'{grade["stress_pass"]}',
                     typecheck=grade["typecheck"], conv=grade["conventions"], suite=grade["suite"],
                     cost=round(a.get("total_cost_usd") or 0, 2), turns=a.get("num_turns"), opened=a.get("opened", {}), skills=a.get("skills", [])))

def med(cond, task, key="total"):
    values = [r[key] for r in rows if r["cond"] == cond and r["task"] == task and r[key] is not None]
    return statistics.median(values) if values else None

score = {}
for cond in "ABC":
    m1, m2 = med(cond, "T1"), med(cond, "T2")
    score[cond] = None if m1 is None or m2 is None else round(m1 + m2, 2)

decision = []
if all(score[c] is not None for c in "ABC"):
    winner = "B" if score["B"] - score["C"] >= 2 else "C"
    decision.append(f"B vs C: {score['B']} - {score['C']} = {round(score['B'] - score['C'], 2)} -> winner {winner}")
    final = "A" if score["A"] - score[winner] >= 2 else winner
    decision.append(f"A vs {winner}: {score['A']} - {score[winner]} = {round(score['A'] - score[winner], 2)} -> winner {final}")
    decision.append(f"SHIP: {final}")

out = dict(rows=rows, score=score, medians={c: {t: med(c, t) for t in ("T1", "T2")} for c in "ABC"},
           probe_medians={c: {t: med(c, t, "probe") for t in ("T1", "T2")} for c in "ABC"}, decision=decision)
json.dump(out, open(f"{E}/scorecard.json", "w"), indent=1)
print(f"{'run':8} {'probe':>5} {'judge':>5} {'total':>5} hid str tc conv suite {'$':>5} turns opened/skills")
for r in rows:
    print(f"{r['run']:8} {r['probe']:5} {str(r['judge']):>5} {r['total']:5} {r['hidden']:>3} {r['stress']:>3} {str(r['typecheck'])[0]}  {str(r['conv'])[0]}    {str(r['suite'])[0]}    {r['cost']:5} {str(r['turns']):>5} {list(r['opened'])[:4]} {r['skills']}")
print("medians", out["medians"])
print("score", score)
print("\n".join(decision))
