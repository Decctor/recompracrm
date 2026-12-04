#!/usr/bin/env bash
# build.sh <task> <commit> <condition> <rep>
set -euo pipefail
TASK=$1; COMMIT=$2; COND=$3; REP=$4
REPO=/home/user/recompracrm; TEXT=/home/user/eval/text
BASE=/home/user/eval/base-$TASK
WS=/home/user/eval/ws/$TASK-$COND-$REP
if [ ! -d "$BASE" ]; then
  WT=/home/user/eval/wt-$TASK; rm -rf "$WT"; git -C "$REPO" worktree prune
  git -C "$REPO" worktree add -q --detach "$WT" 7c1d4ab
  git -C "$WT" revert --no-commit "$COMMIT"
  mkdir -p "$BASE"
  git -C "$WT" ls-files -z | tar -c -C "$WT" --null -T - | tar -x -C "$BASE"
  git -C "$REPO" worktree remove --force "$WT"
  rm -rf "$BASE/docs/agent-context"
fi
rm -rf "$WS"; mkdir -p "$WS"
cp -a "$BASE/." "$WS/"
cd "$WS"
NEXT_BLOCK=$(cat $TEXT/nextjs-block.md)
case $COND in
  A) ;; # original text as archived
  B|C)
    rm -rf .claude/skills .agents .cursor skills-lock.json
    printf 'Instructions for agents: see CLAUDE.md.\n\n%s\n' "$NEXT_BLOCK" > AGENTS.md
    if [ $COND = B ]; then cp $TEXT/CLAUDE.pruned.md CLAUDE.md; else
      cp $TEXT/CLAUDE.minimal.md CLAUDE.md
      rm -rf docs CONTEXT.md PRODUCT.md DESIGN.md .impeccable
      git -C "$REPO" ls-files 'lib/**/README.md' | xargs -r rm -f
    fi ;;
esac
cp -al "$REPO/node_modules" node_modules
rm -rf node_modules/.cache
cp "$REPO/next-env.d.ts" . ; mkdir -p .next && cp -a "$REPO/.next/types" .next/ 2>/dev/null || true
git init -q -b main
git add -A >/dev/null
GIT_AUTHOR_DATE="2026-12-01T12:00:00Z" GIT_COMMITTER_DATE="2026-12-01T12:00:00Z" git -c user.name=dev -c user.email=dev@example.invalid commit -q -m "baseline"
echo "$WS"
