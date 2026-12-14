import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, join } from 'node:path';
import { withAgentDefaults } from './agent-defaults.js';
import { agentDisplayName, agentKey } from './agent-names.js';
import { readConfig, updateConfig } from './config.js';
import type { DeliveryRecord } from './delivery.js';
import type { Presence, Waiter } from './presence.js';
import { canonical } from './repos.js';
import { claudeProfileDirs, profileEnv, profileLabel } from './profiles.js';
import { cliCommand } from './hooks.js';

/**
 * Who is on an exhibit, and how to get the last one back. The viewer shows the agents
 * running on an exhibit's project (and the idle sessions listening for its comments), or,
 * when none are, the last agent that worked on it, with a Reconnect button that opens that
 * session again in a terminal window the person can watch.
 *
 * Nothing a person typed goes on the command line: the resume command comes from this
 * file's defaults or the config file, the session id from the delivery ledger (written
 * by the agent's own hook) and must match a strict pattern, and the folder is one the
 * agent worked in.
 */

export interface AgentOnExhibit {
  /** Logo key: "claude-code", "codex", "cursor", "opencode", or "agent". */
  agent: string;
  /** Proper name, e.g. "Claude Code". */
  name: string;
  /** live: running on this exhibit's project. listening: idle, but woken by a comment. last: stopped. */
  state: 'live' | 'listening' | 'last';
  /** The project folder it works in. */
  folder?: string;
  /** Last active (live), listening since, or last worked on the exhibit. */
  at: string;
  /** A session id to resume, when one is known. */
  session?: string;
  /** Its profile folder (CLAUDE_CONFIG_DIR, CODEX_HOME), when known: resumed and started on that one. */
  profile?: string;
  /** A short name for the profile ("acme" for ~/.claude-acme); absent for the default profile. */
  profileName?: string;
  /** Its arteffect processes (MCP server, hook waiter): how the viewer finds and stops it. */
  pids?: number[];
  /** Why it can't take comments though it runs, e.g. its last turn failed to sign in ("Login expired · Please run /login"). */
  problem?: string;
}

/** A session found in an agent's own session store that worked on the exhibit. */
export interface FoundSession {
  agent: string;
  session: string;
  /** The folder it ran in: agents resume a session only from there. */
  cwd: string;
  /** The profile folder whose store it was found in. */
  profile?: string;
  at: string;
}

export interface LastAgent extends AgentOnExhibit {
  /** Its session can be resumed (exact id, in the folder it ran in). */
  canReconnect: boolean;
  /** Why not: "gone" when the agent no longer has the session, "none" when no session was recorded. */
  why?: 'gone' | 'none';
  /** A new session can be started in the exhibit's folder instead. */
  canStartFresh: boolean;
}

export interface ExhibitAgents {
  /** Running or listening now, most recent first. */
  agents: AgentOnExhibit[];
  /** The last agent that worked on the exhibit, when none is running. */
  last?: LastAgent;
}

export interface SummaryInput {
  presence: Presence[];
  waiters: Waiter[];
  /** The exhibit's project folders: its repo, or the folders it was made or edited from. */
  folders: string[];
  /** Delivery records for the exhibit's comment messages. */
  deliveries: DeliveryRecord[];
  /** The exhibit's history (agent and date per version). */
  history: { agent?: string; date: string }[];
  /** Sessions in the agents' own stores that mention the exhibit (see claudeSessionsMentioning). */
  sessions?: FoundSession[];
  /**
   * Which agent process a presence or waiter pid belongs to, so two sessions of one agent in
   * one folder stay two rows (and Stop or Quit on one never reaches the other). Without it,
   * entries group by agent and folder.
   */
  sessionOf?: (pid: number) => string | undefined;
  /** Whether the agent still has a session (default: assume it does). */
  resumable?: (agent: string, session: string, cwd: string, profile?: string) => boolean;
  /** Where a new session would start: the exhibit's repo or the folder it was made in, if it still exists. */
  freshFolder?: string;
  resume?: Record<string, string[]>;
  fresh?: Record<string, string[]>;
}

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

/** Interactive resume commands. {session} is the session id; {prompt}, when present, only goes in if comments wait. */
export const RECONNECT_RESUME: Record<string, string[]> = {
  'claude-code': ['claude', '--resume', '{session}', '{prompt}'],
  codex: ['codex', 'resume', '{session}'],
};
/**
 * A comment wake in a visible window (watch.visible): the session opens interactively with
 * the pointer prompt, so it starts on the comment while the person watches.
 */
export const WAKE_VISIBLE: Record<string, string[]> = {
  'claude-code': ['claude', '--resume', '{session}', '{prompt}'],
  codex: ['codex', 'resume', '{session}', '{prompt}'],
};
/** A new session in the exhibit's folder, when the last one can't be resumed. {prompt} says which exhibit. */
export const RECONNECT_FRESH: Record<string, string[]> = {
  'claude-code': ['claude', '{prompt}'],
  codex: ['codex', '{prompt}'],
  // OpenCode's positional is the project folder, so the prompt goes in a flag.
  opencode: ['opencode', '--prompt={prompt}'],
};

/** Saves the terminal Reconnect opens: an id from TERMINALS, or undefined for the default. */
export function setTerminal(id: string | undefined): void {
  const cur = readConfig().reconnect ?? {};
  const next = { ...cur };
  if (id && terminalId(id)) next.terminal = terminalId(id);
  else delete next.terminal;
  updateConfig({ reconnect: Object.keys(next).length ? next : undefined });
}

export function reconnectConfig(): { resume: Record<string, string[]>; fresh: Record<string, string[]>; terminal?: string | string[] } {
  const r = readConfig().reconnect ?? {};
  const argvs = (v: unknown): Record<string, string[]> => {
    const out: Record<string, string[]> = {};
    if (v && typeof v === 'object') {
      for (const [k, a] of Object.entries(v as Record<string, unknown>)) {
        if (Array.isArray(a) && a.length && a.every((x) => typeof x === 'string' && x)) out[k] = a as string[];
      }
    }
    return out;
  };
  const terminal = typeof r.terminal === 'string' || (Array.isArray(r.terminal) && r.terminal.every((x) => typeof x === 'string')) ? r.terminal : undefined;
  return { resume: { ...RECONNECT_RESUME, ...argvs(r.resume) }, fresh: { ...RECONNECT_FRESH, ...argvs(r.fresh) }, terminal };
}

const keyOf = (raw: string | undefined) => agentKey(raw) ?? 'agent';
/** The profile fields of an AgentOnExhibit, for a profile folder that may be unknown. */
const withProfile = (agent: string, profile: string | undefined) => (profile ? { profile, ...(profileLabel(agent, profile) ? { profileName: profileLabel(agent, profile) } : {}) } : {});
const nameOf = (raw: string | undefined) => agentDisplayName(raw) || 'Agent';

/** Who is on the exhibit now, or who was last. */
export function summarizeAgents(input: SummaryInput): ExhibitAgents {
  const folders = new Set(input.folders.map(canonical));
  const on = (repo: string | undefined) => !!repo && folders.has(canonical(repo));
  const agents: AgentOnExhibit[] = [];
  // Sessions on different profiles are different sessions, even in one folder.
  const group = (pid: number | undefined, agent: string, folder: string | undefined, profile?: string) => (pid !== undefined && input.sessionOf?.(pid)) || `${agent}\0${folder}\0${profile ?? ''}`;
  const groupKey = (a: AgentOnExhibit) => group(a.pids?.[0], a.agent, a.folder, a.profile);

  for (const p of input.presence) {
    if (!on(p.repo)) continue;
    agents.push({ agent: keyOf(p.agent), name: nameOf(p.agent), state: 'live', folder: canonical(p.repo!), at: p.seenAt, pids: [p.pid], ...withProfile(keyOf(p.agent), p.profile) });
  }
  for (const w of input.waiters) {
    if (!on(w.repo)) continue;
    // A session with an MCP server shows as live already; listening says more, so it wins.
    const same = agents.find((a) => a.agent === keyOf(w.agent) && a.folder === canonical(w.repo!) && a.state === 'live' && groupKey(a) === group(w.pid, a.agent, a.folder, w.profile ?? a.profile));
    const entry: AgentOnExhibit = { agent: keyOf(w.agent), name: nameOf(w.agent), state: 'listening', folder: canonical(w.repo!), at: w.since, ...(w.session && SAFE_ID.test(w.session) ? { session: w.session } : {}), pids: [w.pid], ...withProfile(keyOf(w.agent), w.profile), ...(w.problem ? { problem: w.problem } : {}) };
    if (same) Object.assign(same, entry, { at: same.at > entry.at ? same.at : entry.at, pids: [...(same.pids ?? []), w.pid] });
    else agents.push(entry);
  }
  // One entry per agent and folder (several MCP servers from one app are one agent to a person).
  const seen = new Map<string, AgentOnExhibit>();
  const unique = agents
    .sort((a, b) => (a.state === b.state ? b.at.localeCompare(a.at) : a.state === 'listening' ? -1 : 1))
    .filter((a) => {
      const k = groupKey(a);
      const kept = seen.get(k);
      if (kept) {
        // Keep every process, so Stop reaches all of them.
        kept.pids = [...new Set([...(kept.pids ?? []), ...(a.pids ?? [])])];
        return false;
      }
      seen.set(k, a);
      return true;
    })
    .sort((a, b) => b.at.localeCompare(a.at));
  if (unique.length) return { agents: unique };

  // Nobody is on it. Only sessions that worked on this exhibit count: ones that took its
  // comments (the delivery ledger) or that mention it in the agent's own session log.
  const resume = input.resume ?? RECONNECT_RESUME;
  const fresh = input.fresh ?? RECONNECT_FRESH;
  type Cand = { raw: string; at: string; session?: string; cwd?: string; profile?: string };
  const cands: Cand[] = [];
  for (const r of input.deliveries) {
    if (!agentKey(r.to)) continue;
    cands.push({ raw: r.to, at: r.at, ...(r.session && SAFE_ID.test(r.session) ? { session: r.session } : {}), ...(r.repo ? { cwd: r.repo } : {}), ...(r.profile ? { profile: r.profile } : {}) });
  }
  for (const f of input.sessions ?? []) if (SAFE_ID.test(f.session)) cands.push({ raw: f.agent, at: f.at, session: f.session, cwd: f.cwd, ...(f.profile ? { profile: f.profile } : {}) });
  for (const h of input.history) if (agentKey(h.agent)) cands.push({ raw: h.agent!, at: h.date });
  if (!cands.length) return { agents: [] };
  const newest = (list: Cand[]) => list.reduce((m, c) => (Date.parse(c.at) > Date.parse(m.at) ? c : m));
  const ok = (c: Cand) => !!c.session && !!c.cwd && !!resume[keyOf(c.raw)] && (input.resumable?.(keyOf(c.raw), c.session, c.cwd, c.profile) ?? true);
  const live = cands.filter(ok);
  if (live.length) {
    const c = newest(live);
    // Resume with the same path spelling that passed the session-store lookup.
    return { agents: [], last: { agent: keyOf(c.raw), name: nameOf(c.raw), state: 'last', folder: c.cwd!, at: c.at, session: c.session, ...withProfile(keyOf(c.raw), c.profile), canReconnect: true, canStartFresh: !!input.freshFolder && !!fresh[keyOf(c.raw)] } };
  }
  const c = newest(cands);
  const key = keyOf(c.raw);
  const folder = input.freshFolder ?? c.cwd;
  return {
    agents: [],
    last: {
      agent: key,
      name: nameOf(c.raw),
      state: 'last',
      ...(folder ? { folder: canonical(folder) } : {}),
      at: c.at,
      ...withProfile(key, c.profile),
      canReconnect: false,
      why: cands.some((x) => x.session && keyOf(x.raw) === key) ? 'gone' : 'none',
      canStartFresh: !!input.freshFolder && !!fresh[key],
    },
  };
}

/** What a reconnected agent is told when comments wait for it: where to look, never the comments. */
export function reconnectPrompt(exhibit: string, waiting: number, cli = cliCommand()): string {
  if (!waiting) return '';
  return `${waiting === 1 ? 'A comment is' : `${waiting} comments are`} waiting on arteffect exhibit ${exhibit}. Run \`${cli} feedback check\` to read ${waiting === 1 ? 'it' : 'them'}, then make the change and reply in the thread as it describes.`;
}

/**
 * The command that reopens `last` by its exact session id, or (fresh) starts a new session,
 * as argv; undefined when this agent has no such command or there is no session to resume.
 */
export function reconnectArgv(
  last: Pick<AgentOnExhibit, 'agent' | 'session'>,
  prompt: string,
  cfg: { resume: Record<string, string[]>; fresh: Record<string, string[]> } = { resume: RECONNECT_RESUME, fresh: RECONNECT_FRESH },
  startFresh = false,
): string[] | undefined {
  const session = last.session && SAFE_ID.test(last.session) ? last.session : undefined;
  const template = startFresh ? cfg.fresh[last.agent] : session ? cfg.resume[last.agent] : undefined;
  if (!template) return undefined;
  const out: string[] = [];
  for (const arg of template) {
    if (arg === '{prompt}') {
      if (prompt) out.push(prompt);
      continue;
    }
    // An argument that carries the prompt (`--prompt={prompt}`) goes when there is none.
    if (arg.includes('{prompt}') && !prompt) continue;
    if (arg.includes('{session}') && !session) return undefined;
    out.push(arg.replace(/\{session\}/g, session ?? '').replace(/\{prompt\}/g, prompt));
  }
  return out;
}

/**
 * How to open an agent session, before it is flattened into a shell line: the argv to run,
 * the folder to run it in, and what to call the window. The external-terminal launch derives
 * its line from this (specLine); an in-app terminal can take it as is. `host` is reserved
 * for remote sessions and is always undefined (local) for now.
 */
export interface LaunchSpec {
  /** The folder the command runs in. */
  cwd: string;
  /** The command, unquoted: one element per argument. */
  argv: string[];
  /** The window or pane title: "<agent> · <exhibit>" when both are known. */
  title: string;
  /** The exhibit id the session is opened for. */
  exhibit?: string;
  /** The agent key, e.g. "claude-code". */
  agent?: string;
  /** Variables the command runs with, e.g. the agent's profile (CLAUDE_CONFIG_DIR, CODEX_HOME). */
  env?: Record<string, string>;
  /** Where to run it; undefined means this machine. */
  host?: string;
}

/** The title for a launch: "<agent name> · <exhibit>", or whichever is known, or the folder's name. */
export function launchTitle(cwd: string, agent?: string, exhibit?: string): string {
  const name = agent ? agentDisplayName(agent) || agent : undefined;
  if (name && exhibit) return `${name} · ${exhibit}`;
  return name || exhibit || basename(cwd) || cwd;
}

/** A LaunchSpec for argv in cwd. */
export function launchSpec(argv: string[], cwd: string, opts: { agent?: string; exhibit?: string; env?: Record<string, string> } = {}): LaunchSpec {
  return {
    cwd,
    argv: [...argv],
    title: launchTitle(cwd, opts.agent, opts.exhibit),
    ...(opts.exhibit ? { exhibit: opts.exhibit } : {}),
    ...(opts.agent ? { agent: opts.agent } : {}),
    ...(opts.env && Object.keys(opts.env).length ? { env: { ...opts.env } } : {}),
  };
}

/**
 * The LaunchSpec that reopens `last` (or, with startFresh, starts a new session) in its
 * folder, with the model and effort picked in Settings and on the profile (account) the
 * session ran under; undefined when reconnectArgv has no command or there is no folder.
 */
export function reconnectSpec(
  last: Pick<AgentOnExhibit, 'agent' | 'session' | 'folder' | 'profile'>,
  prompt: string,
  opts: { cfg?: { resume: Record<string, string[]>; fresh: Record<string, string[]> }; fresh?: boolean; exhibit?: string } = {},
): LaunchSpec | undefined {
  const bare = reconnectArgv(last, prompt, opts.cfg, opts.fresh);
  if (!bare || !last.folder) return undefined;
  const argv = withAgentDefaults(agentKey(last.agent) ?? last.agent, bare);
  return launchSpec(argv, last.folder, { agent: last.agent, exhibit: opts.exhibit, env: profileEnv(last.agent, last.profile) });
}

/** What a new session is told: which exhibit, and any comments waiting on it. */
export function freshPrompt(exhibit: string, waiting: number, cli = cliCommand()): string {
  return `Pick up work on arteffect exhibit ${exhibit}. Run \`${cli} show ${exhibit}\` to see it.` + (waiting ? ` ${reconnectPrompt(exhibit, waiting, cli)}` : '');
}

/**
 * Whether a folder is a scratch or temp folder (an agent's scratchpad under /tmp, macOS's
 * /var/folders) that isn't a git repo: not somewhere to start new work, so Start a new session isn't offered there.
 */
export function isScratchFolder(p: string, tmp = tmpdir()): boolean {
  const c = canonical(p);
  // A git repo is real work, even in a temp folder.
  if (existsSync(join(c, '.git'))) return false;
  return [tmp, canonical(tmp), '/tmp', '/private/tmp', '/var/tmp', '/private/var/tmp', '/var/folders', '/private/var/folders'].some((t) => c === t || c.startsWith(t.endsWith('/') ? t : t + '/'));
}

// ---- the agents' own session stores ---------------------------------------------------

const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
/**
 * Claude Code keeps a folder's sessions in <profile>/projects/<the path with every other
 * character as ->. Without a profile: the one this process runs under.
 */
function claudeProjects(cwd: string, profile: string) {
  return [...new Set([cwd, canonical(cwd)])].map((path) => ({
    cwd: path, profile, dir: join(profile, 'projects', path.replace(/[^A-Za-z0-9]/g, '-')),
  }));
}
export function claudeProjectDirs(cwd: string, profile = claudeHome()): string[] {
  return claudeProjects(cwd, profile).map((p) => p.dir);
}
export function claudeSessionExists(cwd: string, session: string, profile?: string): boolean {
  return SAFE_ID.test(session) && claudeProjectDirs(cwd, profile).some((d) => existsSync(join(d, `${session}.jsonl`)));
}

const scanCache = new Map<string, { at: number; found: FoundSession[] }>();
/**
 * Claude Code sessions run in `folder` whose log mentions `needle` (the exhibit id), newest
 * first. Looks at the most recent logs only, and caches the answer for a little while.
 */
export function claudeSessionsMentioning(folder: string, needle: string, opts: { maxFiles?: number; maxBytes?: number; ttlMs?: number; profiles?: string[] } = {}): FoundSession[] {
  if (needle.length < 4) return [];
  const key = `${folder}\0${needle}`;
  const hit = scanCache.get(key);
  if (hit && Date.now() - hit.at < (opts.ttlMs ?? 30_000)) return hit.found;
  const found: FoundSession[] = [];
  // Every Claude Code profile on this computer: a session found in one resumes on that one.
  for (const { profile, dir, cwd } of (opts.profiles ?? claudeProfileDirs()).flatMap((pr) => claudeProjects(folder, pr))) {
    let files: { name: string; mtime: number; size: number }[];
    try {
      files = readdirSync(dir).filter((n) => n.endsWith('.jsonl')).map((name) => {
        const st = statSync(join(dir, name));
        return { name, mtime: st.mtimeMs, size: st.size };
      });
    } catch {
      continue;
    }
    files.sort((a, b) => b.mtime - a.mtime);
    for (const f of files.slice(0, opts.maxFiles ?? 40)) {
      if (f.size > (opts.maxBytes ?? 32 * 1024 * 1024)) continue;
      const session = f.name.slice(0, -'.jsonl'.length);
      if (!SAFE_ID.test(session) || found.some((x) => x.session === session)) continue;
      try {
        if (readFileSync(join(dir, f.name), 'utf8').includes(needle)) found.push({ agent: 'claude-code', session, cwd, profile, at: new Date(f.mtime).toISOString() });
      } catch {
        // Unreadable: skip.
      }
    }
  }
  scanCache.set(key, { at: Date.now(), found });
  return found;
}

const codexIndexes = new Map<string, { at: number; ids: Set<string> }>();
/** Codex keeps sessions as sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl under CODEX_HOME (or `profile`). */
export function codexSessionExists(session: string, profile = process.env.CODEX_HOME || join(homedir(), '.codex')): boolean {
  let codexIndex = codexIndexes.get(profile);
  if (!codexIndex || Date.now() - codexIndex.at > 60_000) {
    const ids = new Set<string>();
    const root = join(profile, 'sessions');
    const walk = (dir: string, depth: number) => {
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        return;
      }
      for (const n of names) {
        if (depth < 3) walk(join(dir, n), depth + 1);
        else {
          const m = n.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i);
          if (m) ids.add(m[1].toLowerCase());
        }
      }
    };
    walk(root, 0);
    codexIndex = { at: Date.now(), ids };
    codexIndexes.set(profile, codexIndex);
  }
  // Codex also accepts thread names; only uuids can be checked here.
  return !/^[0-9a-f-]{36}$/i.test(session) || codexIndex.ids.has(session.toLowerCase());
}

/**
 * Whether `agent` can still resume `session` from `cwd`, in its `profile` folder when known.
 * Agents whose stores we don't know: assume yes.
 */
export function sessionResumable(agent: string, session: string, cwd: string, profile?: string): boolean {
  if (agent === 'claude-code') return claudeSessionExists(cwd, session, profile);
  if (agent === 'codex') return codexSessionExists(session, profile);
  return true;
}

/** POSIX shell quoting, only where needed so the line stays readable. */
export function shellQuote(arg: string): string {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
}

/**
 * The line typed into the terminal: go to the folder, then resume, with any variables (the
 * agent's profile) set for that one command. Also what Copy command copies.
 */
export function shellLine(argv: string[], cwd: string, env: Record<string, string> = {}): string {
  const vars = Object.entries(env).map(([k, v]) => `${k}=${shellQuote(v)} `).join('');
  return `cd ${shellQuote(cwd)} && ${vars}${argv.map(shellQuote).join(' ')}`;
}

/** The shell line for a LaunchSpec, what the external terminal runs and Copy command copies. */
export function specLine(spec: Pick<LaunchSpec, 'argv' | 'cwd' | 'env'>): string {
  return shellLine(spec.argv, spec.cwd, spec.env);
}

const appleString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * Terminal apps Reconnect (and a visible wake) can open. `mac` is the app name; `bin` the
 * Linux command and `exec` the arguments that come between it and the command to run
 * (`ghostty -e cmd...`, `gnome-terminal -- cmd...`, `foot cmd...`).
 */
export const TERMINALS: { id: string; name: string; mac?: string; bin?: string; exec?: string[] }[] = [
  { id: 'terminal', name: 'Terminal', mac: 'Terminal' },
  { id: 'iterm', name: 'iTerm', mac: 'iTerm' },
  { id: 'ghostty', name: 'Ghostty', mac: 'Ghostty', bin: 'ghostty', exec: ['-e'] },
  { id: 'wezterm', name: 'WezTerm', mac: 'WezTerm', bin: 'wezterm', exec: ['start', '--'] },
  { id: 'kitty', name: 'kitty', mac: 'kitty', bin: 'kitty', exec: [] },
  { id: 'alacritty', name: 'Alacritty', mac: 'Alacritty', bin: 'alacritty', exec: ['-e'] },
  { id: 'foot', name: 'foot', bin: 'foot', exec: [] },
  { id: 'konsole', name: 'Konsole', bin: 'konsole', exec: ['-e'] },
  { id: 'gnometerminal', name: 'GNOME Terminal', bin: 'gnome-terminal', exec: ['--'] },
  { id: 'xterm', name: 'xterm', bin: 'xterm', exec: ['-e'] },
];

/** What terminalArgv looks at on this machine; tests pass their own. */
export interface TerminalSystem {
  onPath: (bin: string) => boolean;
  env: NodeJS.ProcessEnv;
}
const onPath = (bin: string) => (process.env.PATH ?? '').split(delimiter).some((d) => d && existsSync(join(d, bin)));
const realSystem = (): TerminalSystem => ({ onPath, env: process.env });

/**
 * The Linux "System default", in the order desktops and people tend to set it: the
 * freedesktop default-terminal launcher (xdg-terminal-exec, which reads the person's
 * xdg-terminals.list), then $TERMINAL, then Debian's x-terminal-emulator, then the first
 * known terminal installed. Each comes back as the argv prefix to put before the command.
 */
export function linuxDefaultTerminal(sys: TerminalSystem = realSystem()): { name: string; prefix: string[] } | undefined {
  if (sys.onPath('xdg-terminal-exec')) return { name: 'xdg-terminal-exec', prefix: ['xdg-terminal-exec'] };
  const env = sys.env.TERMINAL?.trim();
  if (env) {
    const known = TERMINALS.find((t) => t.bin && t.bin === basename(env));
    return known ? { name: known.name, prefix: [env, ...known.exec!] } : { name: basename(env), prefix: [env, '-e'] };
  }
  if (sys.onPath('x-terminal-emulator')) return { name: 'x-terminal-emulator', prefix: ['x-terminal-emulator', '-e'] };
  const first = TERMINALS.find((t) => t.bin && sys.onPath(t.bin));
  return first ? { name: first.name, prefix: [first.bin!, ...first.exec!] } : undefined;
}

/**
 * Where a macOS app is installed, or undefined. Opening it by path doesn't depend on Launch
 * Services resolving its name, which can fail ("Unable to find application named 'Ghostty'")
 * even with the app in /Applications.
 */
export function macAppPath(app: string, home = homedir()): string | undefined {
  const names = app === 'iTerm' ? ['iTerm.app', 'iTerm2.app'] : [`${app}.app`];
  for (const d of ['/Applications', '/System/Applications/Utilities', join(home, 'Applications')]) for (const n of names) if (existsSync(join(d, n))) return join(d, n);
  return undefined;
}

/** The terminals installed here, for the Settings menu. On Linux the system default comes first. */
export function installedTerminals(platform: NodeJS.Platform = process.platform, home = homedir(), sys: TerminalSystem = realSystem()): { id: string; name: string }[] {
  if (platform === 'darwin') {
    const has = (app: string) => app === 'Terminal' || !!macAppPath(app, home);
    return TERMINALS.filter((t) => t.mac && has(t.mac)).map(({ id, name }) => ({ id, name }));
  }
  if (platform === 'linux') {
    const def = linuxDefaultTerminal(sys);
    const installed = TERMINALS.filter((t) => t.bin && sys.onPath(t.bin)).map(({ id, name }) => ({ id, name }));
    return def ? [{ id: 'default', name: `System default (${def.name})` }, ...installed] : installed;
  }
  return [];
}

/** The id of a configured terminal ("Ghostty", "ghostty", "iTerm2", "GNOME Terminal" all work), or undefined for the default. */
export function terminalId(terminal: string | undefined): string | undefined {
  if (!terminal) return undefined;
  const t = terminal.toLowerCase().replace(/[^a-z]/g, '').replace(/^iterm\d*$/, 'iterm');
  return t === APP_TERMINAL || t === SYSTEM_TERMINAL || TERMINALS.some((x) => x.id === t) ? t : undefined;
}

/**
 * "In the app": sessions open in a pane of the desktop app's workbench (TTY7 D38). Where no
 * workbench asks for them (a browser, the app without terminals, a wake with no workbench
 * open) they fall back to the system default terminal: terminalArgv treats it as unset.
 * With no terminal picked it's the default too, wherever a workbench is open (D39).
 */
export const APP_TERMINAL = 'app';
/** The system default terminal, picked on purpose: never the app (D39). */
export const SYSTEM_TERMINAL = 'default';
/** Whether a workbench should open sessions itself: "In the app", or nothing picked (D39). */
export const opensInApp = (terminal: string | string[] | undefined) => terminal === undefined || terminal === APP_TERMINAL;

/**
 * The configured terminal, or undefined (the default) when it is a known app that isn't
 * installed here: a terminal picked in Settings and later removed, or a config copied from
 * another computer. Custom argvs and unknown names are kept as they are.
 */
export function availableTerminal(terminal: string | string[] | undefined, platform: NodeJS.Platform = process.platform, home = homedir(), sys?: TerminalSystem): string | string[] | undefined {
  if (!terminal || Array.isArray(terminal)) return terminal;
  const id = terminalId(terminal);
  if (!id || (platform !== 'darwin' && platform !== 'linux')) return terminal;
  if (platform === 'linux' && !TERMINALS.some((t) => t.id === id && t.bin)) return terminal;
  return installedTerminals(platform, home, sys).some((t) => t.id === id) ? terminal : undefined;
}

/** The name a person knows a configured terminal by ("Ghostty"), for messages. */
export function terminalName(terminal: string | string[] | undefined, platform: NodeJS.Platform = process.platform): string {
  if (Array.isArray(terminal)) return terminal[0] ? basename(terminal[0]) : 'your terminal';
  const t = TERMINALS.find((x) => x.id === terminalId(terminal));
  if (t) return t.name;
  return terminal || (platform === 'darwin' ? 'Terminal' : 'your terminal');
}

/** A launch that failed because the terminal app isn't there, as opposed to the command failing. */
const MISSING_APP = /Unable to find application|ENOENT|not found|No such file/i;

/**
 * How to open a terminal window running `line`, as argv, or undefined where we don't know
 * how. `terminal` is a name from TERMINALS (default: Terminal on macOS, linuxDefaultTerminal
 * on Linux) or an argv with {command}. Apps other than macOS Terminal and iTerm run the line
 * in the person's login shell, so their PATH applies, and stay open on a shell afterwards.
 */
export function terminalArgv(line: string, platform: NodeJS.Platform = process.platform, terminal?: string | string[], shell = process.env.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/sh'), sys?: TerminalSystem, home = homedir()): string[] | undefined {
  if (Array.isArray(terminal)) return terminal.length ? terminal.map((a) => a.replace(/\{command\}/g, line)) : undefined;
  const id = terminalId(terminal);
  const run = [shell, '-lc', `${line}; exec ${shellQuote(shell)} -l`];
  if (platform === 'darwin') {
    if (id === 'iterm') {
      return ['osascript', '-e', 'tell application "iTerm"', '-e', 'activate', '-e', 'set w to (create window with default profile)', '-e', `tell current session of w to write text ${appleString(line)}`, '-e', 'end tell'];
    }
    const app = (name: string) => macAppPath(name, home) ?? name;
    if (id === 'ghostty') return ['open', '-na', app('Ghostty'), '--args', '-e', ...run];
    if (id === 'wezterm') return ['open', '-na', app('WezTerm'), '--args', 'start', '--', ...run];
    if (id === 'kitty') return ['open', '-na', app('kitty'), '--args', ...run];
    if (id === 'alacritty') return ['open', '-na', app('Alacritty'), '--args', '-e', ...run];
    return ['osascript', '-e', 'tell application "Terminal"', '-e', 'activate', '-e', `do script ${appleString(line)}`, '-e', 'end tell'];
  }
  if (platform === 'linux') {
    const known = TERMINALS.find((t) => t.id === id && t.bin);
    if (known) return [known.bin!, ...known.exec!, ...run];
    const def = linuxDefaultTerminal(sys);
    return def ? [...def.prefix, ...run] : undefined;
  }
  return undefined;
}

export interface ReconnectResult {
  ok: boolean;
  /** The line to paste into a terminal, for Copy command and when no terminal could open. */
  command: string;
  /** The structured launch the command was derived from, when there is one. */
  spec?: LaunchSpec;
  /** Nothing was opened: the workbench that asked opens `command` in a pane of its own. */
  inApp?: boolean;
  error?: string;
  /** Opened, but not where Settings says (the chosen terminal isn't installed): tell the person. */
  note?: string;
}

export type Launcher = (argv: string[]) => Promise<{ ok: boolean; error?: string }>;

/**
 * The environment to start an agent with: this process's, minus anything an agent session
 * set. A viewer started from inside Claude Code (or a hook) carries that session's markers
 * and credentials (CLAUDECODE, CLAUDE_CODE_*, ANTHROPIC_*); a new session that inherits them
 * runs on the parent's short-lived sign-in, on API billing, and without saving its
 * transcript. The terminal's login shell puts back whatever the person's own profile sets.
 */
export function cleanAgentEnv(env: NodeJS.ProcessEnv = process.env, opts: { keepKeys?: boolean } = {}): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!AGENT_ENV.test(k) && (opts.keepKeys || !API_ENV.test(k))) out[k] = v;
  return out;
}
/** Set by a running agent session for itself and its children. */
const AGENT_ENV = /^(CLAUDECODE$|CLAUDE_(?!CONFIG_DIR$)|CODEX_SANDBOX|CODEX_THREAD|CODEX_SESSION|OPENCODE$|OPENCODE_SESSION|CURSOR_AGENT|CURSOR_TRACE)/;
/**
 * Credentials, endpoints and which profile: a terminal's login shell sets the person's own
 * again (and the folder's profile rule is set on the command), a background run keeps them.
 */
const API_ENV = /^(ANTHROPIC_|CLAUDE_CONFIG_DIR$|CODEX_HOME$)/;

const launch: Launcher = (argv) =>
  new Promise((done) => {
    execFile(argv[0], argv.slice(1), { timeout: 15_000, env: cleanAgentEnv() }, (err, _out, stderr) => {
      if (!err) return done({ ok: true });
      const why = String(stderr ?? '').trim().split('\n').pop() || err.message.split('\n')[0];
      done({ ok: false, error: why.slice(0, 300) });
    });
  });

/** Opens the last agent's session (or, with fresh, a new one) in a new terminal window. */
export async function reconnect(
  last: Pick<AgentOnExhibit, 'agent' | 'session' | 'folder' | 'profile'>,
  prompt: string,
  deps: { launcher?: Launcher; platform?: NodeJS.Platform; fresh?: boolean; exhibit?: string; inApp?: boolean; appOnly?: boolean; installed?: (terminal: string | string[] | undefined) => boolean } = {},
): Promise<ReconnectResult> {
  const cfg = reconnectConfig();
  // The model and effort picked in Settings, on the profile (account) the session ran under,
  // never whichever one the viewer has.
  const spec = reconnectSpec(last, prompt, { cfg, fresh: deps.fresh, exhibit: deps.exhibit });
  if (!spec) return { ok: false, command: '', error: `Don't know how to ${deps.fresh ? 'start' : 'resume'} ${agentDisplayName(last.agent) || 'this agent'}` };
  if (!existsSync(spec.cwd)) return { ok: false, command: '', error: `The folder ${spec.cwd} is gone` };
  const command = specLine(spec);
  // Asked from the workbench, with "In the app" (or nothing) picked: the workbench opens it.
  // appOnly: the app asked from another computer (a forwarded viewer), so a window here is no use.
  if (deps.inApp && (deps.appOnly || opensInApp(cfg.terminal))) return { ok: true, command, spec, inApp: true };
  const platform = deps.platform ?? process.platform;
  const launcher = deps.launcher ?? launch;
  // "In the app" and "default" outside a workbench are the system default terminal (D39).
  const wanted = cfg.terminal === APP_TERMINAL || cfg.terminal === SYSTEM_TERMINAL ? undefined : cfg.terminal;
  // A terminal picked in Settings that isn't installed (any more): use the default instead.
  const chosen = deps.installed ? (deps.installed(wanted) ? wanted : undefined) : availableTerminal(wanted, platform);
  const term = terminalArgv(command, platform, chosen);
  if (!term) return { ok: false, command, spec, error: 'No terminal to open here. Copy the command, or pick a terminal in Settings › Agents' };
  const missing = wanted !== undefined && chosen === undefined;
  const r = await launcher(term);
  const fellBack = `${terminalName(wanted, platform)} isn’t installed, so it opened in ${terminalName(undefined, platform)}. Pick another terminal in Settings › Agents`;
  if (r.ok) return { ok: true, command, spec, ...(missing ? { note: fellBack } : {}) };
  // The configured app is there by name but the system can't find it: try the default once.
  if (chosen !== undefined && !Array.isArray(chosen) && MISSING_APP.test(r.error ?? '')) {
    const def = terminalArgv(command, platform, undefined);
    const again = def && (await launcher(def));
    if (again && again.ok) return { ok: true, command, spec, note: fellBack };
  }
  const name = terminalName(chosen, platform);
  const why = r.error && MISSING_APP.test(r.error) ? `Couldn’t open ${name}: it isn’t installed` : `Couldn’t open ${name}${r.error ? ` (${r.error})` : ''}`;
  return { ok: false, command, spec, error: `${why}. Copy the command, or pick a terminal in Settings › Agents` };
}
