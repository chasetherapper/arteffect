#!/usr/bin/env bash
# Clears local branches and extra worktrees whose work is already safe on GitHub.
#
#   scripts/mac/prune-branches.sh [--dry-run]
#
# Deletes a local branch only when it's merged into origin/main, or when origin has the same
# branch at the same commit. Removes a worktree only when it has no uncommitted changes and its
# commit is on GitHub. Everything else is listed and left alone. main and the current branch stay.
set -euo pipefail
dry=0
[ "${1:-}" = --dry-run ] && dry=1
root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
cd "$root"
git fetch --prune origin
run() { if [ "$dry" = 1 ]; then echo "would run: $*"; else "$@"; fi; }
on_github() { [ -n "$(git branch -r --contains "$1" 2>/dev/null | head -1)" ]; }

kept=()
# Worktrees first, so their branches can be deleted below.
main_wt=$(git worktree list --porcelain | sed -n '1s/^worktree //p')
while read -r wt; do
  [ "$wt" = "$main_wt" ] && continue
  if [ -n "$(git -C "$wt" status --porcelain 2>/dev/null)" ]; then kept+=("worktree $wt: uncommitted changes"); continue; fi
  head=$(git -C "$wt" rev-parse HEAD)
  if on_github "$head"; then run git worktree remove "$wt"; else kept+=("worktree $wt: commit $head isn't on GitHub"); fi
done < <(git worktree list --porcelain | sed -n 's/^worktree //p')
run git worktree prune

current=$(git branch --show-current)
while read -r b; do
  [ "$b" = main ] || [ "$b" = "$current" ] && continue
  if git merge-base --is-ancestor "$b" origin/main; then
    run git branch -d "$b"
  elif [ "$(git rev-parse -q --verify "refs/remotes/origin/$b" || true)" = "$(git rev-parse "$b")" ]; then
    run git branch -D "$b"
  else
    kept+=("branch $b: $(git log -1 --format='%h %cs %s' "$b")")
  fi
done < <(git for-each-ref --format='%(refname:short)' refs/heads)

if [ ${#kept[@]} -gt 0 ]; then
  echo "Left alone (work that isn't on GitHub, or in use):"
  printf '  %s\n' "${kept[@]}"
fi
echo "Local branches now: $(git for-each-ref --format='%(refname:short)' refs/heads | tr '\n' ' ')"
