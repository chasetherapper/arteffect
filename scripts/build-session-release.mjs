// Builds the release binaries of the session daemon (crates/session, `arteffect-session`) that
// SSH remote workspaces install on the far machine, plus the sha256 manifest the installer
// checks them against (tty7-core's daemon/install/checksums.rs: "<hex>  <name>" per line).
//
// The binaries must run on any machine they land on, so:
//   Linux: static musl, x86_64 and aarch64, built with cargo-zigbuild (zig is the C compiler
//          and musl sysroot; aws-lc-sys and bundled SQLite need one). As in upstream tty7's
//          release.yml. tty7-core's `gssapi` feature stays off (`-p arteffect-session` never
//          turns it on), since libgssapi binds the system krb5 and can't link under musl.
//   macOS: aarch64 and x86_64 (one per arch, as `asset_for_uname` maps `uname -sm`), linking
//          only what macOS ships, ad-hoc signed (arm64 won't exec an unsigned binary).
// Names are flat and version-free; the release tag in the URL carries the version.
//
//   node scripts/build-session-release.mjs                 every target this host can build
//   node scripts/build-session-release.mjs --target x86_64-unknown-linux-musl [--target ...]
//   node scripts/build-session-release.mjs --out <dir>     default: <cargo target dir>/session-release
//   node scripts/build-session-release.mjs --checksums-only --out <dir>
//                                                          (re)write the manifest over <dir>
//
// Linux needs: rustup target add x86_64-unknown-linux-musl aarch64-unknown-linux-musl,
// cargo install --locked cargo-zigbuild, and zig on PATH (or $CARGO_ZIGBUILD_ZIG_PATH).
// macOS needs: rustup target add aarch64-apple-darwin x86_64-apple-darwin, and Xcode's tools.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { arch, platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The published names. Keep in step with the installer's constants (tty7-core
// daemon/install/asset.rs, which still says tty7-server-*: see .github/workflows/session-release.yml).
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

// Asked only when needed: --checksums-only --out runs where there is no Rust toolchain.
let targetDir;
const cargoTarget = () =>
  (targetDir ??= JSON.parse(run('cargo', ['metadata', '--format-version', '1', '--no-deps'])).target_directory);
const outDir = resolve(values('--out')[0] ?? join(cargoTarget(), 'session-release'));

// "<sha256 hex>  <name>", one line per asset, sorted by name: GNU sha256sum's format, which
// `sha256sum -c` and tty7-core's checksums::expected_digest both read.
function writeChecksums(dir) {
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.startsWith(`${PREFIX}-`) && e.name !== CHECKSUMS)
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
let targets = values('--target');
if (!targets.length) targets = Object.keys(TARGETS).filter((t) => TARGETS[t].os === host);
if (!targets.length) fail(`no release targets build on ${host}; pass --target`);
for (const t of targets) {
  if (!TARGETS[t]) fail(`unknown target ${t} (one of: ${Object.keys(TARGETS).join(', ')})`);
  if (TARGETS[t].os === 'darwin' && host !== 'darwin') fail(`${t} needs a Mac (Apple's SDK and codesign)`);
}

const has = (cmd, args = ['--version']) => spawnSync(cmd, args, { stdio: 'ignore' }).status === 0;
const installed = run('rustup', ['target', 'list', '--installed']).split('\n');
const missing = targets.filter((t) => !installed.includes(t));
if (missing.length) fail(`missing rust targets; run: rustup target add ${missing.join(' ')}`);
if (targets.some((t) => TARGETS[t].os === 'linux')) {
  if (!has('cargo', ['zigbuild', '--help'])) fail('needs cargo-zigbuild: cargo install --locked cargo-zigbuild');
  if (!process.env.CARGO_ZIGBUILD_ZIG_PATH && !has('zig', ['version']))
    fail('needs zig (0.16 is what CI uses) on PATH, or CARGO_ZIGBUILD_ZIG_PATH set to it');
}

// Only our own names: anything else a person keeps in the folder is left alone.
mkdirSync(outDir, { recursive: true });
for (const { asset } of Object.values(TARGETS)) rmSync(join(outDir, asset), { force: true });
rmSync(join(outDir, CHECKSUMS), { force: true });

for (const t of targets) {
  const { asset, os, arch: tArch } = TARGETS[t];
  console.log(`\n== ${t} -> ${asset}`);
  // -p keeps feature unification to this package: the desktop app's features (and any that
  // could pull in gssapi) never reach the server build. --locked: ship the lockfile's set.
  const build = ['build', '--release', '--locked', '-p', 'arteffect-session', '--target', t];
  if (os === 'linux') build[0] = 'zigbuild';
  run('cargo', build, { stdio: 'inherit' });
  const bin = join(cargoTarget(), t, 'release', 'arteffect-session');
  const out = join(outDir, asset);
  copyFileSync(bin, out);
  chmodSync(out, 0o755);

  if (os === 'linux') {
    // Static means no PT_INTERP (no dynamic loader asked for) and no DT_NEEDED libraries.
    if (/Requesting program interpreter/.test(run('readelf', ['-l', out])))
      fail(`${asset} asks for a dynamic loader: not a static build`);
    if (/\(NEEDED\)/.test(run('readelf', ['-d', out]))) fail(`${asset} needs shared libraries`);
  } else {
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
