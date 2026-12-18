import { execFile, execFileSync } from 'node:child_process';
import { readFileSync, readlinkSync, renameSync, writeFileSync, mkdirSync } from 'node:fs';
import { recordAlive } from './procs.js';
import { basename, join } from 'node:path';
import { agentDisplayName, agentKey } from './agent-names.js';
import type { FeedbackItem } from './comments.js';
import type { DeliveryRecord } from './delivery.js';
import { livePresence, liveWaiters, type Presence, type Waiter } from './presence.js';
import { canonical } from './repos.js';
import { homeStorePath } from './workspace.js';
import { readConfig, type Config } from './config.js';
import { heldForProfile } from './profiles.js';
import { COMMENT_AGENTS } from './comment-agent.js';

/**
 * Which agent a comment goes to. Several agents can be running on the same project (a
 * Claude Code session in one terminal, OpenCode in another), and any of them could take
 * any comment. These rules pick one:
 *
 * 1. A comment that @mentions agents (`@OpenCode`, `@Claude Code`) goes only to them.
 * 2. Otherwise it goes first to the agent that has it already (an earlier message in the
 *    same thread was handed to it), else to the exhibit's owner: the agent a person picked
 *    in the viewer, or by default the agent that created the exhibit. While that agent is
 *    running, others leave the comment alone for OWNER_GRACE_MS.
 * 3. After that, or when the preferred agent isn't running, the first agent to ask gets it.
 *
 * Among the agents a rule allows, a session in one of the desktop workbench's shells goes
 * first (D43): while one runs on the exhibit, sessions elsewhere leave the comment to it
 * for OWNER_GRACE_MS. It never overrides a mention or the owner, only picks between
 * sessions they allow.
 *
 * Every agent still sees every thread (exhibit_feedback_list, `feedback list`); routing
 * only decides who is handed a comment to act on. A session the person stopped in the
 * viewer is handed nothing.
 */

/** Agents a person can @mention, in the order the composer offers them. */
export const MENTIONABLE: { key: string; name: string }[] = [
  { key: 'claude-code', name: 'Claude Code' },
  { key: 'codex', name: 'Codex' },
  { key: 'cursor', name: 'Cursor' },
  { key: 'opencode', name: 'OpenCode' },
];

const MENTION = /(^|[^\w@])@(claude[ -]?code|claude|codex|cursor|open[ -]?code)(?![\w-])/gi;

/** The agents a message @mentions, as keys ("claude-code", "opencode"), in order, without repeats. */
export function mentionsIn(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(MENTION)) {
    const k = agentKey(m[2].replace(/[ -]/g, ''));
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}

/** How long the preferred agent (thread holder or owner) has a comment to itself while it runs. */
export const OWNER_GRACE_MS = 60_000;

// ---- owners --------------------------------------------------------------------

export interface OwnerRecord {
  agent: string;
  at: string;
}

const OWNERS = 'owners.json';
const STOPPED = 'stopped.json';

function readJson<T>(file: string, key: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))[key];
  } catch {
    return undefined;
  }
}
function writeJson(file: string, value: unknown): void {
  mkdirSync(homeStorePath(), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  renameSync(tmp, file);
}

/** Owners a person picked in the viewer, keyed by exhibit id. */
export function readOwners(home = homeStorePath()): Record<string, OwnerRecord> {
  return readJson<Record<string, OwnerRecord>>(join(home, OWNERS), 'exhibits') ?? {};
}

/** Picks an exhibit's owner (an agent key), or with undefined goes back to the default. */
export function setOwner(exhibit: string, agent: string | undefined): void {
  const file = join(homeStorePath(), OWNERS);
  const all = readOwners();
  const key = agentKey(agent);
  if (agent !== undefined && !key) throw new Error(`Unknown agent: ${agent}`);
  if (key) all[exhibit] = { agent: key, at: new Date().toISOString() };
  else delete all[exhibit];
  writeJson(file, { exhibits: all });
}

/**
 * The default owner: the agent that created the exhibit, so the agent a person started
 * the work with stays in charge even if another session edits it later. That is the
 * oldest version saved by an agent (history comes newest first); with none, no owner.
 */
export function autoOwner(history: { agent?: string }[]): string | undefined {
  for (let i = history.length - 1; i >= 0; i--) {
    const k = agentKey(history[i].agent);
    if (k) return k;
  }
  return undefined;
}

/** How far back to look for the agent that created an exhibit. */
export const OWNER_HISTORY = 5000;

/** An exhibit's owner: picked by a person, else the agent that created it. */
export function ownerOf(exhibit: string, history: { agent?: string }[], owners = readOwners()): { agent: string; picked: boolean } | undefined {
  const picked = owners[exhibit];
  if (picked && agentKey(picked.agent)) return { agent: picked.agent, picked: true };
  const auto = autoOwner(history);
  return auto ? { agent: auto, picked: false } : undefined;
}

// ---- stopped sessions ----------------------------------------------------------

/** A session the person told to stop taking comments, from the viewer's agents chip. */
export interface StoppedSession {
  agent: string;
  /** The presence or waiter process the person clicked. */
  pid?: number;
  /** The agent's own process (Claude Code, OpenCode...), when it was found. */
  agentPid?: number;
  session?: string;
  at: string;
}

/** How long a stop on a session that has exited is kept, so a wake doesn't bring it back. */
const STOP_KEEP_MS = 7 * 24 * 3600_000;


/** Sessions stopped now. Forgets stops on processes that exited, unless a session id could bring them back. */
export function readStopped(home = homeStorePath(), now = Date.now()): StoppedSession[] {
  const list = readJson<StoppedSession[]>(join(home, STOPPED), 'sessions') ?? [];
  const out: StoppedSession[] = [];
  for (const s of list) {
    // A stop from before a restart no longer names that process, whatever has its pid now.
    if (recordAlive(stopAgentPid(s) ?? s.pid, Date.parse(s.at), now)) out.push(s);
    // Its session id could still bring it back, so the stop stays, without the pids: after
    // they're free, another session's processes get those numbers and would count as stopped.
    else if (s.session && now - Date.parse(s.at) < STOP_KEEP_MS) out.push({ agent: s.agent, session: s.session, at: s.at });
  }
  return out;
}

export function stopSession(s: Omit<StoppedSession, 'at'>): StoppedSession[] {
  const next = [...readStopped().filter((x) => !sameSession(x, s)), { ...s, at: new Date().toISOString() }];
  writeJson(join(homeStorePath(), STOPPED), { sessions: next });
  return next;
}

export function resumeSession(s: Pick<StoppedSession, 'pid' | 'session'>): StoppedSession[] {
  const next = readStopped().filter((x) => !sameSession(x, s));
  writeJson(join(homeStorePath(), STOPPED), { sessions: next });
  return next;
}

function sameSession(a: Pick<StoppedSession, 'pid' | 'session'>, b: Pick<StoppedSession, 'pid' | 'session'>): boolean {
  return (!!a.session && a.session === b.session) || (!!a.pid && a.pid === b.pid);
}

/** Whether a presence or waiter entry belongs to a stopped session. */
export function isStopped(stopped: StoppedSession[], e: { pid?: number; session?: string }): boolean {
  return stopped.some((s) => {
    const own = stopAgentPid(s);
    return sameSession(s, e) || (!!own && own === e.pid);
  });
}

/**
 * Whether this process works for a stopped session: its session id was stopped, or a
 * stopped agent process is one of its ancestors (the hook, CLI or MCP server it runs).
 */
export function callerStopped(stopped: StoppedSession[], session?: string, table?: ProcTable, self = process.pid): boolean {
  if (!stopped.length) return false;
  if (session && stopped.some((s) => s.session === session)) return true;
  const pids = new Set(stopped.flatMap((s) => [stopAgentPid(s), s.pid].filter((p): p is number => !!p)));
  if (!pids.size) return false;
  return ancestorsOf(self, table ?? procTable()).some((p) => pids.has(p.pid));
}

// ---- processes -----------------------------------------------------------------

export interface Proc {
  pid: number;
  ppid: number;
  tty: string;
  args: string;
}
export type ProcTable = Map<number, Proc>;

/** Every process, from `ps`. Empty where there is no `ps` (Windows). */
export function procTable(): ProcTable {
  const out: ProcTable = new Map();
  try {
    const raw = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,tty=,args='], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    for (const line of raw.split('\n')) {
      const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
      if (m) out.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), tty: m[3], args: m[4] });
    }
  } catch {
    // No ps.
  }
  return out;
}

/** The process and its parents, nearest first. */
export function ancestorsOf(pid: number, table: ProcTable): Proc[] {
  const out: Proc[] = [];
  const seen = new Set<number>();
  for (let p = table.get(pid); p && !seen.has(p.pid); p = table.get(p.ppid)) {
    seen.add(p.pid);
    out.push(p);
    if (p.ppid <= 1) break;
  }
  return out;
}

/** Which agent a command line runs, by its program name (or the script node or bun runs). */
export function agentOfArgs(args: string): string | undefined {
  // The program part: up to the first flag. Paths can hold spaces ("Application Support").
  const prog = args.split(/\s-/)[0];
  // A desktop app (Claude.app, Cursor.app...) is never the agent session, even when it starts
  // one. A CLI shipped inside a bundle (claude.app/Contents/MacOS/claude) still is: CLI names are
  // lower case, app names are not.
  if (isGuiApp(args) && !/\.app\/Contents\/MacOS\/(claude|opencode|codex|cursor-agent)$/.test(prog)) return undefined;
  const names = prog.split(/\s+/).map((w) => basename(w));
  // Program names are matched case-sensitively: the CLIs are lower case, the apps are not.
  const ends = (re: RegExp) => re.test(prog) || names.slice(0, 2).some((n) => re.test(n));
  if (/@anthropic-ai\/claude-code\b/.test(prog) || ends(/(?:^|\/)\.?claude$/)) return 'claude-code';
  if (ends(/(?:^|\/)\.?opencode$/)) return 'opencode';
  if (ends(/(?:^|\/)codex$/)) return 'codex';
  if (ends(/(?:^|\/)cursor-agent$/)) return 'cursor';
  return undefined;
}

/** A macOS app bundle's own process, e.g. /Applications/Claude.app/Contents/MacOS/Claude. */
export function isGuiApp(args: string): boolean {
  return /\.app\/Contents\/MacOS\//.test(args);
}

const TERMINALS: [RegExp, string][] = [
  [/\btmux\b/i, 'tmux'],
  [/\bscreen\b/, 'screen'],
  [/Terminal\.app/, 'Terminal'],
  [/iTerm/, 'iTerm'],
  [/ghostty/i, 'Ghostty'],
  [/wezterm/i, 'WezTerm'],
  [/kitty/i, 'kitty'],
  [/alacritty/i, 'Alacritty'],
  [/Warp\.app/, 'Warp'],
  [/Cursor\.app|Cursor Helper/, 'Cursor'],
  [/Visual Studio Code|Code Helper/, 'VS Code'],
  [/Zed\.app/, 'Zed'],
];

/** Where an agent session runs, for "Show session". */
export interface SessionPlace {
  /** The agent's own process, when found. */
  agentPid?: number;
  agent?: string;
  /** The terminal app it runs in ("Ghostty", "Terminal", "tmux"), when found. */
  terminal?: string;
  /** Its terminal device, e.g. "ttys004"; absent when it runs without one (in the background). */
  tty?: string;
  /** The agent's command line, shortened. */
  command?: string;
  /**
   * The terminal was found as the same agent's window in the same folder, not above this
   * process: good enough to show, not to quit (agentPid is the background process).
   */
  viaFolder?: boolean;
  /**
   * agentPid is a background server that serves every session of this agent (OpenCode's
   * `opencode serve`), not this session's own process: never stop or quit it for one session.
   */
  shared?: boolean;
}

const hasTty = (p: Proc | undefined) => !!p && p.tty !== '??' && p.tty !== '?' && p.tty !== '-';

function terminalIn(procs: Proc[]): string | undefined {
  for (const p of procs) {
    const hit = TERMINALS.find(([re]) => re.test(p.args));
    if (hit) return hit[1];
  }
  // No terminal: a desktop app that runs the session (the Claude app), by its bundle name.
  // The agent's own CLI, even when it lives in a bundle, isn't that app.
  for (const p of procs) {
    // The program's own bundle: the first .app in the path the command line starts with, so
    // a helper that is handed the CLI's path (Claude.app's "disclaimer") names Claude, not claude.
    const app = p.args.match(/^\/.*?\/([^/]+)\.app\/Contents\//);
    if (app && !agentOfArgs(p.args)) return app[1];
  }
  return undefined;
}

/** A process's working folder: /proc on Linux, lsof on macOS. */
export function cwdOf(pids: number[]): Map<number, string> {
  const out = new Map<number, string>();
  if (!pids.length) return out;
  if (process.platform === 'linux') {
    for (const pid of pids) {
      try {
        out.set(pid, canonical(readlinkSync(`/proc/${pid}/cwd`)));
      } catch {
        // Gone, or not ours.
      }
    }
    return out;
  }
  try {
    const raw = execFileSync('lsof', ['-a', '-d', 'cwd', '-p', pids.join(','), '-Fpn'], { encoding: 'utf8', timeout: 5000 });
    let pid = 0;
    for (const line of raw.split('\n')) {
      if (line.startsWith('p')) pid = Number(line.slice(1));
      else if (line.startsWith('n') && pid) out.set(pid, canonical(line.slice(1)));
    }
  } catch {
    // No lsof.
  }
  return out;
}

/**
 * Finds the agent process above `pid` (an MCP server or hook it runs) and the terminal it
 * runs in. Some agents (OpenCode) run tools from a background process with no terminal;
 * then the terminal is found further up the parents, or, failing that, as the session of
 * the same agent that runs in a terminal in the same folder (`folder`).
 */
export function placeOf(pid: number, table: ProcTable = procTable(), folder?: string, cwds: (pids: number[]) => Map<number, string> = cwdOf): SessionPlace {
  const chain = ancestorsOf(pid, table);
  if (!chain.length) return {};
  // The MCP server or hook itself is chain[0]; the agent is the nearest ancestor that looks like one.
  const ai = chain.findIndex((p, i) => i > 0 && agentOfArgs(p.args));
  let agentProc: Proc | undefined = ai > 0 ? chain[ai] : chain[1];
  const agent = ai > 0 ? agentOfArgs(chain[ai].args) : undefined;
  const above = ai > 0 ? chain.slice(ai) : chain.slice(1);
  let terminal = terminalIn(above);
  let ttyProc = above.find(hasTty);
  if (ttyProc && agentOfArgs(ttyProc.args) === agent) agentProc = ttyProc;
  let viaFolder = false;
  // Only for agents that run tools from a server with no terminal (OpenCode). A headless
  // Claude Code or Codex run really has no window, and must not be mistaken for another
  // session in the same folder.
  if (!ttyProc && agent && SERVER_AGENTS.has(agent) && folder) {
    // The same agent, in a terminal, in this folder: the window the person works in.
    const mine = new Set(chain.map((p) => p.pid));
    const cands = [...table.values()].filter((p) => hasTty(p) && !mine.has(p.pid) && agentOfArgs(p.args) === agent);
    const dirs = cands.length ? cwds(cands.map((p) => p.pid)) : new Map<number, string>();
    const want = canonical(folder);
    const same = cands.filter((p) => dirs.get(p.pid) === want);
    if (same.length === 1) {
      ttyProc = same[0];
      viaFolder = true;
      terminal = terminalIn(ancestorsOf(same[0].pid, table).slice(1)) ?? terminal;
    }
  }
  const shared = !!agent && SERVER_AGENTS.has(agent) && !!agentProc && !hasTty(agentProc);
  return {
    ...(agentProc ? { agentPid: agentProc.pid, command: agentProc.args.slice(0, 160) } : {}),
    ...(agent ? { agent } : {}),
    ...(shared ? { shared: true } : {}),
    ...(terminal ? { terminal } : {}),
    ...(ttyProc ? { tty: ttyProc.tty } : {}),
    ...(viaFolder ? { viaFolder: true } : {}),
  };
}

/** Agents that run tools from a background server, apart from the terminal the person sees. */
const SERVER_AGENTS = new Set(['opencode']);

/**
 * The agent process a stop can rely on. For agents that run tools from one shared server
 * (OpenCode), that process serves every session, so it must never stand for one session:
 * a stop recorded against it would stop them all, for as long as the server runs.
 */
function stopAgentPid(s: StoppedSession): number | undefined {
  return SERVER_AGENTS.has(s.agent) ? undefined : s.agentPid;
}

/** The agent that runs this process, from its environment or its parent processes. */
export function detectAgent(env = process.env): string | undefined {
  if (env.CLAUDECODE === '1' || env.CLAUDE_CODE_ENTRYPOINT) return 'claude-code';
  if (env.OPENCODE === '1' || env.OPENCODE_BIN_PATH) return 'opencode';
  if (env.CODEX_SANDBOX || env.CODEX_MANAGED_BY_NPM || env.CODEX_HOME) return 'codex';
  if (env.CURSOR_AGENT) return 'cursor';
  for (const p of ancestorsOf(process.pid, procTable()).slice(1)) {
    const a = agentOfArgs(p.args);
    if (a) return a;
  }
  return undefined;
}

const APP_NAMES: Record<string, string> = {
  Ghostty: 'Ghostty',
  WezTerm: 'WezTerm',
  kitty: 'kitty',
  Alacritty: 'Alacritty',
  Warp: 'Warp',
  Cursor: 'Cursor',
  'VS Code': 'Visual Studio Code',
  Zed: 'Zed',
};

const FOCUS_TERMINAL = `on run argv
  set t to item 1 of argv
  tell application "Terminal"
    repeat with w in windows
      repeat with tb in tabs of w
        if tty of tb is t then
          set selected of tb to true
          set index of w to 1
          activate
          return "ok"
        end if
      end repeat
    end repeat
  end tell
  return "none"
end run`;

const FOCUS_ITERM = `on run argv
  set t to item 1 of argv
  tell application "iTerm2"
    repeat with w in windows
      repeat with tb in tabs of w
        repeat with s in sessions of tb
          if tty of s is t then
            tell w to select
            tell tb to select
            tell s to select
            activate
            return "ok"
          end if
        end repeat
      end repeat
    end repeat
  end tell
  return "none"
end run`;

/**
 * Brings a session's terminal to the front: the exact tab in Terminal and iTerm (found by
 * its tty), the app for other terminals. macOS only. Nothing a person typed goes on the
 * command line: the app comes from a fixed table and the tty must look like one.
 */
export function focusSession(place: SessionPlace, platform = process.platform): Promise<{ ok: boolean; how: 'tab' | 'app' | 'none' }> {
  return new Promise((done) => {
    if (platform !== 'darwin' || !place.terminal) return done({ ok: false, how: 'none' });
    const tty = place.tty && /^[A-Za-z0-9/]+$/.test(place.tty) ? (place.tty.startsWith('/dev/') ? place.tty : `/dev/${place.tty}`) : undefined;
    const script = place.terminal === 'Terminal' ? FOCUS_TERMINAL : place.terminal === 'iTerm' ? FOCUS_ITERM : undefined;
    if (script && tty) {
      execFile('osascript', ['-e', script, tty], { timeout: 10_000 }, (err, out) => done({ ok: !err && String(out).trim() === 'ok', how: !err && String(out).trim() === 'ok' ? 'tab' : 'none' }));
      return;
    }
    // Known terminals by their app name; any other app by the bundle name read from its own process path.
    const app = APP_NAMES[place.terminal] ?? (place.terminal === 'Terminal' ? 'Terminal' : place.terminal === 'iTerm' ? 'iTerm' : /^[\w .-]{1,60}$/.test(place.terminal) && !['tmux', 'screen'].includes(place.terminal) ? place.terminal : undefined);
    if (!app) return done({ ok: false, how: 'none' });
    execFile('open', ['-a', app], { timeout: 10_000 }, (err) => done({ ok: !err, how: err ? 'none' : 'app' }));
  });
}

// ---- routing -------------------------------------------------------------------

/** Who is asking for comments. */
export interface Claimer {
  agent: string;
  session?: string;
  /** It runs in one of the workbench's shells (D43). */
  inPane?: boolean;
  /** It is the comment agent for this exhibit (ARTEFFECT_COMMENT_EXHIBIT, comment-agent.ts). */
  commentFor?: string;
}

export interface RouteContext {
  /** Agent keys running on each exhibit now (not stopped), by exhibit id. */
  liveOn: (exhibit: string) => Set<string>;
  /** The exhibit's owner key, if any. */
  ownerOf: (exhibit: string) => string | undefined;
  /** When the person picked the owner in the viewer, if they did. */
  ownerPickedAt?: (exhibit: string) => string | undefined;
  ledger: Record<string, DeliveryRecord>;
  now?: number;
  /** Agent keys running on each exhibit in one of the workbench's shells (D43). */
  inPaneOn?: (exhibit: string) => Set<string>;
  /**
   * The default comment agent's key while comments go to the comment agent (comment-agent.ts).
   * Each comment then goes only to its exhibit's comment agent, run as the agent it names or
   * the exhibit's picked owner, else as this one (commentAgentFor).
   */
  commentAgent?: string;
}

/**
 * Who a person's message is meant for: the agents it @mentions (strict), or those a message
 * sent with it @mentions (the person's messages since the last agent reply count as one),
 * or the thread starter's mentions; else the agent preferred for it (the one that took
 * earlier messages in the thread, unless the person picked an owner since, else the owner).
 */
export function targetOf(t: FeedbackItem, messageId: string, ctx: Pick<RouteContext, 'ownerOf' | 'ownerPickedAt' | 'ledger'>): { mentions: string[]; preferred?: string } {
  const i = t.messages.findIndex((m) => m.id === messageId);
  const m = t.messages[i];
  const mentions = m ? mentionsIn(m.body) : [];
  if (mentions.length) return { mentions };
  // The burst this message belongs to: the person's messages since the last agent message.
  let from = i;
  while (from > 0 && t.messages[from - 1].author.kind === 'person') from--;
  let to = i;
  while (to + 1 < t.messages.length && t.messages[to + 1].author.kind === 'person') to++;
  const burst = [...new Set(t.messages.slice(from, to + 1).flatMap((x) => (x.author.kind === 'person' ? mentionsIn(x.body) : [])))];
  if (burst.length) return { mentions: burst };
  // A reply in a thread follows the mentions of the message that started it.
  const first = t.messages.find((x) => x.author.kind === 'person');
  const firstMentions = first && first.id !== messageId ? mentionsIn(first.body) : [];
  if (firstMentions.length) return { mentions: firstMentions };
  const owner = ctx.ownerOf(t.exhibit.id);
  const pickedAt = ctx.ownerPickedAt?.(t.exhibit.id);
  // The agent that took earlier messages in this thread keeps it, unless the person picked
  // an owner after that.
  for (let j = i - 1; j >= 0; j--) {
    const r = ctx.ledger[t.messages[j].id];
    const k = agentKey(r?.to);
    if (!k) continue;
    if (pickedAt && r?.at && r.at < pickedAt) break;
    return { mentions: [], preferred: k };
  }
  return { mentions: [], preferred: owner };
}

/** Whether `me` may take this person message now. */
export function mayTake(t: FeedbackItem, messageId: string, me: Claimer, ctx: RouteContext): boolean {
  const key = agentKey(me.agent);
  // A comment agent works on its own exhibit only, so contexts never mix.
  if (me.commentFor && me.commentFor !== t.exhibit.id) return false;
  const ca = commentAgentFor(t, messageId, ctx);
  if (ca) return !!me.commentFor && key === ca;
  const { mentions, preferred } = targetOf(t, messageId, ctx);
  const m = t.messages.find((x) => x.id === messageId);
  const inGrace = () => !m || (ctx.now ?? Date.now()) - Date.parse(m.at) < OWNER_GRACE_MS;
  // D43: leaves it to a session of one of these agents in a workbench shell, for a while.
  const yieldToPane = (allowed: (k: string) => boolean) => {
    if (me.inPane || !ctx.inPaneOn) return false;
    const there = [...ctx.inPaneOn(t.exhibit.id)].filter(allowed);
    return there.length > 0 && inGrace();
  };
  if (mentions.length) return !!key && mentions.includes(key) && !yieldToPane((k) => mentions.includes(k));
  if (key && preferred === key) return !yieldToPane((k) => k === key);
  if (preferred && ctx.liveOn(t.exhibit.id).has(preferred)) return !inGrace();
  return !yieldToPane(() => true);
}

/** Agents the comment agent can run as. */
const runnable = (k: string | undefined): k is string => !!k && (COMMENT_AGENTS as readonly string[]).includes(k);

/**
 * Which agent the comment agent runs as for a comment (while ctx.commentAgent is set), or
 * undefined when the comment isn't the comment agent's:
 * - it @mentions one agent the comment agent can be (`@OpenCode`): that agent;
 * - it names none and the person picked the exhibit's owner: the owner, if it can be one;
 * - it names none and nobody picked an owner: the default (ctx.commentAgent).
 * Mentions of several agents, or of one it can't run (Cursor), route as before.
 */
export function commentAgentFor(t: FeedbackItem, messageId: string, ctx: Pick<RouteContext, 'ownerOf' | 'ownerPickedAt' | 'ledger' | 'commentAgent'>): string | undefined {
  if (!ctx.commentAgent) return undefined;
  const { mentions } = targetOf(t, messageId, { ...ctx, ownerOf: () => undefined, ledger: {} });
  if (mentions.length) return mentions.length === 1 && runnable(mentions[0]) ? mentions[0] : undefined;
  if (!ctx.ownerPickedAt?.(t.exhibit.id)) return ctx.commentAgent;
  const owner = agentKey(ctx.ownerOf(t.exhibit.id));
  return runnable(owner) ? owner : undefined;
}

/** Whether a comment goes to the comment agent (see commentAgentFor). */
export function forCommentAgent(t: FeedbackItem, messageId: string, ctx: Pick<RouteContext, 'ownerOf' | 'ownerPickedAt' | 'ledger' | 'commentAgent'>): boolean {
  return !!commentAgentFor(t, messageId, ctx);
}

/** Agent keys live on a set of folders, leaving out stopped sessions. */
export function liveKeys(presence: Presence[], waiters: Waiter[], folders: string[], stopped: StoppedSession[], cfg: Config = readConfig(), only?: (pid: number) => boolean): Set<string> {
  const set = new Set(folders.map(canonical));
  const out = new Set<string>();
  // A session kept from comments for being on the wrong profile doesn't count as there.
  const counts = (x: { pid: number; agent?: string; repo?: string; profile?: string }) => !heldForProfile(agentKey(x.agent), x.profile, x.repo, cfg) && (!only || only(x.pid));
  for (const p of presence) if (p.repo && set.has(canonical(p.repo)) && !isStopped(stopped, p) && agentKey(p.agent) && counts(p)) out.add(agentKey(p.agent)!);
  for (const w of waiters) if (w.repo && set.has(canonical(w.repo)) && !isStopped(stopped, w) && agentKey(w.agent) && counts(w)) out.add(agentKey(w.agent)!);
  return out;
}

/** Live agents per exhibit, from the presence and waiter files. */
export function liveOnFactory(folders: (exhibit: string) => string[], home = homeStorePath(), only?: (pid: number) => boolean): (exhibit: string) => Set<string> {
  const presence = livePresence(home);
  const waiters = liveWaiters(home);
  const stopped = readStopped(home);
  const cfg = readConfig();
  const cache = new Map<string, Set<string>>();
  return (exhibit) => {
    let s = cache.get(exhibit);
    if (!s) cache.set(exhibit, (s = liveKeys(presence, waiters, folders(exhibit), stopped, cfg, only)));
    return s;
  };
}

/** A proper name for a key, for messages. */
export const agentName = (key: string | undefined) => agentDisplayName(key) || 'an agent';
