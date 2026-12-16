// This arteffect as a package for another computer (TTY7 M5, D83-D86). Remote exhibits run
// `arteffect dev --forwarded` on an SSH host, so the host needs an arteffect that speaks what
// this one expects. The desktop app (through the viewer's /api/self) and `arteffect self`
// describe this build, say whether npm's published arteffect would do over there, and pack
// this very build as an npm tarball, which the app copies to the host and installs with the
// person's consent. What gets packed is what runs here: the checkout's dist for a source build
// (built first if it has none), the installed package otherwise.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { buildInfo, type BuildInfo } from './health.js';
import { FORWARDED_PROTOCOL } from './remote-viewer.js';

export interface NpmCompare {
  /** npm's `latest`, when the registry answered. */
  latest?: string;
  /** npm has this exact build: `npm install -g arteffect@<version>` there gets it. */
  same: boolean;
  /** Why or why not, in words for the person. */
  note: string;
}

export interface SelfInfo {
  version: string;
  commit?: string;
  committedAt?: string;
  /** What a forwarded viewer of this build speaks (remote-viewer.ts FORWARDED_PROTOCOL). */
  forwarded: number;
  /** The package folder (the checkout, for a source build). */
  root: string;
  /** A source build: a git checkout, not a package installed from npm. */
  checkout: boolean;
  npm?: NpmCompare;
}

export interface Packed {
  file: string;
  name: string;
  size: number;
  sha256: string;
}

export function selfInfo(b: BuildInfo = buildInfo()): SelfInfo {
  const root = b.root ?? '';
  return { version: b.version, commit: b.commit, committedAt: b.committedAt, forwarded: FORWARDED_PROTOCOL, root, checkout: !!root && existsSync(join(root, '.git')) };
}

/** Numeric x.y.z order; a pre-release counts as below its release. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre] = v.replace(/^v/, '').split('-', 2);
    return { n: core.split('.').map((x) => Number(x) || 0), pre };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) if ((x.n[i] ?? 0) !== (y.n[i] ?? 0)) return (x.n[i] ?? 0) - (y.n[i] ?? 0);
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

/** The registry's packument, as far as this needs it. */
export interface Packument {
  'dist-tags'?: { latest?: string };
  versions?: Record<string, { gitHead?: string }>;
}

/**
 * The commit each npm release was built from, for releases published without a gitHead
 * (publish.yml packs a tarball, which npm sends without one; it sets gitHead since 0.2.1).
 * Read from each release tarball's dist/build-info.json; each is its version's tag (D96).
 */
const PUBLISHED_COMMITS: Record<string, string> = {
  '0.1.0': 'eb78b97e1ba605d244834440aa6f2f1ba1007ed8',
  '0.2.0': 'ba67a0a6d745eb76d4b7e1ac2a61e5904d6b5fd3',
};

/**
 * Whether npm's arteffect is this build, from the registry's answer (null: no answer). The same
 * version isn't enough: a build packed from a branch (as the app installs on a host, D86) has
 * the released version number, so an installed build counts as npm's only when its commit is
 * the one npm published, like a checkout (D96). Only a build with no commit stamp goes by version.
 */
export function npmCompare(info: SelfInfo, doc: Packument | null, error?: string): NpmCompare {
  const short = info.commit ? info.commit.slice(0, 7) : undefined;
  if (!doc) return { same: false, note: `Couldn't ask npm which arteffect it has${error ? ` (${error})` : ''}.` };
  const latest = doc['dist-tags']?.latest;
  const there = doc.versions?.[info.version];
  if (there) {
    const head = there.gitHead || PUBLISHED_COMMITS[info.version];
    const same = info.commit ? !!head && head === info.commit : !info.checkout;
    if (same) return { latest, same: true, note: `npm has this build: arteffect@${info.version}.` };
    if (!head) return { latest, same: false, note: `npm's arteffect@${info.version} may not be this build: npm doesn't say which commit it was built from, and this one is ${short ?? 'unknown'}.` };
    return { latest, same: false, note: `npm's arteffect@${info.version} won't do: this is a development build (${short ?? 'unknown commit'}) that npm doesn't have.` };
  }
  if (latest && compareVersions(latest, info.version) < 0) return { latest, same: false, note: `npm's arteffect won't do: its latest is ${latest}, older than this app's ${info.version}.` };
  return { latest, same: false, note: `npm has no arteffect ${info.version}${latest ? ` (its latest is ${latest})` : ''}.` };
}

let npmCache: { at: number; doc: Packument | null; error?: string } | undefined;

/** Asks the registry (once per 10 minutes, 4 s at most). */
export async function fetchPackument(fetcher: typeof fetch = fetch): Promise<{ doc: Packument | null; error?: string }> {
  if (npmCache && Date.now() - npmCache.at < 10 * 60_000) return npmCache;
  let out: { doc: Packument | null; error?: string };
  try {
    const res = await fetcher('https://registry.npmjs.org/arteffect', { signal: AbortSignal.timeout(4000), headers: { accept: 'application/json' } });
    out = res.status === 404 ? { doc: {} } : res.ok ? { doc: (await res.json()) as Packument } : { doc: null, error: `HTTP ${res.status}` };
  } catch (e) {
    out = { doc: null, error: e instanceof Error ? e.message : String(e) };
  }
  npmCache = { at: Date.now(), ...out };
  return out;
}

export async function selfWithNpm(fetcher?: typeof fetch): Promise<SelfInfo> {
  const info = selfInfo();
  const { doc, error } = await fetchPackument(fetcher);
  return { ...info, npm: npmCompare(info, doc, error) };
}

function sha256(file: string): Promise<string> {
  return new Promise((resolveP, reject) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolveP(h.digest('hex')));
  });
}

function run(cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolveP, reject) =>
    execFile(cmd, args, { cwd, env, timeout: 10 * 60_000, maxBuffer: 16 << 20 }, (err, out, stderr) =>
      err ? reject(new Error(`${cmd} ${args.join(' ')}: ${(stderr || err.message).trim().split('\n').slice(-4).join(' ')}`)) : resolveP(out),
    ),
  );
}

/** npm beside the Node running this (nvm, volta, Homebrew all put it there), else npm on PATH. */
function npmCommand(): { cmd: string; env: NodeJS.ProcessEnv } {
  const dir = join(process.execPath, '..');
  const env = { ...process.env, PATH: `${dir}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? ''}`, npm_config_update_notifier: 'false' };
  const beside = join(dir, process.platform === 'win32' ? 'npm.cmd' : 'npm');
  return { cmd: existsSync(beside) ? beside : 'npm', env };
}

/** Where packed tarballs are kept (one per build). */
export function packDir(): string {
  const base = process.env.XDG_CACHE_HOME || (process.platform === 'darwin' ? join(homedir(), 'Library', 'Caches') : join(homedir(), '.cache'));
  return join(base, 'arteffect', 'packages');
}

/**
 * Packs this build as `arteffect-<version>-<commit>.tgz` (npm pack, scripts off, so the dist
 * that runs here is what goes). A checkout without a dist is built first. Kept and reused
 * while the build doesn't change.
 */
export async function packSelf(outDir = packDir(), info: SelfInfo = selfInfo()): Promise<Packed> {
  if (!info.root || !existsSync(join(info.root, 'package.json'))) throw new Error(`No arteffect package at ${info.root || '(unknown)'}`);
  const npm = npmCommand();
  if (!existsSync(join(info.root, 'dist', 'cli.js'))) {
    if (!info.checkout) throw new Error(`${info.root} has no dist/cli.js`);
    await run(npm.cmd, ['run', 'build'], info.root, npm.env);
  }
  // The stamp changes with every build, so a rebuilt dist packs again.
  let built = '';
  try {
    built = JSON.parse(readFileSync(join(info.root, 'dist', 'build-info.json'), 'utf8')).builtAt ?? '';
  } catch {}
  const tag = createHash('sha1').update(`${info.root}\n${info.commit ?? ''}\n${built}\n${statSync(join(info.root, 'dist', 'cli.js')).mtimeMs}`).digest('hex').slice(0, 8);
  const name = `arteffect-${info.version}-${info.commit ? info.commit.slice(0, 7) : 'local'}-${tag}.tgz`;
  const file = join(outDir, name);
  mkdirSync(outDir, { recursive: true });
  if (!existsSync(file)) {
    const tmp = join(outDir, `.pack-${process.pid}-${Date.now()}`);
    mkdirSync(tmp, { recursive: true });
    try {
      // npm 10 (Node 22's) runs `prepare` for a folder despite --ignore-scripts (pacote's
      // DirFetcher only honors it from npm 11), which would rebuild a checkout or fail in an
      // installed package (no tsc there). A shell that does nothing makes that a no-op.
      const noScripts = process.platform === 'win32' ? [] : ['--script-shell', 'true'];
      await run(npm.cmd, ['pack', '--ignore-scripts', ...noScripts, '--pack-destination', tmp, info.root], info.root, npm.env);
      // The one tarball npm left (its --json output is an array up to npm 11, an object from npm 12).
      const tgz = readdirSync(tmp).find((f) => f.endsWith('.tgz'));
      if (!tgz) throw new Error(`npm pack left no tarball for ${info.root}`);
      renameSync(join(tmp, tgz), file);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  return { file, name: `arteffect-${info.version}${info.commit ? `-${info.commit.slice(0, 7)}` : ''}.tgz`, size: statSync(file).size, sha256: await sha256(file) };
}
