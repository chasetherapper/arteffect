#!/usr/bin/env bash
# Restarts the arteffect dev viewer that serves the Mac app (default port 4400) from this checkout.
#
#   scripts/mac/restart-viewer.sh [port]
#
# Stops only a `node dist/cli.js dev` process listening on that port (never anything else that
# holds it), then starts a fresh one detached from the calling shell, with a clean environment
# and stdin from /dev/null, so it outlives an agent session. Waits until it answers HTTP 200.
# Log: /tmp/arteffect-dev.log for 4400, /tmp/arteffect-dev-<port>.log otherwise; the previous
# viewer's log is kept next to it as <log>.prev.
set -euo pipefail
port=${1:-4400}
case "$port" in ''|*[!0-9]*) echo "restart-viewer: port must be a number" >&2; exit 2 ;; esac
root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
cd "$root"
[ -f dist/cli.js ] || { echo "restart-viewer: no dist/cli.js; run npm run build first" >&2; exit 1; }
log=/tmp/arteffect-dev.log
[ "$port" = 4400 ] || log="/tmp/arteffect-dev-$port.log"

for pid in $(lsof -nP -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true); do
  cmd=$(ps -o command= -p "$pid" 2>/dev/null || true)
  case "$cmd" in
    *node*cli.js\ dev*) echo "Stopping viewer pid $pid ($cmd)"; kill "$pid" ;;
    *) echo "restart-viewer: port $port is held by pid $pid, which isn't an arteffect viewer: $cmd" >&2; exit 1 ;;
  esac
done
for _ in $(seq 50); do
  lsof -nP -tiTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1 || break
  sleep 0.1
done
if lsof -nP -tiTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "restart-viewer: the old viewer on $port didn't exit" >&2; exit 1
fi

# Keep the last viewer's log, so a problem at its start (or stop) can still be read.
[ -f "$log" ] && mv -f "$log" "$log.prev"
env -i HOME="$HOME" USER="${USER:-}" LOGNAME="${LOGNAME:-}" SHELL="${SHELL:-/bin/zsh}" \
  PATH="$PATH" LANG="${LANG:-en_US.UTF-8}" TMPDIR="${TMPDIR:-/tmp}" \
  nohup node dist/cli.js dev --port "$port" >"$log" 2>&1 </dev/null &
pid=$!
disown "$pid" 2>/dev/null || true

for _ in $(seq 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/" || true)
  [ "$code" = 200 ] && { echo "Viewer on :$port is pid $pid, serving 200 (log $log)"; exit 0; }
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.5
done
echo "restart-viewer: the viewer on :$port didn't come up; last lines of $log:" >&2
tail -20 "$log" >&2
exit 1
