import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { cliArgv, installHooks, rememberSessionBin, shellJoin, statusHooksState, tty7OpenCodePlugin, writeStatusHooks, type HookAgent, type StatusHooks } from './hooks.js';
import { repoHasExhibits } from './repos.js';
import { claudeProfileDirs } from './profiles.js';

/**
 * First-run setup: find the coding agents on this machine and connect them to arteffect.
 * Connecting one registers the MCP server in its user-level config and installs its
 * user-level hooks, so every repo gets both. Shared by `arteffect setup` and the viewer's
 * onboarding screens, so there is one implementation.
 */

export interface AgentInstall {
  /** Stable id: the agent kind, plus `:<folder>` for an extra Claude Code profile. */
  id: string;
  kind: HookAgent;
  name: string;
  /** Extra label, e.g. "personal profile" for ~/.claude-personal. */
  profile?: string;
  /** The agent's config folder. */
  configDir: string;
  /** Found on this machine (its command on PATH, its app, or its config folder). */
  installed: boolean;
  /** arteffect's MCP server is in its config. */
  mcp: boolean;
  /** arteffect's hooks are in its config. */
  hooks: boolean;
  /** The file that holds its MCP servers. */
  mcpFile: string;
  /**
   * Its status hooks for the app's shells (D45): on, outdated (another binary), covered by
   * tty7's hooks, or off. Absent when the agent has none, or the app hasn't run.
   */
  status?: StatusHooks;
}

export interface ConnectResult {
  id: string;
  connected: boolean;
  files: string[];
  note?: string;
}

/** Installs skills/arteffect/SKILL.md (the CLI loop) into any agent that reads Agent Skills. */
export const SKILL_INSTALL = 'npx skills add chasetherapper/arteffect --skill arteffect';

const home = () => homedir();

function onPath(cmd: string): boolean {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (dir && existsSync(join(dir, cmd))) return true;
  }
  // Apps started from the Dock don't get the shell's PATH: check the usual install spots too.
  return ['/opt/homebrew/bin', '/usr/local/bin', join(home(), '.local', 'bin'), join(home(), '.npm-global', 'bin'), join(home(), '.bun', 'bin'), join(home(), '.opencode', 'bin'), join(home(), '.claude', 'local')]
    .some((d) => existsSync(join(d, cmd)));
}

const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

type Json = Record<string, any>;

function readJsonSync(file: string): Json {
  try {
    const v = JSON.parse(readFileSync(file, 'utf8'));
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

async function readJson(file: string): Promise<Json> {
  if (!existsSync(file)) return {};
  const raw = await readFile(file, 'utf8');
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`${file} is not valid JSON; fix it or add arteffect by hand`);
  }
}

async function writeJson(file: string, v: Json) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(v, null, 2) + '\n');
}

const HOOK_MARK = /(arteffect|cli\.js)"?\s+hook\s+(stop|wake)\b/;
const hasHook = (file: string) => existsSync(file) && HOOK_MARK.test(readFileSync(file, 'utf8'));
const readText = (file: string) => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
};
const statusOf = (kind: HookAgent, file: string, tty7File?: string) => {
  const st = statusHooksState(kind, readText(file), undefined, tty7File && readText(tty7File));
  return st ? { status: st } : {};
};

// ---- Claude Code ----------------------------------------------------------------------

/** Claude Code config folders: ~/.claude, $CLAUDE_CONFIG_DIR, and any ~/.claude-<name> profile. */
function claudeDirs(): string[] {
  return claudeProfileDirs(home());
}

/** User-scope MCP servers: ~/.claude.json for the default profile, <dir>/.claude.json for others. */
function claudeMcpFile(dir: string): string {
  return dir === join(home(), '.claude') ? join(home(), '.claude.json') : join(dir, '.claude.json');
}

function claudeAgents(): AgentInstall[] {
  const bin = onPath('claude');
  const def = join(home(), '.claude');
  return claudeDirs().map((dir) => {
      const extra = dir !== def;
      const mcpFile = claudeMcpFile(dir);
      return {
        id: extra ? `claude-code:${basename(dir)}` : 'claude-code',
        kind: 'claude-code' as const,
        name: 'Claude Code',
        profile: extra ? profileName(dir) : undefined,
        configDir: dir,
        installed: bin || isDir(dir),
        mcp: !!readJsonSync(mcpFile).mcpServers?.arteffect,
        hooks: hasHook(join(dir, 'settings.json')),
        mcpFile,
        ...statusOf('claude-code', join(dir, 'settings.json')),
      };
    });
}

function profileName(dir: string): string {
  const n = basename(dir).replace(/^\.claude[-_.]?/, '');
  return n ? `${n} profile` : basename(dir);
}

// ---- Codex ----------------------------------------------------------------------------

const codexDir = () => process.env.CODEX_HOME || join(home(), '.codex');

/** The `[mcp_servers.arteffect]` table in Codex's config.toml, up to the next table. */
const CODEX_TABLE = /^\[mcp_servers\.arteffect\][^\n]*\n(?:(?!\[)[^\n]*\n?)*/m;

function codexAgent(): AgentInstall {
  const dir = codexDir();
  const mcpFile = join(dir, 'config.toml');
  const toml = existsSync(mcpFile) ? readFileSync(mcpFile, 'utf8') : '';
  return {
    id: 'codex', kind: 'codex', name: 'Codex', configDir: dir,
    installed: onPath('codex') || isDir(dir),
    mcp: CODEX_TABLE.test(toml),
    hooks: hasHook(join(dir, 'hooks.json')),
    mcpFile,
    ...statusOf('codex', join(dir, 'hooks.json')),
  };
}

export function codexMcpToml(before: string, argv: string[] | undefined): string {
  const tomlStr = (s: string) => JSON.stringify(s);
  let rest = before.replace(CODEX_TABLE, '').replace(/\n{3,}/g, '\n\n');
  if (!argv) return rest.trim() ? rest.trimEnd() + '\n' : '';
  const table = `[mcp_servers.arteffect]\ncommand = ${tomlStr(argv[0])}\nargs = [${argv.slice(1).map(tomlStr).join(', ')}]\n`;
  rest = rest.trimEnd();
  return (rest ? rest + '\n\n' : '') + table;
}

// ---- Cursor ---------------------------------------------------------------------------

function cursorAgent(): AgentInstall {
  const dir = join(home(), '.cursor');
  const mcpFile = join(dir, 'mcp.json');
  return {
    id: 'cursor', kind: 'cursor', name: 'Cursor', configDir: dir,
    installed: isDir(dir) || existsSync('/Applications/Cursor.app') || onPath('cursor'),
    mcp: !!readJsonSync(mcpFile).mcpServers?.arteffect,
    hooks: hasHook(join(dir, 'hooks.json')),
    mcpFile,
    ...statusOf('cursor', join(dir, 'hooks.json')),
  };
}

// ---- OpenCode -------------------------------------------------------------------------

const openCodeDir = () => join(process.env.XDG_CONFIG_HOME || join(home(), '.config'), 'opencode');

function openCodeAgent(): AgentInstall {
  const dir = openCodeDir();
  const mcpFile = join(dir, 'opencode.json');
  return {
    id: 'opencode', kind: 'opencode', name: 'OpenCode', configDir: dir,
    installed: onPath('opencode') || isDir(dir),
    mcp: !!readJsonSync(mcpFile).mcp?.arteffect,
    hooks: existsSync(join(dir, 'plugin', 'arteffect.js')),
    mcpFile,
    // In our plugin; tty7's is a plugin of its own (D52).
    ...statusOf('opencode', join(dir, 'plugin', 'arteffect.js'), tty7OpenCodePlugin(join(dir, 'plugin', 'arteffect.js'))),
  };
}

// ---- detect / connect -----------------------------------------------------------------

/** Every agent arteffect knows, whether or not it's installed here. */
export function detectAgents(): AgentInstall[] {
  return [...claudeAgents(), codexAgent(), cursorAgent(), openCodeAgent()];
}

/**
 * Called as the viewer starts: records the app's session binary when the app started this
 * viewer, and if it moved (another build or install), points the status hooks already
 * installed at it, the way tty7 refreshes its own hooks at launch (D45). Hooks that are
 * off stay off. Returns the agents whose hooks were rewritten.
 */
export async function refreshStatusHooks(bin = process.env.ARTEFFECT_SESSION_BIN): Promise<string[]> {
  if (!rememberSessionBin(bin)) return [];
  const done: string[] = [];
  // Detected after recording, so hooks on the old binary read as outdated.
  for (const a of detectAgents()) {
    if (a.status !== 'outdated') continue;
    const file = join(a.configDir, a.kind === 'claude-code' ? 'settings.json' : a.kind === 'opencode' ? join('plugin', 'arteffect.js') : 'hooks.json');
    if (await writeStatusHooks(file, a.kind).catch(() => false)) done.push(a.id);
  }
  return done;
}

export function isConnected(a: AgentInstall): boolean {
  return a.mcp && a.hooks;
}

export interface ConnectOptions {
  /** The command that runs arteffect, as argv. Default: this arteffect, with absolute paths. */
  argv?: string[];
  /** Take arteffect out instead. */
  remove?: boolean;
}

/** Registers arteffect's MCP server and installs its hooks for one agent (or takes both out). */
export async function connectAgent(a: AgentInstall, o: ConnectOptions = {}): Promise<ConnectResult> {
  const argv = o.argv ?? cliArgv();
  const files: string[] = [];
  let note: string | undefined;
  // Keep a copy of each config as it was before arteffect first touched it.
  const hooksFile = { 'claude-code': 'settings.json', codex: 'hooks.json', cursor: 'hooks.json', opencode: '' }[a.kind];
  for (const f of [a.mcpFile, hooksFile && join(a.configDir, hooksFile)]) {
    if (f && existsSync(f) && !existsSync(f + '.arteffect.bak')) await copyFile(f, f + '.arteffect.bak');
  }

  // MCP server
  const server = o.remove ? undefined : argv;
  if (a.kind === 'claude-code' || a.kind === 'cursor') {
    const cfg = await readJson(a.mcpFile);
    const had = JSON.stringify(cfg.mcpServers?.arteffect ?? null);
    if (server) {
      cfg.mcpServers ??= {};
      cfg.mcpServers.arteffect = a.kind === 'claude-code' ? { type: 'stdio', command: server[0], args: [...server.slice(1), 'mcp'], env: {} } : { command: server[0], args: [...server.slice(1), 'mcp'] };
    } else if (cfg.mcpServers) {
      delete cfg.mcpServers.arteffect;
    }
    if (JSON.stringify(cfg.mcpServers?.arteffect ?? null) !== had) {
      await writeJson(a.mcpFile, cfg);
      files.push(a.mcpFile);
    }
  } else if (a.kind === 'codex') {
    const before = existsSync(a.mcpFile) ? await readFile(a.mcpFile, 'utf8') : '';
    const after = codexMcpToml(before, server && [...server, 'mcp']);
    if (after !== before) {
      await mkdir(dirname(a.mcpFile), { recursive: true });
      await writeFile(a.mcpFile, after);
      files.push(a.mcpFile);
    }
  } else if (a.kind === 'opencode') {
    if (!existsSync(a.mcpFile) && existsSync(join(a.configDir, 'opencode.jsonc'))) {
      note = `Your OpenCode config is opencode.jsonc; add arteffect to its "mcp" section by hand: ${JSON.stringify({ arteffect: { type: 'local', command: [...argv, 'mcp'], enabled: true } })}`;
    } else {
      const cfg = await readJson(a.mcpFile);
      const had = JSON.stringify(cfg.mcp?.arteffect ?? null);
      if (server) {
        cfg.$schema ??= 'https://opencode.ai/config.json';
        cfg.mcp ??= {};
        cfg.mcp.arteffect = { type: 'local', command: [...server, 'mcp'], enabled: true };
      } else if (cfg.mcp) {
        delete cfg.mcp.arteffect;
      }
      if (JSON.stringify(cfg.mcp?.arteffect ?? null) !== had) {
        await writeJson(a.mcpFile, cfg);
        files.push(a.mcpFile);
      }
    }
  }

  // Hooks
  const r = await installHooks(a.kind, { project: process.cwd(), user: true, configDir: a.configDir, command: shellJoin(argv), remove: o.remove });
  if (r.changed) files.push(r.file);
  if (!o.remove && r.note) note = note ? `${note} ${r.note}` : r.note;
  if (!o.remove && a.kind === 'claude-code') note = 'Restart Claude Code sessions to load the tools and hooks.';
  if (!o.remove && a.kind === 'cursor') note = 'Restart Cursor to load the tools and hooks.';

  return { id: a.id, connected: !o.remove, files, note };
}

// ---- doctor ---------------------------------------------------------------------------

export interface Check {
  id: string;
  name: string;
  ok: boolean;
  /** What's wrong and how to fix it, when not ok. */
  problem?: string;
}

/** Runs the command agents were given, to prove it starts. */
export function commandRuns(argv: string[], timeoutMs = 20_000): Promise<string | undefined> {
  return new Promise((resolveP) => {
    execFile(argv[0], [...argv.slice(1), 'version'], { timeout: timeoutMs }, (err, stdout, stderr) => {
      resolveP(err ? (stderr || err.message).trim().split('\n')[0] : undefined);
    });
  });
}

export function configuredArgv(a: AgentInstall): string[] | undefined {
  try {
    if (a.kind === 'claude-code' || a.kind === 'cursor') {
      const s = readJsonSync(a.mcpFile).mcpServers?.arteffect;
      return s ? [s.command, ...(s.args ?? [])].filter((x) => x !== 'mcp') : undefined;
    }
    if (a.kind === 'opencode') {
      const c = readJsonSync(a.mcpFile).mcp?.arteffect?.command;
      return Array.isArray(c) ? c.filter((x: string) => x !== 'mcp') : undefined;
    }
    const t = readFileSync(a.mcpFile, 'utf8').match(CODEX_TABLE)?.[0];
    if (!t) return undefined;
    const cmd = t.match(/^command\s*=\s*(".*")\s*$/m)?.[1];
    const args = t.match(/^args\s*=\s*(\[.*\])\s*$/m)?.[1];
    return cmd ? [JSON.parse(cmd), ...(args ? JSON.parse(args) : [])].filter((x) => x !== 'mcp') : undefined;
  } catch {
    return undefined;
  }
}

/** Checks each connected agent: MCP entry, hooks, and that the configured command runs. */
export async function doctor(agents = detectAgents()): Promise<Check[]> {
  const out: Check[] = [];
  for (const a of agents.filter((x) => x.mcp || x.hooks)) {
    const name = a.profile ? `${a.name} (${a.profile})` : a.name;
    if (!a.mcp) out.push({ id: a.id, name, ok: false, problem: `arteffect's MCP server is missing from ${a.mcpFile}. Run: arteffect setup --agent ${a.id}` });
    else if (!a.hooks) out.push({ id: a.id, name, ok: false, problem: `arteffect's hooks are missing, so comments won't reach it on their own. Run: arteffect setup --agent ${a.id}` });
    else {
      const argv = configuredArgv(a);
      const err = argv ? await commandRuns(argv) : 'could not read the configured command';
      out.push(err ? { id: a.id, name, ok: false, problem: `The configured command doesn't run (${err}). Run: arteffect setup --agent ${a.id}` } : { id: a.id, name, ok: true });
    }
  }
  return out;
}

// ---- code folders ---------------------------------------------------------------------

export interface CodeRoot {
  path: string;
  repos: number;
  /** Repos that already have exhibits (an exhibits/ folder, or a pre-standard .arteffect/ store). */
  withExhibits: number;
  /** Names of those repos, a few at most. */
  exhibitRepos: string[];
  /** Names of the repos found, in folder order, a dozen at most (for the setup screens). */
  repoNames: string[];
}

const COMMON_ROOTS = ['Coding', 'code', 'Code', 'src', 'dev', 'Developer', 'Projects', 'projects', 'repos', 'GitHub', 'git', 'workspace', 'Work'];

/** Folders under ~ that commonly hold repos and exist here. */
export function suggestRoots(): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of COMMON_ROOTS) {
    const p = join(home(), n);
    if (!isDir(p)) continue;
    let real = p;
    try {
      real = realpathSync(p).toLowerCase();
    } catch {}
    if (seen.has(real)) continue;
    seen.add(real);
    out.push(p);
  }
  return out;
}

const SKIP = new Set(['node_modules', 'Library', 'vendor', 'target', 'dist', 'build']);

/** Counts git repos under `root` (to `depth` levels), and which of them have exhibits. */
export function scanRoot(root: string, depth = 3, budget = 4000): CodeRoot {
  const res: CodeRoot = { path: root, repos: 0, withExhibits: 0, exhibitRepos: [], repoNames: [] };
  let left = budget;
  const walk = (dir: string, d: number) => {
    if (left-- <= 0) return;
    let entries: string[];
    try {
      entries = readdirSync(dir).sort();
    } catch {
      return;
    }
    if (entries.includes('.git')) {
      res.repos++;
      if (res.repoNames.length < 12) res.repoNames.push(basename(dir));
      if (repoHasExhibits(dir)) {
        res.withExhibits++;
        if (res.exhibitRepos.length < 6) res.exhibitRepos.push(basename(dir));
      }
      return;
    }
    if (d >= depth) return;
    for (const e of entries) {
      if (e.startsWith('.') || SKIP.has(e)) continue;
      const p = join(dir, e);
      if (isDir(p)) walk(p, d + 1);
    }
  };
  walk(root, 0);
  return res;
}

// ---- native folder picker -------------------------------------------------------------

/** Whether this machine can show a native "choose folder" dialog (macOS, or Linux with zenity). */
export function canPickFolder(): boolean {
  return process.platform === 'darwin' || (process.platform === 'linux' && onPath('zenity'));
}

/**
 * Shows the system's folder picker (the viewer runs on the person's own machine) and
 * returns the chosen folder, or undefined if they cancelled.
 */
export function pickFolder(prompt: string, start?: string): Promise<string | undefined> {
  return new Promise((resolveP, reject) => {
    const done = (err: Error | null, out: string, cancelled: boolean) => {
      if (cancelled) return resolveP(undefined);
      if (err) return reject(err);
      const p = out.trim().replace(/\/$/, '');
      resolveP(p || undefined);
    };
    if (process.platform === 'darwin') {
      const str = (s: string) => '"' + s.replace(/["\\]/g, '\\$&') + '"';
      const loc = start && isDir(start) ? ` default location (POSIX file ${str(start)})` : '';
      // Ask the frontmost app (the browser or arteffect) so the dialog comes up in front.
      const script = `tell application (path to frontmost application as text) to POSIX path of (choose folder with prompt ${str(prompt)}${loc})`;
      execFile('osascript', ['-e', script], { timeout: 600_000 }, (err, stdout, stderr) => done(err, stdout, !!err && /-128|User canceled/i.test(stderr)));
    } else if (process.platform === 'linux') {
      const args = ['--file-selection', '--directory', `--title=${prompt}`, ...(start && isDir(start) ? [`--filename=${start}/`] : [])];
      execFile('zenity', args, { timeout: 600_000 }, (err, stdout) => done(err, stdout, !!err && (err as any).code === 1));
    } else {
      reject(new Error('No folder picker on this system; type the path instead'));
    }
  });
}
