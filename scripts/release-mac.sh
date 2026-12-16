#!/usr/bin/env bash
# Build, sign, notarize and attach the macOS desktop app to a draft GitHub Release, on this Mac.
# The fallback for when GitHub's macOS runners won't pick up .github/workflows/release.yml; it
# attaches the same set of assets.
#
#   scripts/release-mac.sh v0.1.0
#
# The app is built with desktop/tauri.bundle.conf.json, so it carries the session daemon
# (Contents/MacOS/arteffect-session, signed and notarized with the app) and the static Linux
# servers SSH hosts get (Contents/Resources/servers/). Those servers come from
# $ARTEFFECT_PREBUILT_SERVERS when set (a folder with arteffect-session-linux-{x86_64,aarch64}-musl,
# e.g. a CI run's "servers" artifact; checked against its arteffect-session-checksums.txt if it
# has one), else are built here by scripts/build-session-release.mjs (needs cargo-zigbuild, zig
# and the two *-unknown-linux-musl rust targets). Without either it stops before building. The
# same files and their checksums are attached to the release, after checking the built .app
# holds exactly those bytes (scripts/check-bundle.mjs).
#
# Needs: Rust (rustup), Node, gh signed in, the "Developer ID Application" certificate in your
# keychain, and the App Store Connect API key (.p8) used for notarization. The key id is read
# from the AuthKey_<id>.p8 file name; the issuer id is asked for once (unless APPLE_API_ISSUER is set)
# and then kept in the login Keychain.
# Also the updater signing key that scripts/updater-key.sh made (~/.tauri/arteffect-updater.key,
# password in the login Keychain), so the release carries a signed update and latest.json.
set -euo pipefail
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"  # rustup installs that may not be on PATH

TAG=${1:?usage: scripts/release-mac.sh vX.Y.Z}
REPO=chasetherapper/arteffect
cd "$(git rev-parse --show-toplevel)"  # run it from anywhere inside the checkout

git fetch -q origin tag "$TAG"
if ! git diff --quiet "$TAG" -- desktop crates scripts Cargo.toml Cargo.lock ":!desktop/README.md"; then
  echo "desktop/, crates/, scripts/ or the Cargo files here differ from $TAG. Check out $TAG (or main at that commit) first." >&2
  exit 1
fi
want=${TAG#v}
for v in "$(node -p "require('./package.json').version")" \
         "$(node -p "require('./desktop/tauri.conf.json').version")" \
         "$(sed -n 's/^version = "\(.*\)"/\1/p' desktop/Cargo.toml | head -1)" \
         "$(sed -n 's/^version = "\(.*\)"/\1/p' crates/session/Cargo.toml | head -1)"; do
  [ "$v" = "$want" ] || { echo "Version $v doesn't match $TAG" >&2; exit 1; }
done

APPLE_SIGNING_IDENTITY=${APPLE_SIGNING_IDENTITY:-$(security find-identity -v -p codesigning \
  | sed -n 's/.*"\(Developer ID Application:[^"]*\)".*/\1/p' | head -1)}
[ -n "$APPLE_SIGNING_IDENTITY" ] || { echo "No Developer ID Application certificate in the keychain." >&2; exit 1; }
APPLE_API_KEY_PATH=${APPLE_API_KEY_PATH:-$(ls -t ~/Downloads/AuthKey_*.p8 ~/.appstoreconnect/private_keys/AuthKey_*.p8 2>/dev/null | head -1 || true)}
[ -n "$APPLE_API_KEY_PATH" ] || { echo "Set APPLE_API_KEY_PATH to your AuthKey_<id>.p8." >&2; exit 1; }
APPLE_API_KEY=${APPLE_API_KEY:-$(basename "$APPLE_API_KEY_PATH" .p8 | sed 's/^AuthKey_//')}
# The issuer id is kept in the login Keychain after the first run, so later runs don't stop to ask.
APPLE_API_ISSUER=${APPLE_API_ISSUER:-$(security find-generic-password -s arteffect-apple-api-issuer -w 2>/dev/null || true)}
if [ -z "$APPLE_API_ISSUER" ]; then
  read -r -p "App Store Connect issuer id (Users and Access > Integrations): " APPLE_API_ISSUER
  security add-generic-password -U -s arteffect-apple-api-issuer -a "$USER" -w "$APPLE_API_ISSUER" \
    && echo "Saved the issuer id in the login Keychain (arteffect-apple-api-issuer)."
fi
export APPLE_SIGNING_IDENTITY APPLE_API_KEY_PATH APPLE_API_KEY APPLE_API_ISSUER

UPDATER_KEY=${UPDATER_KEY:-$HOME/.tauri/arteffect-updater.key}
[ -f "$UPDATER_KEY" ] && [ -f "$UPDATER_KEY.pub" ] || { echo "No updater key at $UPDATER_KEY. Run scripts/updater-key.sh first." >&2; exit 1; }
TAURI_SIGNING_PRIVATE_KEY=$(cat "$UPDATER_KEY")
TAURI_SIGNING_PRIVATE_KEY_PASSWORD=${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-$(security find-generic-password -s arteffect-updater-key -w)}
export TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD
echo "Signing as: $APPLE_SIGNING_IDENTITY"
echo "Notarizing with key $APPLE_API_KEY"

rustup target add aarch64-apple-darwin x86_64-apple-darwin >/dev/null
dist=$(mktemp -d)

# The static Linux servers: built once here (or given), bundled and attached as the same bytes.
servers="$dist/servers"
mkdir -p "$servers"
SERVER_ASSETS=(arteffect-session-linux-x86_64-musl arteffect-session-linux-aarch64-musl)
if [ -n "${ARTEFFECT_PREBUILT_SERVERS:-}" ]; then
  for a in "${SERVER_ASSETS[@]}"; do
    [ -f "$ARTEFFECT_PREBUILT_SERVERS/$a" ] || { echo "ARTEFFECT_PREBUILT_SERVERS ($ARTEFFECT_PREBUILT_SERVERS) has no $a." >&2; exit 1; }
    cp "$ARTEFFECT_PREBUILT_SERVERS/$a" "$servers/" && chmod 755 "$servers/$a"
  done
  if [ -f "$ARTEFFECT_PREBUILT_SERVERS/arteffect-session-checksums.txt" ]; then
    (cd "$servers" && grep -E -- '-linux-' "$ARTEFFECT_PREBUILT_SERVERS/arteffect-session-checksums.txt" | shasum -a 256 -c -) \
      || { echo "The servers in $ARTEFFECT_PREBUILT_SERVERS don't match its checksums file." >&2; exit 1; }
  fi
else
  echo "Building the static Linux servers (set ARTEFFECT_PREBUILT_SERVERS to use ones already built)"
  node scripts/build-session-release.mjs --target x86_64-unknown-linux-musl,aarch64-unknown-linux-musl --out "$servers" \
    || { echo "Couldn't build the Linux servers; the app can't ship without them. Install what build-session-release.mjs asks for above, or set ARTEFFECT_PREBUILT_SERVERS." >&2; exit 1; }
fi
node scripts/build-session-release.mjs --checksums-only --out "$servers" >/dev/null
for a in "${SERVER_ASSETS[@]}"; do
  [ -s "$servers/$a" ] || { echo "No $a: the app can't ship without it." >&2; exit 1; }
done
# build-sidecar.mjs (tauri.bundle.conf.json's beforeBuildCommand) copies these into desktop/servers/.
export ARTEFFECT_PREBUILT_SERVERS="$servers"

TAURI_UPDATER_PUBKEY_FILE="$UPDATER_KEY.pub" node scripts/updater.mjs config "$dist/updater.conf.json"
(cd desktop && npx --yes @tauri-apps/cli@2 build --target universal-apple-darwin --bundles app,dmg \
  --config tauri.bundle.conf.json --config "$dist/updater.conf.json")
rm "$dist/updater.conf.json"

# One cargo workspace at the repo root (D14), so bundles land in its target dir, not desktop/target.
target_dir=$(cargo metadata --format-version 1 --no-deps | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).target_directory))')
out=$target_dir/universal-apple-darwin/release/bundle
dmg=$(ls "$out"/dmg/*.dmg | head -1)
cp "$dmg" "$dist/"
cp "$dmg" "$dist/arteffect-macos.dmg"
# The signed update bundle the build made, and the latest.json that points installed apps at it.
cp "$out/macos/arteffect.app.tar.gz" "$dist/arteffect_universal.app.tar.gz"
cp "$out/macos/arteffect.app.tar.gz.sig" "$dist/arteffect_universal.app.tar.gz.sig"
node scripts/updater.mjs manifest "$TAG" "$dist/arteffect_universal.app.tar.gz.sig" arteffect_universal.app.tar.gz "$dist/latest.json"

echo "Checking the daemon and servers inside the app"
node scripts/check-bundle.mjs "$out/macos/arteffect.app" "$servers"
lipo -archs "$out/macos/arteffect.app/Contents/MacOS/arteffect-session"
echo "Checking the signature and notarization ticket"
codesign --verify --deep --strict "$out/macos/arteffect.app"
xcrun stapler validate "$out/macos/arteffect.app"
spctl -a -vv "$out/macos/arteffect.app"

if ! gh release view "$TAG" -R "$REPO" >/dev/null 2>&1; then
  gh release create "$TAG" -R "$REPO" --draft --verify-tag --title "arteffect $TAG" --notes \
"The arteffect desktop app for macOS (Apple silicon and Intel).

The app runs the \`arteffect\` CLI's viewer, so install the CLI too (\`npm i -g arteffect\`, Node 22+).

\`arteffect-session-linux-*-musl\` are the static session servers the app installs on Linux hosts you open terminals on over SSH. The app already carries them; they are here to install by hand or to check against \`arteffect-session-checksums.txt\`."
fi
gh release upload "$TAG" -R "$REPO" --clobber "$dist"/*.dmg "$dist"/arteffect_universal.app.tar.gz* "$dist/latest.json" "$servers"/arteffect-session-*
# The bundles are uploaded now; drop them so Launchpad doesn't list a second arteffect.
rm -rf "$out/macos/arteffect.app" "$out/dmg"
gh release view "$TAG" -R "$REPO" --json url,isDraft,assets --jq '"\(.url) draft=\(.isDraft)\n" + ([.assets[].name] | join("\n"))'
