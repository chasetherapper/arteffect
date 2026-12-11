// Builds the session daemon (crates/session, binary `arteffect-session`) and copies it to
// desktop/binaries/arteffect-session-<target-triple>, where Tauri's `bundle.externalBin`
// looks for it. The bundler installs it next to arteffect-desktop with the triple stripped
// (usr/bin in the .deb/AppImage, Contents/MacOS in the .app), which is where
// `arteffect_session::session_bin()` finds it.
//
// Runs as beforeBuildCommand from desktop/tauri.bundle.conf.json, so only `cargo tauri build
// --config tauri.bundle.conf.json` needs it; plain `cargo build`/`cargo test` never see
// externalBin and don't need the file. By hand:
//   node scripts/build-sidecar.mjs [--target <triple>]
// The triple is --target, else $TAURI_ENV_TARGET_TRIPLE (set by the Tauri CLI), else the host.
//
// It also puts the static Linux servers that SSH hosts get (D68) in desktop/servers/, which the
// bundle ships as resources (tauri.bundle.conf.json): Contents/Resources/servers in the .app,
// /usr/lib/arteffect/servers in the .deb/.rpm/AppImage; the daemon looks there beside its binary.
// Built with scripts/build-session-release.mjs (cargo-zigbuild and zig, on Linux or a Mac), or
// copied from $ARTEFFECT_PREBUILT_SERVERS (a folder holding them, e.g. a release's assets).
// Releases always pass that: release.yml builds the servers once in a Linux job and hands the
// Mac job its "servers" artifact, and release-mac.sh builds them first, so the bundled bytes
// are the attached ones (scripts/check-bundle.mjs checks it). Only the
// Linux ones: a Mac host gets the .app's own universal arteffect-session (which covers both Mac
// arches and is signed with the app), so no unsigned Mach-O sits in the bundle to trip notarizing.
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { cwd: root, encoding: 'utf8', ...opts });

const argv = process.argv.slice(2);
const flag = argv.indexOf('--target');
const host = /^host: (\S+)$/m.exec(run('rustc', ['-vV']))[1];
const triple = (flag >= 0 && argv[flag + 1]) || process.env.TAURI_ENV_TARGET_TRIPLE || host;

const { target_directory: targetDir } = JSON.parse(
  run('cargo', ['metadata', '--format-version', '1', '--no-deps']),
);
const windows = triple.includes('windows');
const exe = `arteffect-session${windows ? '.exe' : ''}`;

// For the host, build without --target so it shares target/release (and its compiled
// dependencies) with the app build that follows; `cargo tauri build` does the same.
function build(t) {
  const args = ['build', '--release', '--locked', '-p', 'arteffect-session'];
  if (t !== host) args.push('--target', t);
  run('cargo', args, { stdio: 'inherit' });
  return t === host ? join(targetDir, 'release', exe) : join(targetDir, t, 'release', exe);
}

const outDir = join(root, 'desktop', 'binaries');
mkdirSync(outDir, { recursive: true });
const out = join(outDir, `arteffect-session-${triple}${windows ? '.exe' : ''}`);

if (triple === 'universal-apple-darwin') {
  // `cargo tauri build --target universal-apple-darwin` wants one fat binary.
  // It also builds each arch on its own, and tauri-build checks externalBin per arch
  // (binaries/arteffect-session-aarch64-apple-darwin and -x86_64-apple-darwin), so those go too.
  const arches = ['aarch64-apple-darwin', 'x86_64-apple-darwin'];
  const parts = arches.map(build);
  arches.forEach((t, i) => {
    const each = join(outDir, `arteffect-session-${t}`);
    copyFileSync(parts[i], each);
    chmodSync(each, 0o755);
  });
  run('lipo', ['-create', '-output', out, ...parts], { stdio: 'inherit' });
} else {
  copyFileSync(build(triple), out);
}
if (!windows) chmodSync(out, 0o755);
console.log(`sidecar: ${out}`);

const servers = join(root, 'desktop', 'servers');
const linux = { 'x86_64-unknown-linux-musl': 'arteffect-session-linux-x86_64-musl', 'aarch64-unknown-linux-musl': 'arteffect-session-linux-aarch64-musl' };
const prebuilt = process.env.ARTEFFECT_PREBUILT_SERVERS;
rmSync(servers, { recursive: true, force: true });
mkdirSync(servers, { recursive: true });
if (prebuilt) {
  for (const asset of Object.values(linux)) {
    const from = join(prebuilt, asset);
    if (!existsSync(from)) throw new Error(`ARTEFFECT_PREBUILT_SERVERS has no ${asset} (${from})`);
    copyFileSync(from, join(servers, asset));
    chmodSync(join(servers, asset), 0o755);
  }
} else {
  run(process.execPath, ['scripts/build-session-release.mjs', '--target', Object.keys(linux).join(','), '--out', servers], { stdio: 'inherit' });
}
console.log(`servers: ${servers}`);
