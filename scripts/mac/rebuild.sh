#!/usr/bin/env bash
# The routine rebuild after a merge, on Chase's Mac: brings this checkout up to origin/main,
# builds, restarts the :4400 viewer, and reinstalls arteffect-dev when the app itself changed.
#
#   scripts/mac/rebuild.sh            reinstall arteffect-dev only if desktop/ or crates/ changed
#   scripts/mac/rebuild.sh --app      always reinstall arteffect-dev
#   scripts/mac/rebuild.sh --daemon   also restart the terminal service (ends open local shells)
#
# Refuses to run on any branch but main, and never stashes, resets or discards local edits:
# a pull that can't fast-forward stops the script.
set -euo pipefail
app=0 daemon=0
for a in "$@"; do
  case "$a" in
    --app) app=1 ;;
    --daemon) daemon=1 app=1 ;;
    *) echo "rebuild: unknown option $a" >&2; exit 2 ;;
  esac
done
here="$(cd "$(dirname "$0")" && pwd)"
root="$(git -C "$here" rev-parse --show-toplevel)"
cd "$root"
branch=$(git branch --show-current)
[ "$branch" = main ] || { echo "rebuild: $root is on '$branch', not main; leaving it alone" >&2; exit 1; }

before=$(git rev-parse HEAD)
git pull --ff-only
after=$(git rev-parse HEAD)
npm install
npm run build
node scripts/build-terminal.mjs

if [ "$app" = 0 ] && [ "$before" != "$after" ] && git diff --name-only "$before" "$after" -- desktop crates Cargo.toml Cargo.lock | grep -q .; then
  app=1
fi

"$here/restart-viewer.sh" 4400

if [ "$app" = 1 ]; then
  osascript -e 'quit app "arteffect-dev"' >/dev/null 2>&1 || true
  scripts/install-dev-app.sh
  [ "$daemon" = 1 ] && "$here/stop-session-daemon.sh"
  open "$HOME/Applications/arteffect-dev.app"
  echo "arteffect-dev reinstalled and reopened"
else
  echo "arteffect-dev unchanged; reload its window to pick up the viewer"
fi
echo "HEAD $(git log -1 --format='%h %s')"
