#!/usr/bin/env node
// Release-time helpers for the desktop app's automatic updates (desktop/src/update.rs).
// Used by .github/workflows/release.yml and scripts/release-mac.sh.
//
//   node scripts/updater.mjs config <out.json>
//     Writes a Tauri config to merge into a release build (`tauri build --config <out.json>`):
//     it turns on the signed .app.tar.gz update bundle and gives the app the updater's public
//     key (from TAURI_UPDATER_PUBKEY, or the file TAURI_UPDATER_PUBKEY_FILE) and where to look
//     for updates. Builds without it (cargo run, arteffect-dev) don't update themselves.
//
//   node scripts/updater.mjs manifest <tag> <bundle.app.tar.gz.sig> <asset name> <out latest.json>
//     Writes the latest.json the app polls, pointing every Mac at the universal update bundle
//     uploaded to release <tag> as <asset name>.
import { readFileSync, writeFileSync } from 'node:fs';

export const REPO = 'chasetherapper/arteffect';
/** Where the app looks for updates: always the newest published (not draft) release. */
export const ENDPOINT = `https://github.com/${REPO}/releases/latest/download/latest.json`;
/** The updater's names for Macs; one universal bundle serves both. */
export const MAC_TARGETS = ['darwin-aarch64', 'darwin-x86_64'];

export function updaterConfig(pubkey) {
  const key = String(pubkey || '').trim();
  if (!key) throw new Error('No updater public key: set TAURI_UPDATER_PUBKEY (run scripts/updater-key.sh once to make one)');
  return { bundle: { createUpdaterArtifacts: true }, plugins: { updater: { pubkey: key, endpoints: [ENDPOINT] } } };
}

export function manifest({ tag, signature, asset, notes, date = new Date() }) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`Not a release tag: ${tag}`);
  const sig = String(signature || '').trim();
  if (!sig) throw new Error('Empty update signature');
  const url = `https://github.com/${REPO}/releases/download/${tag}/${encodeURIComponent(asset)}`;
  return {
    version: tag.slice(1),
    notes: notes || `arteffect ${tag}`,
    pub_date: date.toISOString(),
    platforms: Object.fromEntries(MAC_TARGETS.map((t) => [t, { signature: sig, url }])),
  };
}

const write = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n');

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === 'config' && args.length === 1) {
      const file = process.env.TAURI_UPDATER_PUBKEY_FILE;
      write(args[0], updaterConfig(file ? readFileSync(file, 'utf8') : process.env.TAURI_UPDATER_PUBKEY));
    } else if (cmd === 'manifest' && args.length === 4) {
      const [tag, sigFile, asset, out] = args;
      write(out, manifest({ tag, signature: readFileSync(sigFile, 'utf8'), asset }));
    } else {
      console.error('usage: updater.mjs config <out.json> | manifest <tag> <sig file> <asset name> <out.json>');
      process.exit(2);
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
