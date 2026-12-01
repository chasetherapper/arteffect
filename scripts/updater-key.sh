#!/usr/bin/env bash
# One-time setup for the desktop app's automatic updates. Run it on your Mac:
#
#   scripts/updater-key.sh
#
# Makes the key that signs app updates (~/.tauri/arteffect-updater.key, with a random password
# kept in your login Keychain as "arteffect-updater-key"), then hands it to the release
# workflow as repository secrets, and its public key as a repository variable. The private key
# and password never leave this Mac except into GitHub's encrypted secrets, and nothing here
# prints them.
#
# Running it again reuses the existing key and just sets the secrets again. Back the key file
# and the password up (a password manager is fine): installed apps only accept updates signed
# with this key, so losing it means everyone has to download the next version by hand.
set -euo pipefail
REPO=chasetherapper/arteffect
KEY=${UPDATER_KEY:-$HOME/.tauri/arteffect-updater.key}
ITEM=arteffect-updater-key
cd "$(git rev-parse --show-toplevel)"

command -v gh >/dev/null || { echo "Needs the GitHub CLI (gh), signed in." >&2; exit 1; }
if [ -f "$KEY" ]; then
  echo "Using the existing key at $KEY"
  security find-generic-password -s "$ITEM" -w >/dev/null 2>&1 \
    || { echo "No Keychain item \"$ITEM\" holds its password." >&2; exit 1; }
else
  mkdir -p "$(dirname "$KEY")"
  chmod 700 "$(dirname "$KEY")"
  pass=$(openssl rand -base64 32)
  # -U updates the item if one is left over from an earlier key.
  security add-generic-password -U -a "$USER" -s "$ITEM" -l "arteffect updater signing key password" -w "$pass"
  npx --yes @tauri-apps/cli@2 signer generate --ci -w "$KEY" -p "$pass" >/dev/null
  unset pass
  chmod 600 "$KEY"
  echo "Made $KEY (password in Keychain: $ITEM)"
fi

gh secret set TAURI_SIGNING_PRIVATE_KEY -R "$REPO" < "$KEY"
security find-generic-password -s "$ITEM" -w | tr -d '\n' | gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD -R "$REPO"
gh variable set TAURI_UPDATER_PUBKEY -R "$REPO" --body "$(cat "$KEY.pub")"
echo "Set TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD and TAURI_UPDATER_PUBKEY on $REPO."
echo "Back up $KEY and the \"$ITEM\" Keychain password somewhere safe."
