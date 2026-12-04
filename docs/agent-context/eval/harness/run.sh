#!/usr/bin/env bash
# run.sh <task> <commit> <cond> <rep>: build workspace, run the agent, grade.
set -uo pipefail
TASK=$1; COMMIT=$2; COND=$3; REP=$4; ID=$TASK-$COND-$REP; E=/home/user/eval
WS=$($E/bin/build.sh $TASK $COMMIT $COND $REP | tail -1)
cd "$WS"
START=$(date +%s)
env -u CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD -u CLAUDE_ADDITIONAL_DIRECTORIES \
  timeout 2700 claude -p "$(cat $E/prompts/$TASK.md)" --model sonnet \
  --permission-mode acceptEdits --setting-sources project,local \
  --allowedTools Read Edit Write Glob Grep TodoWrite "Bash(npm run *)" "Bash(npm test*)" "Bash(npx tsx *)" \
    "Bash(npx next typegen*)" "Bash(node --test *)" "Bash(node --import *)" "Bash(node --conditions*)" \
    "Bash(git diff*)" "Bash(git status*)" "Bash(git log*)" "Bash(git show*)" "Bash(ls *)" "Bash(grep *)" "Bash(rg *)" \
    "Bash(find *)" "Bash(cat *)" "Bash(head *)" "Bash(tail *)" "Bash(sed -n *)" "Bash(wc *)" \
  --strict-mcp-config --mcp-config '{"mcpServers":{}}' --max-budget-usd 15 \
  --output-format stream-json --verbose > "$E/results/transcripts/$ID.jsonl" 2> "$E/results/transcripts/$ID.stderr"
echo "{\"id\":\"$ID\",\"exit\":$?,\"seconds\":$(( $(date +%s) - START ))}" > "$E/results/transcripts/$ID.meta.json"
$E/bin/grade.sh "$WS" $TASK > /dev/null 2>&1
echo "done $ID"
