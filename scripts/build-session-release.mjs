// Builds the release binaries of the session daemon (crates/session, `arteffect-session`) that
// SSH remote workspaces install on the far machine, plus the sha256 manifest the installer
// checks them against (tty7-core's daemon/install/checksums.rs: "<hex>  <name>" per line).
//
// .github/workflows/release.yml builds the two Linux servers with this once per release; the app
// bundles them (build-sidecar.mjs) and the release attaches the same files with this manifest.
//
// The binaries must run on any machine they land on, so:
//   Linux: static musl, x86_64 and aarch64, built with cargo-zigbuild (zig is the C compiler
//          and musl sysroot; aws-lc-sys and bundled SQLite need one). As in upstream tty7's
//          release.yml. tty7-core's `gssapi` feature stays off (`-p arteffect-session` never
//          turns it on), since libgssapi binds the system krb5 and can't link under musl.
//   macOS: aarch64 and x86_64 (one per arch, as `asset_for_uname` maps `uname -sm`), linking
//          only what macOS ships, ad-hoc signed (arm64 won't exec an unsigned binary). Built
//          by hand only: releases carry no Mac servers, since a Mac host gets the .app's own
//          universal arteffect-session (D68, D79).
// Names are flat and version-free; the release tag in the URL carries the version.
//
//   node scripts/build-session-release.mjs                 every target this host can build
//   node scripts/build-session-release.mjs --target x86_64-unknown-linux-musl [--target ...]
//   node scripts/build-session-release.mjs --out <dir>     default: <cargo target dir>/session-release
//   node scripts/build-session-release.mjs --checksums-only --out <dir>
//                                                          (re)write the manifest over <dir>
//   node scripts/build-session-release.mjs --dev           the Linux musl servers whose tools
//                                                          are here, skipping (not failing) the
//                                                          rest; what `npm run dev` runs (D68)
//
// The app installs these on SSH hosts in preference to its own build (D68): the daemon looks for
// them beside its binary, and <cargo target dir>/session-release is one of the places it looks,
// so a dev build finds what this script writes there by default.
//
// Linux targets need: rustup target add x86_64-unknown-linux-musl aarch64-unknown-linux-musl,
// cargo install --locked cargo-zigbuild, and zig (0.16) on PATH, or $CARGO_ZIGBUILD_ZIG_PATH set
// to it, or unpacked as ~/.local/share/zig/<any>/zig. They build on a Mac the same way.
// macOS needs: rustup target add aarch64-apple-darwin x86_64-apple-darwin, and Xcode's tools.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { arch, homedir, platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The published names. Keep in step with the installer's constants (tty7-core
// daemon/install/asset.rs, which still says tty7-server-*) and .github/workflows/release.yml.
const PREFIX = 'arteffect-session';
const CHECKSUMS = `${PREFIX}-checksums.txt`;
const TARGETS = {
  'x86_64-unknown-linux-musl': { asset: `${PREFIX}-linux-x86_64-musl`, os: 'linux', arch: 'x64' },
  'aarch64-unknown-linux-musl': { asset: `${PREFIX}-linux-aarch64-musl`, os: 'linux', arch: 'arm64' },
  'x86_64-apple-darwin': { asset: `${PREFIX}-macos-x86_64`, os: 'darwin', arch: 'x64' },
  'aarch64-apple-darwin': { asset: `${PREFIX}-macos-aarch64`, os: 'darwin', arch: 'arm64' },
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', ...opts });
const fail = (msg) => {
  console.error(`build-session-release: ${msg}`);
  process.exit(1);
};

const argv = process.argv.slice(2);
const values = (name) => argv.flatMap((a, i) => (a === name && argv[i + 1] ? argv[i + 1].split(',') : []));
const checksumsOnly = argv.includes('--checksums-only');
const dev = argv.includes('--dev');

// Asked only when needed: --checksums-only --out runs where there is no Rust toolchain.
let targetDir;
const cargoTarget = () =>
  (targetDir ??= JSON.parse(run('cargo', ['metadata', '--format-version', '1', '--no-deps'])).target_directory);
const outDir = resolve(values('--out')[0] ?? join(cargoTarget(), 'session-release'));

// "<sha256 hex>  <name>", one line per asset, sorted by name: GNU sha256sum's format, which
// `sha256sum -c` and tty7-core's checksums::expected_digest both read.
function writeChecksums(dir) {
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.startsWith(`${PREFIX}-`) && e.name !== CHECKSUMS && !e.name.includes('.tmp-'))
    .map((e) => e.name)
    .sort();
  if (!names.length) fail(`no ${PREFIX}-* assets in ${dir}`);
  const sha = (name) => createHash('sha256').update(readFileSync(join(dir, name))).digest('hex');
  const manifest = names.map((n) => `${sha(n)}  ${n}\n`).join('');
  writeFileSync(join(dir, CHECKSUMS), manifest);
  // Read it back the way the installer will: every listed asset must match its bytes.
  for (const line of readFileSync(join(dir, CHECKSUMS), 'utf8').trim().split('\n')) {
    const [digest, name] = line.split(/\s+/);
    if (sha(name) !== digest) fail(`${CHECKSUMS} does not verify ${name}`);
  }
  console.log(`\n${join(dir, CHECKSUMS)}:\n${manifest}`);
}

if (checksumsOnly) {
  writeChecksums(outDir);
  process.exit(0);
}

const host = platform();
const hostArch = arch();
const has = (cmd, args = ['--version']) => spawnSync(cmd, args, { stdio: 'ignore' }).status === 0;

// zig for cargo-zigbuild: PATH, $CARGO_ZIGBUILD_ZIG_PATH, else the newest ~/.local/share/zig/*/zig
// (where a tarball from ziglang.org is commonly unpacked; it needn't be on PATH).
function findZig() {
  if (process.env.CARGO_ZIGBUILD_ZIG_PATH) return process.env.CARGO_ZIGBUILD_ZIG_PATH;
  if (has('zig', ['version'])) return 'zig';
  const base = join(homedir(), '.local', 'share', 'zig');
  if (!existsSync(base)) return null;
  const found = readdirSync(base)
    .map((d) => join(base, d, 'zig'))
    .filter((z) => existsSync(z) && has(z, ['version']))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return found[0] ?? null;
}

let targets = values('--target');
if (!targets.length) targets = Object.keys(TARGETS).filter((t) => TARGETS[t].os === (dev ? 'linux' : host));
if (!targets.length) fail(`no release targets build on ${host}; pass --target`);
for (const t of targets) {
  if (!TARGETS[t]) fail(`unknown target ${t} (one of: ${Object.keys(TARGETS).join(', ')})`);
  if (TARGETS[t].os === 'darwin' && host !== 'darwin') fail(`${t} needs a Mac (Apple's SDK and codesign)`);
}

// --dev: build what this machine has the tools for, say what's missing, never fail the dev loop.
const skip = (why) => {
  console.log(`build-session-release: skipped (${why}); remote installs use this computer's own build where they can`);
  process.exit(0);
};
const installed = run('rustup', ['target', 'list', '--installed']).split('\n');
const missing = targets.filter((t) => !installed.includes(t));
if (missing.length && dev) {
  targets = targets.filter((t) => installed.includes(t));
  if (!targets.length) skip(`rustup target add ${missing.join(' ')}`);
} else if (missing.length) fail(`missing rust targets; run: rustup target add ${missing.join(' ')}`);
const env = { ...process.env };
if (targets.some((t) => TARGETS[t].os === 'linux')) {
  const why = !has('cargo', ['zigbuild', '--help'])
    ? 'needs cargo-zigbuild: cargo install --locked cargo-zigbuild'
    : !findZig() && 'needs zig (0.16 is what CI uses) on PATH, or CARGO_ZIGBUILD_ZIG_PATH set to it';
  if (why && dev) skip(why);
  if (why) fail(why);
  // On PATH (as in CI) cargo-zigbuild finds it itself; otherwise tell it where.
  const zig = findZig();
  if (zig !== 'zig') env.CARGO_ZIGBUILD_ZIG_PATH = zig;
}

// Static means no PT_INTERP (no dynamic loader asked for) and no DT_NEEDED libraries. Read from
// the ELF itself rather than readelf, which a Mac doesn't have.
function elfDeps(file) {
  const b = readFileSync(file);
  if (b.readUInt32BE(0) !== 0x7f454c46 || b[4] !== 2 || b[5] !== 1) fail(`${file} is not a 64-bit little-endian ELF`);
  const phoff = Number(b.readBigUInt64LE(0x20));
  const phentsize = b.readUInt16LE(0x36);
  const phnum = b.readUInt16LE(0x38);
  let interp = false;
  let needed = 0;
  for (let i = 0; i < phnum; i++) {
    const ph = phoff + i * phentsize;
    const type = b.readUInt32LE(ph);
    const off = Number(b.readBigUInt64LE(ph + 8));
    const size = Number(b.readBigUInt64LE(ph + 32));
    if (type === 3) interp = true; // PT_INTERP
    if (type === 2) {
      // PT_DYNAMIC: a static-pie has one, with no DT_NEEDED (1) entries.
      for (let d = off; d + 16 <= off + size; d += 16) {
        const tag = b.readBigUInt64LE(d);
        if (tag === 0n) break;
        if (tag === 1n) needed++;
      }
    }
  }
  return { interp, needed };
}

// Only our own names, and only the ones being built: anything else in the folder is left alone.
mkdirSync(outDir, { recursive: true });
for (const t of targets) rmSync(join(outDir, TARGETS[t].asset), { force: true });
rmSync(join(outDir, CHECKSUMS), { force: true });

for (const t of targets) {
  const { asset, os, arch: tArch } = TARGETS[t];
  console.log(`\n== ${t} -> ${asset}`);
  // -p keeps feature unification to this package: the desktop app's features (and any that
  // could pull in gssapi) never reach the server build. --locked: ship the lockfile's set.
  const build = ['build', '--release', '--locked', '-p', 'arteffect-session', '--target', t];
  if (os === 'linux') build[0] = 'zigbuild';
  run('cargo', build, { stdio: 'inherit', env });
  const bin = join(cargoTarget(), t, 'release', 'arteffect-session');
  const out = join(outDir, asset);
  // Through a temp name: a daemon installing from this folder never reads half a file.
  const tmp = `${out}.tmp-${process.pid}`;
  copyFileSync(bin, tmp);
  chmodSync(tmp, 0o755);

  if (os === 'linux') {
    const { interp, needed } = elfDeps(tmp);
    if (interp) fail(`${asset} asks for a dynamic loader: not a static build`);
    if (needed) fail(`${asset} needs shared libraries`);
  }
  renameSync(tmp, out);
  if (os !== 'linux') {
    // Ad-hoc, no identity: the linker signs arm64 itself but leaves x86_64 bare, and x86_64 is
    // what a Rosetta shell on Apple silicon asks for. The installer writes the file over SFTP,
    // which sets no quarantine flag, so Gatekeeper never sees it and notarizing buys nothing.
    run('codesign', ['--force', '--sign', '-', out], { stdio: 'inherit' });
    run('codesign', ['-v', out]);
    const stray = run('otool', ['-L', out])
      .split('\n')
      .slice(1)
      .map((l) => l.trim().split(' ')[0])
      .filter((l) => l && !/^(\/usr\/lib\/|\/System\/Library\/)/.test(l));
    if (stray.length) fail(`${asset} links libraries macOS doesn't ship: ${stray.join(', ')}`);
  }

  // Run it where this host can: natively, or an aarch64 Linux binary under qemu-user.
  let runner = null;
  if (os === host && tArch === hostArch) runner = [out];
  else if (os === 'darwin' && host === 'darwin' && tArch === 'x64' && has('arch', ['-x86_64', '/usr/bin/true']))
    runner = ['arch', '-x86_64', out];
  else if (os === 'linux' && host === 'linux' && tArch === 'arm64' && has('qemu-aarch64', ['-version']))
    runner = ['qemu-aarch64', out];
  if (runner) {
    const version = run(runner[0], [...runner.slice(1), '--version']).trim();
    if (!version.startsWith('arteffect-session ')) fail(`${asset} --version said ${JSON.stringify(version)}`);
    console.log(`${asset}: ${version}`);
  } else {
    console.log(`${asset}: not run (this host can't execute ${t})`);
  }
  console.log(`${asset}: ${(readFileSync(out).length / 1048576).toFixed(1)} MiB`);
}

writeChecksums(outDir);
