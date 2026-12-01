#!/usr/bin/env bash
# Builds the desktop app from this checkout as "arteffect-dev" and installs it to
# ~/Applications/arteffect-dev.app, replacing the previous dev build. It has its own bundle id,
# so it runs next to the released arteffect.app without either one taking over the other.
set -euo pipefail
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"
cd "$(git rev-parse --show-toplevel)/desktop"
npx --yes @tauri-apps/cli@2 build --config tauri.dev.conf.json --bundles app
mkdir -p "$HOME/Applications"
rm -rf "$HOME/Applications/arteffect-dev.app"
ditto target/release/bundle/macos/arteffect-dev.app "$HOME/Applications/arteffect-dev.app"
# Drop the build copy so Launchpad and Spotlight only list the installed one.
rm -rf target/release/bundle/macos/arteffect-dev.app
echo "Installed $HOME/Applications/arteffect-dev.app"
