#!/usr/bin/env bash
# Build, sign, notarize and attach the macOS desktop app to a draft GitHub Release, on this Mac.
# The fallback for when GitHub's macOS runners won't pick up .github/workflows/release.yml.
#
#   scripts/release-mac.sh v0.1.0
#
# Needs: Rust (rustup), Node, gh signed in, the "Developer ID Application" certificate in your
# keychain, and the App Store Connect API key (.p8) used for notarization. The key id is read
# from the AuthKey_<id>.p8 file name; the issuer id is asked for unless APPLE_API_ISSUER is set.
# Also the updater signing key that scripts/updater-key.sh made (~/.tauri/arteffect-updater.key,
# password in the login Keychain), so the release carries a signed update and latest.json.
set -euo pipefail
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"  # rustup installs that may not be on PATH

TAG=${1:?usage: scripts/release-mac.sh vX.Y.Z}
REPO=chasetherapper/arteffect
cd "$(git rev-parse --show-toplevel)"  # run it from anywhere inside the checkout

git fetch -q origin tag "$TAG"
if ! git diff --quiet "$TAG" -- desktop ":!desktop/README.md"; then
  echo "desktop/ here differs from $TAG. Check out $TAG (or main at that commit) first." >&2
  exit 1
fi
want=${TAG#v}
for v in "$(node -p "require('./package.json').version")" \
         "$(node -p "require('./desktop/tauri.conf.json').version")" \
         "$(sed -n 's/^version = "\(.*\)"/\1/p' desktop/Cargo.toml | head -1)"; do
  [ "$v" = "$want" ] || { echo "Version $v doesn't match $TAG" >&2; exit 1; }
done

APPLE_SIGNING_IDENTITY=${APPLE_SIGNING_IDENTITY:-$(security find-identity -v -p codesigning \
  | sed -n 's/.*"\(Developer ID Application:[^"]*\)".*/\1/p' | head -1)}
[ -n "$APPLE_SIGNING_IDENTITY" ] || { echo "No Developer ID Application certificate in the keychain." >&2; exit 1; }
APPLE_API_KEY_PATH=${APPLE_API_KEY_PATH:-$(ls -t ~/Downloads/AuthKey_*.p8 ~/.appstoreconnect/private_keys/AuthKey_*.p8 2>/dev/null | head -1 || true)}
[ -n "$APPLE_API_KEY_PATH" ] || { echo "Set APPLE_API_KEY_PATH to your AuthKey_<id>.p8." >&2; exit 1; }
APPLE_API_KEY=${APPLE_API_KEY:-$(basename "$APPLE_API_KEY_PATH" .p8 | sed 's/^AuthKey_//')}
if [ -z "${APPLE_API_ISSUER:-}" ]; then
  read -r -p "App Store Connect issuer id (Users and Access > Integrations): " APPLE_API_ISSUER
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
TAURI_UPDATER_PUBKEY_FILE="$UPDATER_KEY.pub" node scripts/updater.mjs config "$dist/updater.conf.json"
(cd desktop && npx --yes @tauri-apps/cli@2 build --target universal-apple-darwin --bundles app,dmg --config "$dist/updater.conf.json")
rm "$dist/updater.conf.json"

out=desktop/target/universal-apple-darwin/release/bundle
dmg=$(ls "$out"/dmg/*.dmg | head -1)
cp "$dmg" "$dist/"
cp "$dmg" "$dist/arteffect-macos.dmg"
# The signed update bundle the build made, and the latest.json that points installed apps at it.
cp "$out/macos/arteffect.app.tar.gz" "$dist/arteffect_universal.app.tar.gz"
cp "$out/macos/arteffect.app.tar.gz.sig" "$dist/arteffect_universal.app.tar.gz.sig"
node scripts/updater.mjs manifest "$TAG" "$dist/arteffect_universal.app.tar.gz.sig" arteffect_universal.app.tar.gz "$dist/latest.json"

echo "Checking the signature and notarization ticket"
codesign --verify --deep --strict "$out/macos/arteffect.app"
xcrun stapler validate "$out/macos/arteffect.app"
spctl -a -vv "$out/macos/arteffect.app"

if ! gh release view "$TAG" -R "$REPO" >/dev/null 2>&1; then
  gh release create "$TAG" -R "$REPO" --draft --verify-tag --title "arteffect $TAG" --notes \
"The arteffect desktop app for macOS (Apple silicon and Intel).

The app runs the \`arteffect\` CLI's viewer, so install the CLI too (\`npm i -g arteffect\`, Node 22+)."
fi
gh release upload "$TAG" -R "$REPO" --clobber "$dist"/*
# The bundles are uploaded now; drop them so Launchpad doesn't list a second arteffect.
rm -rf "$out/macos/arteffect.app" "$out/dmg"
gh release view "$TAG" -R "$REPO" --json url,isDraft,assets --jq '"\(.url) draft=\(.isDraft)\n" + ([.assets[].name] | join("\n"))'
