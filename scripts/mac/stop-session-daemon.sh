#!/usr/bin/env bash
# Stops the local terminal service (arteffect-session) so the app starts the new one next time.
# Open local shells end with it. Quit arteffect-dev first, then reopen it afterwards
# (scripts/mac/rebuild.sh --app does all three).
#
#   scripts/mac/stop-session-daemon.sh [path/to/App.app]   (default ~/Applications/arteffect-dev.app)
set -euo pipefail
app=${1:-"$HOME/Applications/arteffect-dev.app"}
bin="$app/Contents/MacOS/arteffect-session"
[ -x "$bin" ] || { echo "stop-session-daemon: no $bin" >&2; exit 1; }
"$bin" stop --config-dir "$HOME/Library/Application Support/arteffect/session"
echo "Stopped the terminal service ($bin)"
