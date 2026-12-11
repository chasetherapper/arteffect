#!/usr/bin/env bash
# Builds the desktop app from this checkout as "arteffect-dev" and installs it to
# ~/Applications/arteffect-dev.app, replacing the previous dev build. It has its own bundle id,
# so it runs next to the released arteffect.app without either one taking over the other.
#
# The bundle carries the session daemon (arteffect-session) in Contents/MacOS, as releases do,
# so the app's terminals work. It is built for this Mac only, and the static Linux servers that
# SSH hosts get are left out unless $ARTEFFECT_PREBUILT_SERVERS names a folder holding them
# (releases build those with zig; see scripts/build-sidecar.mjs).
set -euo pipefail
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"
root="$(git rev-parse --show-toplevel)"
cd "$root"

# The cargo workspace (root Cargo.toml) builds into one target dir, normally <repo>/target.
target_dir="$(cargo metadata --format-version 1 --no-deps | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).target_directory')"
triple="$(rustc -vV | sed -n 's/^host: //p')"

# The daemon, where Tauri's externalBin looks for it: desktop/binaries/arteffect-session-<triple>.
# The bundler copies it into Contents/MacOS (triple stripped) and signs it with the app.
cargo build --release --locked -p arteffect-session
mkdir -p desktop/binaries
install -m 755 "$target_dir/release/arteffect-session" "desktop/binaries/arteffect-session-$triple"

bundle_conf='{"bundle":{"externalBin":["binaries/arteffect-session"]}}'
if [ -n "${ARTEFFECT_PREBUILT_SERVERS:-}" ]; then
  rm -rf desktop/servers
  mkdir -p desktop/servers
  for s in arteffect-session-linux-x86_64-musl arteffect-session-linux-aarch64-musl; do
    install -m 755 "$ARTEFFECT_PREBUILT_SERVERS/$s" "desktop/servers/$s"
  done
  bundle_conf='{"bundle":{"externalBin":["binaries/arteffect-session"],"resources":{"servers/*":"servers/"}}}'
fi

cd desktop
npx --yes @tauri-apps/cli@2 build --config tauri.dev.conf.json --config "$bundle_conf" --bundles app

built="$target_dir/release/bundle/macos/arteffect-dev.app"
if [ ! -x "$built/Contents/MacOS/arteffect-session" ]; then
  echo "install-dev-app: $built has no Contents/MacOS/arteffect-session; leaving the installed app alone" >&2
  exit 1
fi

# Swap only once the new bundle is known good, so a failed build never leaves no app behind.
mkdir -p "$HOME/Applications"
dest="$HOME/Applications/arteffect-dev.app"
rm -rf "$dest.new"
ditto "$built" "$dest.new"
rm -rf "$dest"
mv "$dest.new" "$dest"
# Drop the build copy so Launchpad and Spotlight only list the installed one.
rm -rf "$built"
echo "Installed $dest"
