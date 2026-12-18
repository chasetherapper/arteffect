// Connections (Settings › Connections): the MCP servers live dashboards read from. arteffect is
// the MCP client here: it calls a dashboard's tools itself, on the dashboard's timer, so no agent
// has to be running (see dashboards.ts). Servers come from the person (Add server) or are copied
// from Claude Code's and Codex's own settings, which are only ever read.
//
// What a server is (name, URL or command) lives in the machine's config. What could let someone
// in (environment variables, headers, sign-in tokens) lives in the secret store: the Keychain on
// a Mac, a file only this user can read elsewhere.

import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { configPath, readConfig, updateConfig } from './config.js';
import { parseEvery } from './every.js';

export { parseEvery, MIN_EVERY_MS } from './every.js';

/** One MCP server as the config keeps it. Exactly one of url and command is set. */
export interface ServerEntry {
  name: string;
  /** A remote server's MCP endpoint (Streamable HTTP, or SSE for older servers). */
  url?: string;
  /** A server on this computer: the program, its arguments and folder. */
  command?: string;
  args?: string[];
  cwd?: string;
  /** Turned off: no dashboard reads from it. */
  off?: boolean;
  /**
   * Tools the person turned on or off for dashboards, by name. Unset: on when the server marks
   * the tool read only, off otherwise. A tool that changes things can never be turned on.
   */
  tools?: Record<string, boolean>;
  /** Where it was copied from (Claude Code, Codex), for the person's information. */
  from?: string;
}

/** Secrets kept apart from the config. */
export interface ServerSecrets {
  env?: Record<string, string>;
  headers?: Record<string, string>;
  tokens?: Record<string, unknown>;
  client?: Record<string, unknown>;
  verifier?: string;
}

export interface ConnectionsConfig {
  servers?: ServerEntry[];
  /** Per exhibit, the server/tool pairs the person allowed it to call. */
  allowed?: Record<string, string[]>;
  /** Per exhibit, the person's own interval or pause, over the manifest's. */
  dashboards?: Record<string, { every?: string; paused?: boolean }>;
}

export const SERVER_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,62}$/;

// ---------------------------------------------------------------- config

export function readConnections(): ConnectionsConfig {
  const c = (readConfig() as { connections?: unknown }).connections;
  if (!c || typeof c !== 'object') return {};
  const r = c as Record<string, unknown>;
  const out: ConnectionsConfig = {};
  if (Array.isArray(r.servers)) out.servers = r.servers.map(cleanServer).filter((s): s is ServerEntry => !!s);
  if (r.allowed && typeof r.allowed === 'object') {
    out.allowed = {};
    for (const [k, v] of Object.entries(r.allowed as Record<string, unknown>)) if (Array.isArray(v)) out.allowed[k] = v.filter((x): x is string => typeof x === 'string');
  }
  if (r.dashboards && typeof r.dashboards === 'object') {
    out.dashboards = {};
    for (const [k, v] of Object.entries(r.dashboards as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue;
      const d = v as Record<string, unknown>;
      const e: { every?: string; paused?: boolean } = {};
      if (typeof d.every === 'string' && parseEvery(d.every) !== undefined) e.every = d.every;
      if (d.paused === true) e.paused = true;
      if (Object.keys(e).length) out.dashboards[k] = e;
    }
  }
  return out;
}

function writeConnections(next: ConnectionsConfig): ConnectionsConfig {
  updateConfig({ connections: next });
  return next;
}

function cleanServer(v: unknown): ServerEntry | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>;
  if (typeof r.name !== 'string' || !SERVER_NAME.test(r.name)) return undefined;
  const out: ServerEntry = { name: r.name };
  if (typeof r.url === 'string' && /^https?:\/\//i.test(r.url)) out.url = r.url;
  else if (typeof r.command === 'string' && r.command.trim()) {
    out.command = r.command.trim();
    if (Array.isArray(r.args)) out.args = r.args.filter((a): a is string => typeof a === 'string');
    if (typeof r.cwd === 'string' && r.cwd) out.cwd = r.cwd;
  } else return undefined;
  if (r.off === true) out.off = true;
  if (r.tools && typeof r.tools === 'object') {
    const t: Record<string, boolean> = {};
    for (const [k, b] of Object.entries(r.tools as Record<string, unknown>)) if (typeof b === 'boolean') t[k] = b;
    if (Object.keys(t).length) out.tools = t;
  }
  if (typeof r.from === 'string') out.from = r.from;
  return out;
}

export function listServers(): ServerEntry[] {
  return readConnections().servers ?? [];
}

export function serverNamed(name: string): ServerEntry | undefined {
  return listServers().find((s) => s.name.toLowerCase() === name.toLowerCase());
}

/**
 * Adds a server, or replaces the one with its name. A line typed in Add server ("https://…" or
 * "npx -y some-server") is read by parseTarget first.
 */
export function saveServer(entry: ServerEntry, secrets?: Pick<ServerSecrets, 'env' | 'headers'>): ServerEntry {
  const clean = cleanServer(entry);
  if (!clean) throw new Error('A server needs a name and a URL or a command');
  const c = readConnections();
  const servers = (c.servers ?? []).filter((s) => s.name.toLowerCase() !== clean.name.toLowerCase());
  const old = (c.servers ?? []).find((s) => s.name.toLowerCase() === clean.name.toLowerCase());
  if (old?.tools && !clean.tools) clean.tools = old.tools;
  servers.push(clean);
  writeConnections({ ...c, servers });
  if (secrets && (secrets.env || secrets.headers)) secretStore().update(clean.name, (s) => ({ ...s, ...(secrets.env ? { env: secrets.env } : {}), ...(secrets.headers ? { headers: secrets.headers } : {}) }));
  return clean;
}

export function updateServer(name: string, patch: Partial<Pick<ServerEntry, 'off' | 'tools'>>): ServerEntry {
  const c = readConnections();
  const s = (c.servers ?? []).find((x) => x.name === name);
  if (!s) throw new Error(`No server named "${name}"`);
  if ('off' in patch) { if (patch.off) s.off = true; else delete s.off; }
  if (patch.tools) s.tools = { ...(s.tools ?? {}), ...patch.tools };
  writeConnections(c);
  return s;
}

export function removeServer(name: string): void {
  const c = readConnections();
  writeConnections({ ...c, servers: (c.servers ?? []).filter((s) => s.name !== name) });
  secretStore().remove(name);
}

/** "https://…" is a remote server; anything else is a command line, split like a shell would. */
export function parseTarget(line: string): Pick<ServerEntry, 'url' | 'command' | 'args'> {
  const t = line.trim();
  if (/^https?:\/\//i.test(t)) return { url: t };
  const words = splitWords(t);
  if (!words.length) throw new Error('Type a URL or a command');
  return { command: words[0], args: words.slice(1) };
}

/** A name for a server from its URL or command, e.g. "sentry" from https://mcp.sentry.dev/mcp. */
export function guessName(t: Pick<ServerEntry, 'url' | 'command' | 'args'>): string {
  let n = '';
  if (t.url) {
    const host = new URL(t.url).hostname.split('.').filter((p) => !['mcp', 'www', 'api', 'com', 'dev', 'app', 'io', 'net', 'org'].includes(p));
    n = host[0] ?? 'server';
  } else {
    const pkg = [t.command, ...(t.args ?? [])].reverse().find((w) => w && !w.startsWith('-') && !['npx', 'uvx', 'node', 'python', 'python3', 'bunx', 'docker', 'run'].includes(w)) ?? 'server';
    n = pkg.replace(/^@[^/]+\//, '').replace(/[-_]?mcp[-_]?(server)?$/i, '').replace(/^mcp[-_]?(server[-_])?/i, '').replace(/\.[a-z]+$/, '') || 'server';
  }
  return n.replace(/[^A-Za-z0-9 ._-]/g, '-').slice(0, 60) || 'server';
}

function splitWords(s: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2] !== undefined ? m[2] : m[3]);
  return out;
}

// ---------------------------------------------------------------- dashboards' allow list and timers

export const toolKey = (server: string, tool: string) => `${server}/${tool}`;

export function allowedFor(exhibit: string): string[] {
  return readConnections().allowed?.[exhibit] ?? [];
}

export function allow(exhibit: string, keys: string[]): void {
  const c = readConnections();
  const allowed = { ...(c.allowed ?? {}) };
  allowed[exhibit] = [...new Set([...(allowed[exhibit] ?? []), ...keys])];
  writeConnections({ ...c, allowed });
}

export function dashboardPrefs(exhibit: string): { every?: string; paused?: boolean } {
  return readConnections().dashboards?.[exhibit] ?? {};
}

export function setDashboardPrefs(exhibit: string, patch: { every?: string | null; paused?: boolean }): void {
  const c = readConnections();
  const dashboards = { ...(c.dashboards ?? {}) };
  const cur = { ...(dashboards[exhibit] ?? {}) };
  if (patch.every === null) delete cur.every;
  else if (patch.every !== undefined) {
    if (parseEvery(patch.every) === undefined) throw new Error(`"${patch.every}" isn't an interval like 30s, 1m or 5m`);
    cur.every = patch.every;
  }
  if (patch.paused !== undefined) { if (patch.paused) cur.paused = true; else delete cur.paused; }
  if (Object.keys(cur).length) dashboards[exhibit] = cur;
  else delete dashboards[exhibit];
  writeConnections({ ...c, dashboards });
}

// ---------------------------------------------------------------- secrets

export interface SecretStore {
  get(server: string): ServerSecrets;
  update(server: string, fn: (s: ServerSecrets) => ServerSecrets): void;
  remove(server: string): void;
}

const KEYCHAIN_SERVICE = 'arteffect-mcp';

/** A file next to config.json that only this user can read: { [server]: secrets }. */
export function fileSecretStore(file = join(dirname(configPath()), 'connections-secrets.json')): SecretStore {
  const readAll = (): Record<string, ServerSecrets> => {
    try {
      const v = JSON.parse(readFileSync(file, 'utf8'));
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  };
  const writeAll = (all: Record<string, ServerSecrets>) => {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n', { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, file);
  };
  return {
    get: (server) => readAll()[server] ?? {},
    update(server, fn) {
      const all = readAll();
      const next = fn(all[server] ?? {});
      if (Object.keys(next).length) all[server] = next;
      else delete all[server];
      writeAll(all);
    },
    remove(server) {
      const all = readAll();
      delete all[server];
      writeAll(all);
    },
  };
}

/** The macOS Keychain, one generic password per server holding its secrets as JSON. */
export function keychainSecretStore(): SecretStore {
  const get = (server: string): ServerSecrets => {
    try {
      const out = execFileSync('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', server, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 });
      const v = JSON.parse(out.trim());
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  };
  const remove = (server: string) => {
    try {
      execFileSync('security', ['delete-generic-password', '-s', KEYCHAIN_SERVICE, '-a', server], { stdio: 'ignore', timeout: 10_000 });
    } catch {}
  };
  return {
    get,
    update(server, fn) {
      const next = fn(get(server));
      if (!Object.keys(next).length) return remove(server);
      execFileSync('security', ['add-generic-password', '-U', '-s', KEYCHAIN_SERVICE, '-a', server, '-l', `arteffect: ${server}`, '-w', JSON.stringify(next)], { stdio: 'ignore', timeout: 10_000 });
    },
    remove,
  };
}

let store: SecretStore | undefined;
/** The Keychain on a Mac (unless ARTEFFECT_SECRETS=file), a private file elsewhere. */
export function secretStore(): SecretStore {
  if (store) return store;
  if (process.platform === 'darwin' && process.env.ARTEFFECT_SECRETS !== 'file') {
    try {
      execFileSync('security', ['help'], { stdio: 'ignore', timeout: 5000 });
      return (store = keychainSecretStore());
    } catch {}
  }
  return (store = fileSecretStore());
}
/** For tests: a fresh store after the config path moved. */
export function resetSecretStore(s?: SecretStore): void {
  store = s;
}

// ---------------------------------------------------------------- copied from agents

export interface FoundServer extends ServerEntry {
  /** Which agent's settings it was found in. */
  from: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
}

/**
 * MCP servers in Claude Code's and Codex's own settings (~/.claude.json, ~/.codex/config.toml),
 * read only: arteffect never writes to them. The same server in both is listed once.
 */
export function foundInAgents(home = homedir()): FoundServer[] {
  const out: FoundServer[] = [];
  const add = (f: FoundServer | undefined) => {
    if (!f || !SERVER_NAME.test(f.name)) return;
    const same = out.find((o) => o.name.toLowerCase() === f.name.toLowerCase() || targetKey(o) === targetKey(f));
    if (same) { if (!same.from.split(', ').includes(f.from)) same.from += ', ' + f.from; return; }
    out.push(f);
  };
  // Claude Code: user servers at the top, and per-project servers under projects.
  try {
    const cc = JSON.parse(readFileSync(join(home, '.claude.json'), 'utf8'));
    const fromBlock = (block: unknown) => {
      if (!block || typeof block !== 'object') return;
      for (const [name, v] of Object.entries(block as Record<string, unknown>)) add(fromClaude(name, v));
    };
    fromBlock(cc?.mcpServers);
    if (cc?.projects && typeof cc.projects === 'object') for (const p of Object.values(cc.projects as Record<string, { mcpServers?: unknown }>)) fromBlock(p?.mcpServers);
  } catch {}
  try {
    const toml = readFileSync(join(home, '.codex', 'config.toml'), 'utf8');
    for (const s of codexServers(toml)) add(s);
  } catch {}
  return out;
}

const targetKey = (s: Pick<ServerEntry, 'url' | 'command' | 'args'>) => (s.url ? s.url.replace(/\/+$/, '').toLowerCase() : [s.command, ...(s.args ?? [])].join(' '));

/** Whether a found server is already among the person's (same name, URL or command). */
export function alreadyAdded(f: Pick<ServerEntry, 'name' | 'url' | 'command' | 'args'>, servers = listServers()): boolean {
  return servers.some((s) => s.name.toLowerCase() === f.name.toLowerCase() || targetKey(s) === targetKey(f));
}

function strings(v: unknown): Record<string, string> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === 'string') out[k] = x;
  return Object.keys(out).length ? out : undefined;
}

function fromClaude(name: string, v: unknown): FoundServer | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>;
  if (typeof r.url === 'string') return { name, url: r.url, from: 'Claude Code', headers: strings(r.headers) };
  if (typeof r.command === 'string') return { name, command: r.command, args: Array.isArray(r.args) ? r.args.filter((a): a is string => typeof a === 'string') : [], from: 'Claude Code', env: strings(r.env) };
  return undefined;
}

/** The [mcp_servers.<name>] tables of Codex's config.toml: just enough TOML for them. */
export function codexServers(toml: string): FoundServer[] {
  const tables = new Map<string, Record<string, unknown>>();
  let cur: Record<string, unknown> | undefined;
  for (const raw of toml.split(/\r?\n/)) {
    const line = raw.replace(/^\s+/, '');
    if (!line || line.startsWith('#')) continue;
    const head = /^\[\s*mcp_servers\.("([^"]+)"|[A-Za-z0-9_-]+)(\.(env|http_headers|headers))?\s*\]/.exec(line);
    if (head) {
      const name = head[2] ?? head[1];
      const t = tables.get(name) ?? {};
      tables.set(name, t);
      if (head[4]) { const sub: Record<string, unknown> = {}; t[head[4] === 'env' ? 'env' : 'headers'] = sub; cur = sub; }
      else cur = t;
      continue;
    }
    if (line.startsWith('[')) { cur = undefined; continue; }
    if (!cur) continue;
    const kv = /^([A-Za-z0-9_-]+|"[^"]+")\s*=\s*(.+)$/.exec(line);
    if (!kv) continue;
    const value = tomlValue(kv[2].trim());
    if (value !== undefined) cur[kv[1].replace(/^"|"$/g, '')] = value;
  }
  const out: FoundServer[] = [];
  for (const [name, t] of tables) {
    if (t.enabled === false) continue;
    const headers = strings(t.headers) ?? strings(t.http_headers);
    if (typeof t.url === 'string') out.push({ name, url: t.url, from: 'Codex', headers });
    else if (typeof t.command === 'string') out.push({ name, command: t.command, args: Array.isArray(t.args) ? t.args.filter((a): a is string => typeof a === 'string') : [], from: 'Codex', env: strings(t.env), ...(typeof t.cwd === 'string' ? { cwd: t.cwd } : {}) });
  }
  return out;
}

function tomlValue(s: string): unknown {
  s = s.replace(/\s+#.*$/, '');
  if (s.startsWith('"')) { try { return JSON.parse(s); } catch { return undefined; } }
  if (s.startsWith("'")) return s.slice(1, s.lastIndexOf("'"));
  if (s === 'true' || s === 'false') return s === 'true';
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s.startsWith('[')) {
    const items: string[] = [];
    const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) items.push(m[1] !== undefined ? JSON.parse(`"${m[1]}"`) : m[2]);
    return items;
  }
  if (s.startsWith('{')) {
    const obj: Record<string, string> = {};
    const re = /([A-Za-z0-9_-]+|"[^"]+")\s*=\s*("((?:[^"\\]|\\.)*)"|'([^']*)')/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) obj[m[1].replace(/^"|"$/g, '')] = m[3] !== undefined ? JSON.parse(`"${m[3]}"`) : m[4];
    return obj;
  }
  return undefined;
}
