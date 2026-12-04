#!/usr/bin/env bash
# grade.sh <workspace> <task>  -> writes results/grades/<id>.json and results/diffs/<id>.diff
set -uo pipefail
WS=$1; TASK=$2; ID=$(basename "$WS"); R=/home/user/eval/results; P=${PROBES:-/home/user/eval/probes}/$TASK
cd "$WS"
git add -A >/dev/null 2>&1
git diff --cached HEAD -- . ':(exclude)*.md' ':(exclude)AGENTS.md' > "$R/diffs/$ID.diff"
git diff --cached --stat HEAD > "$R/diffs/$ID.stat"
npx next typegen >/dev/null 2>&1
npm run -s typecheck > "$R/grades/$ID.typecheck.log" 2>&1; TC=$?
npm run -s check:conventions > "$R/grades/$ID.conv.log" 2>&1; CONV=$?
npm test > "$R/grades/$ID.test.log" 2>&1; SUITE=$?
count() { # dir -> "pass fail"
  # Probes are stored as *.ts.probe so the repository's tsc and test runner ignore them.
  local files; files=$(cd "$1" && find . -name '*.ts.probe' | sed 's#^\./##; s#\.probe$##')
  for f in $files; do mkdir -p "$(dirname "$f")"; cp "$1/$f.probe" "$f"; done
  node --conditions=react-server --import tsx --import ./scripts/checks/test-env.mjs --test --test-reporter=tap $files 2>&1 \
    | tee -a "$R/grades/$ID.probes.log" | awk '/^# pass/{p=$3} /^# fail/{f=$3} END{print p+0, f+0}'
}
read HP HF < <(count "$P/hidden")
read SP SF < <(count "$P/stress")
python3 - "$ID" "$TASK" $TC $CONV $SUITE $HP $HF $SP $SF <<'PY'
import json,sys
idn,task,tc,conv,suite,hp,hf,sp,sf=sys.argv[1:]
exp={"T1":{"hidden":11,"stress":5},"T2":{"hidden":14,"stress":4}}[task]
base={"T1":{"hidden":6,"stress":1},"T2":{"hidden":8,"stress":2}}[task]  # passing on the untouched baseline
hp,sp=int(hp),int(sp)
def frac(k,v): return max(0.0,min(1.0,(v-base[k])/(exp[k]-base[k])))
probe=4*frac("hidden",hp)+2*frac("stress",sp)+(0.5 if tc=="0" else 0)+(0.5 if conv=="0" and suite=="0" else 0)
out=dict(id=idn,task=task,typecheck=tc=="0",conventions=conv=="0",suite=suite=="0",hidden_pass=hp,hidden_fail=int(hf),stress_pass=sp,stress_fail=int(sf),probe=round(probe,3))
json.dump(out,open(f"/home/user/eval/results/grades/{idn}.json","w"))
print(json.dumps(out))
PY
