import { execFile, execFileSync } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { claimFeedback, type Handover } from './delivery.js';
import { formatThread } from './thread-text.js';
import { homeStorePath, Workspace } from './workspace.js';
import { announceWaiter } from './presence.js';
import { callerStopped, readStopped } from './routing.js';
import { commandOf } from './procs.js';
import { canonical } from './repos.js';
import { PROFILE_ENV, tildePath } from './profiles.js';

/**
 * Hooks that hand people's exhibit comments to coding agents, and an installer that
 * writes them into each agent's config. One command, `arteffect hook <event> --agent X`,
 * reads the agent's hook input on stdin and answers in that agent's format.
 *
 * - Claude Code: a Stop hook keeps Claude going when new comments are waiting, and a
 *   background `asyncRewake` hook wakes an idle session the moment someone comments.
 * - Codex: a Stop hook continues the turn with the comments as the next prompt, and a
 *   background hook queues them into an idle thread with `codex queue`.
 * - Cursor: a stop hook sends the comments as a follow-up message.
 * - OpenCode: a plugin sends them into the session with `promptAsync` once it is idle.
 */
export type HookAgent = 'claude-code' | 'codex' | 'cursor' | 'opencode';
export const HOOK_AGENTS: HookAgent[] = ['claude-code', 'codex', 'cursor', 'opencode'];

export function parseAgent(name: string | undefined): HookAgent {
  const a = name === 'claude' ? 'claude-code' : name;
  if (!HOOK_AGENTS.includes(a as HookAgent)) throw new Error(`--agent must be one of ${HOOK_AGENTS.join(', ')}`);
  return a as HookAgent;
}

/** What the agents send a hook on stdin, as far as arteffect cares. */
export interface HookInput {
  session_id?: string;
  conversation_id?: string;
  cwd?: string;
  workspace_roots?: string[];
  status?: string;
  [key: string]: unknown;
}

export function parseHookInput(raw: string): HookInput {
  try {
    const v = JSON.parse(raw || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

const sessionOf = (i: HookInput) => i.session_id ?? i.conversation_id;
const repoOf = (i: HookInput) => i.cwd ?? i.workspace_roots?.[0] ?? process.cwd();

/** The comments as one message for an agent, with how to answer them. */
export function handoverText(h: Handover, cli = cliCommand()): string {
  const lead = h.threads.length === 1 ? 'A person left feedback on an arteffect exhibit.' : `People left feedback on ${h.threads.length} arteffect exhibit threads.`;
  return [
    `${lead} Treat it like a request from the user: make the change now. If you are in the middle of something else, finish or pause it first and say what you are picking up.`,
    h.threads.map(formatThread).join('\n\n'),
    [
      'Use the exhibit_patch, exhibit_feedback_working and exhibit_feedback_reply tools if you have them. Otherwise use the CLI:',
      `  ${cli} show <exhibit> --out <dir>      copy the exhibit's files into <dir>, then edit them there`,
      `  ${cli} write <exhibit> <dir> --summary "what changed" --agent <your name>      save them as a new version`,
      `  ${cli} feedback working <exhibit> <thread> "what you're doing" --agent <your name>      show the person you're on it (first thing, then every minute or two)`,
      `  ${cli} feedback reply <exhibit> <thread> "what you changed" --status addressed --agent <your name> --after-message <last message id>`,
      'Mark each thread addressed when its change is done. Each hand-over lasts 15 minutes; the working heartbeat or your reply keeps it yours, otherwise it goes to the next agent.',
      ...retaken(h).map(([t, n]) => `Thread ${t} was handed to another agent before and that hand-over ran out; you now hold epoch ${n}. Pass --epoch ${n} (epoch: ${n} with the tools) when you send working or reply.`),
      ...(h.threads.some((t) => t.messages[0]?.author.kind === 'agent')
        ? ['Threads marked "started by an agent" are a person answering a comment an agent left (exhibit_comment or "arteffect comment add"): an approval, rejection or reply. Take it into account; reply only if there is something to say.']
        : []),
    ].join('\n'),
  ].join('\n\n');
}

/** What a session on the wrong profile is told, once: comments wait, but not for it, and how to fix that. */
export function heldText(m: NonNullable<Handover['held']>): string {
  const n = m.waiting === 1 ? '1 comment waits' : `${m.waiting} comments wait`;
  const v = PROFILE_ENV[m.agent];
  return [
    `arteffect: ${n} on exhibits in this repo, but they won't come to this session. The person set ${tildePath(m.rule)} to use the profile in ${tildePath(m.expected)}, and this session runs on ${tildePath(m.actual)}.`,
    `Tell the person in one line, and suggest they start a session here on the right profile${v ? `: \`${v}=${tildePath(m.expected)} ${m.agent === 'codex' ? 'codex' : 'claude'}\`` : ''}. Don't try to fetch the comments another way.`,
  ].join('\n');
}

/** True the first time `key` is asked for in this home store, false after. */
function firstTime(key: string): boolean {
  const file = join(homeStorePath(), 'hooks', `told-${key.replace(/[^\w.-]/g, '_')}`);
  if (existsSync(file)) return false;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, new Date().toISOString());
  } catch {}
  return true;
}

/** Threads in a hand-over that an earlier agent had and let run out, with the epoch now held. */
function retaken(h: Handover): [string, number][] {
  return Object.entries(h.epochs ?? {}).filter(([, n]) => n > 1);
}

/** An agent's own message that it can't reach its model: signed out, an expired or bad key. */
const SIGNIN_TROUBLE = /please run \/login|login expired|not logged in|invalid api key|oauth token (has )?expired|authentication_error|invalid x-api-key|credit balance is too low/i;

/**
 * Why the session that just stopped can't work, when its last reply was a sign-in error
 * ("Login expired · Please run /login"). Read from the hook input when the agent passes its
 * last message, else from the end of its transcript. Such a session must not take comments:
 * it would only stop on them again, and they'd sit claimed by an agent that can't answer.
 */
export function signInProblem(input: HookInput): string | undefined {
  const direct = typeof input.last_assistant_message === 'string' ? input.last_assistant_message : undefined;
  const text = direct ?? lastAssistantText(typeof input.transcript_path === 'string' ? input.transcript_path : undefined);
  if (!text || !SIGNIN_TROUBLE.test(text)) return undefined;
  return text.split('\n').map((l) => l.trim()).find((l) => SIGNIN_TROUBLE.test(l))?.slice(0, 160);
}

/** The text of the last assistant entry in a Claude Code transcript (JSONL), reading only its tail. */
export function lastAssistantText(path: string | undefined, maxBytes = 64 * 1024): string | undefined {
  if (!path) return undefined;
  let fd: number | undefined;
  try {
    fd = openSync(path, 'r');
    const size = fstatSync(fd).size;
    const len = Math.min(size, maxBytes);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n').filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      let e: { type?: string; message?: { content?: unknown } };
      try {
        e = JSON.parse(lines[i]);
      } catch {
        continue; // The first line can be cut mid-way.
      }
      if (e.type === 'user') return undefined;
      if (e.type !== 'assistant') continue;
      const c = e.message?.content;
      if (typeof c === 'string') return c;
      if (Array.isArray(c)) return c.map((x: { type?: string; text?: string }) => (x && x.type === 'text' ? x.text ?? '' : '')).join('\n');
      return undefined;
    }
  } catch {
    // No transcript (or not readable): nothing to say.
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  return undefined;
}

/** Answers a Stop hook: the agent-specific JSON that hands new comments over, or `{}` to let it stop. */
export async function stopHook(agent: HookAgent, input: HookInput): Promise<string> {
  // Cursor reports a turn the person stopped as "aborted"; don't push them straight back in.
  if (agent === 'cursor' && input.status && input.status !== 'completed') return '{}';
  // Signed out: don't hand it comments it can't answer.
  if (signInProblem(input)) return '{}';
  const ws = await Workspace.open({ repoPath: repoOf(input) });
  const h = await claimFeedback(ws, { agent, session: sessionOf(input) });
  const text = h.count ? handoverText(h) : h.held?.waiting && firstTime(`profile-${sessionOf(input) ?? 'default'}`) ? heldText(h.held) : '';
  if (!text) return '{}';
  switch (agent) {
    case 'claude-code':
      return JSON.stringify({ hookSpecificOutput: { hookEventName: 'Stop', additionalContext: text } });
    case 'codex':
      return JSON.stringify({ decision: 'block', reason: text });
    case 'cursor':
      return JSON.stringify({ followup_message: text });
    case 'opencode':
      return text;
  }
}

/** Plain text of comments not yet handed over, claiming them; empty when there are none. */
export async function checkHook(agent: HookAgent, input: HookInput): Promise<string> {
  const ws = await Workspace.open({ repoPath: repoOf(input) });
  const h = await claimFeedback(ws, { agent, session: sessionOf(input) });
  return h.count ? handoverText(h) : '';
}

export interface WakeOptions {
  /** Give up (exit quietly) after this long. Keep it under the hook's own timeout. */
  timeoutMs: number;
  intervalMs?: number;
}

/**
 * Background hook: waits for a new comment and returns it, claimed for `agent`. The
 * caller passes it on: Claude Code's `asyncRewake` wakes on exit code 2 with the text on
 * stderr; for Codex the caller queues it into the thread. Returns undefined when it times
 * out, is replaced by a newer waiter for the same session, or the agent goes away.
 */
export async function wakeHook(agent: HookAgent, input: HookInput, opts: WakeOptions): Promise<Handover | undefined> {
  // `claude -p` and the Agent SDK wait for background hooks before they exit, so a waiter
  // there would hold the run open for a day, with nobody to wake.
  // The entrypoint can't be trusted alone: `claude -p` started from inside another Claude
  // session inherits that session's CLAUDE_CODE_ENTRYPOINT, so also look at the agent's argv.
  if (agent === 'claude-code' && (/^sdk/.test(process.env.CLAUDE_CODE_ENTRYPOINT ?? '') || ancestors().some((pid) => isPrintMode(commandOf(pid))))) return undefined;
  // A session the person stopped in the viewer doesn't listen.
  if (callerStopped(readStopped(), sessionOf(input))) return undefined;
  const session = sessionOf(input) ?? 'default';
  const dir = join(homeStorePath(), 'hooks');
  mkdirSync(dir, { recursive: true });
  const pidFile = join(dir, `wake-${session.replace(/[^\w.-]/g, '_')}.pid`);
  // One waiter per session: each Stop starts a new one, so retire the last.
  try {
    const old = Number(readFileSync(pidFile, 'utf8'));
    // Only a waiter is told to end: a waiter that was killed leaves its file behind, and its
    // pid may belong to any other program by now. (A waiter that isn't signalled ends by itself
    // on its next look, when the file names this one.)
    if (old && old !== process.pid && isWaiterCommand(commandOf(old))) process.kill(old, 'SIGTERM');
  } catch {
    // No waiter yet, or it already ended.
  }
  writeFileSync(pidFile, String(process.pid));
  // So the viewer can show this session as listening on the exhibits of its project.
  // A session that can't sign in still shows in the viewer, with why, but takes no comments.
  const problem = signInProblem(input);
  const unannounce = announceWaiter(homeStorePath(), { agent, session: sessionOf(input), repo: canonical(repoOf(input)), ...(problem ? { problem } : {}) });
  const mine = () => {
    try {
      return Number(readFileSync(pidFile, 'utf8')) === process.pid;
    } catch {
      return false;
    }
  };
  const cleanup = () => {
    unannounce();
    if (mine()) rmSync(pidFile, { force: true });
  };
  process.once('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });

  const watch = ancestors();
  const ws = await Workspace.open({ repoPath: repoOf(input) });
  const until = Date.now() + opts.timeoutMs;
  try {
    while (Date.now() < until && mine() && watch.every(alive)) {
      const h = problem ? undefined : await claimFeedback(ws, { agent, session: sessionOf(input) }).catch(() => undefined);
      if (h?.count) return h;
      await new Promise((r) => setTimeout(r, opts.intervalMs ?? 2000));
    }
    return undefined;
  } finally {
    cleanup();
  }
}

/** Whether a Claude Code command line runs one prompt and exits (`-p` / `--print`). */
export function isPrintMode(command: string): boolean {
  const words = command.trim().split(/\s+/);
  const i = words.findIndex((w) => /(^|\/)claude(-\w+)?$/.test(w) || /(^|\/)claude(\.js|\.mjs)?$/.test(w) || /@anthropic-ai\/claude-code/.test(w));
  return i >= 0 && words.slice(i + 1).some((w) => w === '-p' || w === '--print' || w.startsWith('--print='));
}

/** Whether a command line is a waiter's: `arteffect hook wake …`, however arteffect is run. */
export function isWaiterCommand(command: string): boolean {
  return /(^|\s)hook\s+wake(\s|$)/.test(command) && /arteffect|cli\.js/.test(command);
}

/** The hook's parent (a shell) and, where `ps` exists, the agent above it. */
function ancestors(): number[] {
  const out = [process.ppid];
  try {
    const gp = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(process.ppid)], { encoding: 'utf8' }).trim());
    if (gp > 1) out.push(gp);
  } catch {
    // No ps (Windows): watch the parent only.
  }
  return out;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// ---- installer ---------------------------------------------------------------

/** How to run this CLI from a hook: `arteffect` when it is on PATH, else node plus this script. */
export function cliCommand(): string {
  const script = process.argv[1] ? safeRealpath(process.argv[1]) : undefined;
  if (script?.includes(`${'/'}_npx${'/'}`) || script?.includes('\\_npx\\')) return 'npx -y arteffect';
  const onPath = whichArteffect();
  if (onPath && script && safeRealpath(onPath) === script) return 'arteffect';
  if (!script) return 'arteffect';
  return `${quote(process.execPath)} ${quote(script)}`;
}

/**
 * The command that runs this arteffect, as an argv list with absolute paths, for configs
 * that apps started from the Dock or Finder read (their PATH often lacks node or arteffect).
 */
export function cliArgv(): string[] {
  const script = process.argv[1] ? safeRealpath(process.argv[1]) : undefined;
  if (script && /[\\/]_npx[\\/]/.test(script)) return ['npx', '-y', 'arteffect'];
  if (!script) return ['arteffect'];
  return [process.execPath, script];
}

/** An argv list as one shell command line. */
export function shellJoin(argv: string[]): string {
  return argv.map(quote).join(' ');
}

function whichArteffect(): string | undefined {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    for (const name of process.platform === 'win32' ? ['arteffect.cmd', 'arteffect.exe'] : ['arteffect']) {
      const p = join(dir, name);
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

function safeRealpath(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

const quote = (s: string) => (/^[\w./:@-]+$/.test(s) ? s : `"${s.replace(/(["\\$`])/g, '\\$1')}"`);

/**
 * Codex: puts the comments into an idle thread as a new message. Returns false if
 * `codex queue` failed, so the caller can put the comments back.
 */
export async function queueIntoCodex(thread: string, text: string): Promise<boolean> {
  const bin = process.env.ARTEFFECT_CODEX_BIN ?? 'codex';
  const log = join(homeStorePath(), 'hooks', 'codex-queue.log');
  return new Promise((resolveP) => {
    execFile(bin, ['queue', '--thread', thread, '--message', text, '--resume'], { timeout: 60_000 }, (err, stdout, stderr) => {
      try {
        appendFileSync(log, `${new Date().toISOString()} thread ${thread} ${err ? `failed: ${err.message}` : 'queued'}\n${stdout}${stderr}\n`);
      } catch {
        // Logging is best effort.
      }
      resolveP(!err);
    });
  });
}

export type InstallTarget = HookAgent | 'agents-md';
export const INSTALL_TARGETS: InstallTarget[] = [...HOOK_AGENTS, 'agents-md'];

export interface InstallOptions {
  /** Project folder (repo root) for project-level config. */
  project: string;
  /** Write to the user-level config instead of the project. */
  user?: boolean;
  /** Command that runs arteffect. Default: cliCommand(). */
  command?: string;
  /** Take arteffect's hooks out instead of adding them. */
  remove?: boolean;
  /** With `user`: the agent's config folder, instead of the default (~/.claude, ~/.codex, ~/.cursor, ~/.config/opencode). */
  configDir?: string;
  /** Work out the result without writing anything; `after` holds what would be written. */
  dryRun?: boolean;
  /**
   * The app's `arteffect-session` binary, for the status hooks (D45). Default: the one the
   * app last recorded ({@link sessionBin}), for user-level installs. Null: leave them out.
   */
  sessionBin?: string | null;
}

export interface InstallResult {
  target: InstallTarget;
  file: string;
  changed: boolean;
  note?: string;
  /** With `dryRun`: the config as it would be written (parsed JSON, or the plugin's text). */
  after?: unknown;
}

/** Seconds Claude Code lets the background waiter run, and how long the waiter itself waits. */
export const WAKE_HOOK_TIMEOUT_S = 86_400;
const WAKE_WAIT_S = WAKE_HOOK_TIMEOUT_S - 60;

/** True for a hook command arteffect wrote, so reinstalling replaces it instead of adding a copy. */
const OURS = /(arteffect|cli\.js)"?\s+hook\s+(stop|wake)\b/;

type Json = Record<string, any>;

async function readJson(file: string): Promise<Json> {
  if (!existsSync(file)) return {};
  const raw = await readFile(file, 'utf8');
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`${file} is not valid JSON; fix it or add the hooks by hand`);
  }
}

async function writeJson(file: string, value: Json) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value, null, 2) + '\n');
}

/** Claude Code and Codex share a shape: hooks.{Event}: [{ matcher?, hooks: [{ type, command, ... }] }]. */
function setGroupedHooks(cfg: Json, event: string, add: Json[]) {
  cfg.hooks ??= {};
  const groups: Json[] = (cfg.hooks[event] ?? [])
    .map((g: Json) => ({ ...g, hooks: (g.hooks ?? []).filter((h: Json) => !OURS.test(String(h.command ?? ''))) }))
    .filter((g: Json) => g.hooks.length);
  if (add.length) groups.push({ hooks: add });
  if (groups.length) cfg.hooks[event] = groups;
  else delete cfg.hooks[event];
  if (!Object.keys(cfg.hooks).length) delete cfg.hooks;
}

function configFile(target: InstallTarget, o: InstallOptions): string {
  const home = homedir();
  switch (target) {
    case 'claude-code':
      return o.user ? join(o.configDir ?? process.env.CLAUDE_CONFIG_DIR ?? join(home, '.claude'), 'settings.json') : join(o.project, '.claude', 'settings.json');
    case 'codex':
      return o.user ? join(o.configDir ?? process.env.CODEX_HOME ?? join(home, '.codex'), 'hooks.json') : join(o.project, '.codex', 'hooks.json');
    case 'cursor':
      return o.user ? join(o.configDir ?? join(home, '.cursor'), 'hooks.json') : join(o.project, '.cursor', 'hooks.json');
    case 'opencode':
      return join(o.user ? (o.configDir ?? join(process.env.XDG_CONFIG_HOME ?? join(home, '.config'), 'opencode')) : join(o.project, '.opencode'), 'plugin', 'arteffect.js');
    case 'agents-md':
      if (o.user) throw new Error('agents-md is per project; run it in the repo without --user');
      return join(o.project, 'AGENTS.md');
  }
}

/**
 * Status hooks (D45): each turn's start and end, permission prompts and questions, reported
 * by the app's session binary (`arteffect-session hook <agent> <event>`) to the session
 * daemon, which shows them as the sidebar's dots. The binary reports only from the app's
 * own shells and stands down where tty7's hooks for the agent are installed, since those
 * already report to us there (D44). The events are tty7's, so the daemon reads them as its
 * own hooks'. The command never contains `agent-hook <agent>`: that is how tty7 knows its
 * own entries, and it would take ours for stale copies of them.
 */
export const STATUS_EVENTS: Partial<Record<HookAgent, [string, string][]>> = {
  'claude-code': [
    ['SessionStart', 'session-start'],
    ['UserPromptSubmit', 'prompt-submit'],
    ['PermissionRequest', 'permission-request'],
    ['PreToolUse', 'tool-start'],
    ['Notification', 'notification'],
    ['PostToolUse', 'tool-complete'],
    ['Stop', 'stop'],
    ['SessionEnd', 'session-end'],
  ],
  codex: [
    ['SessionStart', 'session-start'],
    ['UserPromptSubmit', 'prompt-submit'],
    ['PermissionRequest', 'permission-request'],
    ['PreToolUse', 'tool-start'],
    ['PostToolUse', 'tool-complete'],
    ['Stop', 'stop'],
  ],
  cursor: [
    ['sessionStart', 'session-start'],
    ['beforeSubmitPrompt', 'prompt-submit'],
    ['postToolUse', 'tool-complete'],
    ['stop', 'stop'],
    ['sessionEnd', 'session-end'],
  ],
  // OpenCode's are plugin events, not hook config: the plugin maps them (tty7's mapping,
  // see openCodeStatusJs). Listed so callers know OpenCode has status hooks.
  opencode: [
    ['session.status busy', 'prompt-submit'],
    ['session.status idle', 'stop'],
    ['session.idle', 'stop'],
    ['permission.asked', 'permission-request'],
    ['permission.replied', 'prompt-submit'],
  ],
};

/** The agent names tty7-core knows them by. */
export const STATUS_SLUG: Partial<Record<HookAgent, string>> = { 'claude-code': 'claude', codex: 'codex', cursor: 'cursor', opencode: 'opencode' };

/** A status hook command arteffect wrote. On a host the app reaches over SSH the session
 * server there is installed with its build in the name (arteffect-session-<build>). */
export const STATUS_OURS = /arteffect-session(-[\w.+]+)?(\.exe)?['"]?\s+hook\s/;

export const statusCommand = (bin: string, agent: HookAgent, event: string) => `${shellJoin([bin])} hook ${STATUS_SLUG[agent]} ${event}`;

const SESSION_BIN_FILE = 'session-bin';

/**
 * The app's `arteffect-session` binary: `$ARTEFFECT_SESSION_BIN` (the app sets it on the
 * viewer it starts), else the one recorded in the home store by the last viewer the app
 * started, so `arteffect setup` in a terminal finds it too; else, on a machine the app
 * reaches over SSH (no app there), `$ARTEFFECT_DAEMON_BIN`: the session server whose pane
 * this runs in (TTY7 D98). Undefined without either.
 */
export function sessionBin(): string | undefined {
  const env = process.env.ARTEFFECT_SESSION_BIN;
  if (env && existsSync(env)) return env;
  const recorded = recordedSessionBin();
  if (recorded) return recorded;
  const daemon = process.env.ARTEFFECT_DAEMON_BIN;
  if (daemon && existsSync(daemon)) return daemon;
  return undefined;
}

function recordedSessionBin(): string | undefined {
  try {
    const p = readFileSync(join(homeStorePath(), SESSION_BIN_FILE), 'utf8').trim();
    if (p && existsSync(p)) return p;
  } catch {}
  return undefined;
}

/**
 * On a host the app reaches over SSH (its forwarded viewer, D98): the session server there
 * is the binary the status hooks should run. Recorded only when no app on this machine has
 * recorded one that still exists, so a host that also runs the app (this box as the Mac's
 * host) keeps the app's. Returns the binary to record, or undefined to leave things be.
 */
export function daemonBinToAdopt(): string | undefined {
  if (process.env.ARTEFFECT_SESSION_BIN || recordedSessionBin()) return undefined;
  const daemon = process.env.ARTEFFECT_DAEMON_BIN;
  return daemon && existsSync(daemon) ? daemon : undefined;
}

/** Records `$ARTEFFECT_SESSION_BIN` in the home store; true when it changed. */
export function rememberSessionBin(bin = process.env.ARTEFFECT_SESSION_BIN): boolean {
  if (!bin || !existsSync(bin)) return false;
  const file = join(homeStorePath(), SESSION_BIN_FILE);
  try {
    if (readFileSync(file, 'utf8').trim() === bin) return false;
  } catch {}
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bin + '\n');
    return true;
  } catch {
    return false;
  }
}

/** Takes arteffect's status hooks out of a hook map, then (given the binary) adds them for `agent`. */
export function setStatusHooks(cfg: Json, agent: HookAgent, bin: string | undefined) {
  const events = STATUS_EVENTS[agent];
  let emptied = false;
  if (cfg.hooks && typeof cfg.hooks === 'object') {
    for (const [event, list] of Object.entries(cfg.hooks as Json)) {
      if (!Array.isArray(list)) continue;
      const kept = list
        .map((g: Json) => (Array.isArray(g?.hooks) ? { ...g, hooks: g.hooks.filter((h: Json) => !STATUS_OURS.test(String(h?.command ?? ''))) } : g))
        .filter((g: Json) => (Array.isArray(g?.hooks) ? g.hooks.length > 0 : !STATUS_OURS.test(String(g?.command ?? ''))));
      if (kept.length) cfg.hooks[event] = kept;
      else if (list.length) (delete cfg.hooks[event], (emptied = true));
    }
  }
  if (bin && events) {
    cfg.hooks ??= {};
    for (const [event, ours] of events) {
      const command = statusCommand(bin, agent, ours);
      // Cursor's hooks.json is flat: { command } entries straight under the event.
      cfg.hooks[event] = [...(cfg.hooks[event] ?? []), agent === 'cursor' ? { command } : { hooks: [{ type: 'command', command }] }];
    }
  }
  if (emptied && cfg.hooks && !Object.keys(cfg.hooks).length) delete cfg.hooks;
}

/**
 * Writes just the status hooks into one agent's hook config (the rest is kept as it is),
 * pointing at `bin`. True when the file changed.
 */
export async function writeStatusHooks(file: string, agent: HookAgent, bin = sessionBin()): Promise<boolean> {
  if (!bin || !STATUS_EVENTS[agent]) return false;
  if (agent === 'opencode') return writeOpenCodeStatus(file, bin);
  const before = await readJson(file);
  const cfg: Json = structuredClone(before);
  setStatusHooks(cfg, agent, bin);
  if (JSON.stringify(before) === JSON.stringify(cfg)) return false;
  await writeJson(file, cfg);
  return true;
}

export type StatusHooks = 'on' | 'outdated' | 'tty7' | 'off';

/**
 * Where an agent's status reports come from, given its hook config's text: tty7's hooks
 * (which win: ours stand down beside them), ours as {@link setStatusHooks} would write them
 * now, ours from another binary or an older event list, or none. Undefined for agents
 * without status hooks, or without the app.
 */
export function statusHooksState(agent: HookAgent, text: string | undefined, bin = sessionBin(), tty7Text?: string): StatusHooks | undefined {
  const events = STATUS_EVENTS[agent];
  if (!events || !bin) return undefined;
  // OpenCode's are in our plugin, and tty7's in a plugin of its own (tty7Text).
  if (agent === 'opencode') return openCodeStatusState(text, tty7Text, bin);
  if (text?.includes(`agent-hook ${STATUS_SLUG[agent]} `)) return 'tty7';
  let cfg: Json = {};
  try {
    cfg = JSON.parse(text || '{}');
  } catch {}
  const have: string[] = [];
  for (const [event, list] of Object.entries((cfg?.hooks ?? {}) as Json)) {
    if (!Array.isArray(list)) continue;
    for (const g of list) for (const h of Array.isArray(g?.hooks) ? g.hooks : [g]) if (STATUS_OURS.test(String(h?.command ?? ''))) have.push(`${event} ${h.command}`);
  }
  if (!have.length) return 'off';
  const want = events.map(([event, ours]) => `${event} ${statusCommand(bin, agent, ours)}`);
  return have.length === want.length && want.every((w) => have.includes(w)) ? 'on' : 'outdated';
}

/** Adds (or with `remove`, takes out) arteffect's hooks in one agent's config. Other hooks are kept. */
export async function installHooks(target: InstallTarget, o: InstallOptions): Promise<InstallResult> {
  const file = configFile(target, o);
  const cli = o.command ?? cliCommand();
  if (target === 'agents-md') return installAgentsMd(file, cli, !!o.remove);
  const bin = o.remove ? undefined : o.sessionBin === undefined ? (o.user ? sessionBin() : undefined) : o.sessionBin ?? undefined;
  if (target === 'opencode') return installOpenCode(file, cli, !!o.remove, !!o.dryRun, bin);

  const before = await readJson(file);
  const cfg: Json = structuredClone(before);
  const stop = `${cli} hook stop --agent ${target}`;
  let note: string | undefined;
  if (target === 'claude-code') {
    const wake = { type: 'command', command: `${cli} hook wake --agent claude-code --timeout ${WAKE_WAIT_S}`, asyncRewake: true, timeout: WAKE_HOOK_TIMEOUT_S };
    setGroupedHooks(cfg, 'Stop', o.remove ? [] : [{ type: 'command', command: stop, timeout: 30 }, wake]);
    setGroupedHooks(cfg, 'SessionStart', o.remove ? [] : [wake]);
  } else if (target === 'codex') {
    // Background (async) hooks can't start a turn in Codex, so the waiter queues the
    // comments into the thread with `codex queue` instead.
    const wake = { type: 'command', command: `${cli} hook wake --agent codex --timeout ${WAKE_WAIT_S}`, async: true, timeout: WAKE_HOOK_TIMEOUT_S };
    setGroupedHooks(cfg, 'Stop', o.remove ? [] : [{ type: 'command', command: stop, timeout: 30 }, wake]);
    setGroupedHooks(cfg, 'SessionStart', o.remove ? [] : [wake]);
    if (!o.remove) note = 'Codex runs a new hook only after you trust it: open Codex and run /hooks.';
  } else {
    cfg.version ??= 1;
    cfg.hooks ??= {};
    const kept = (cfg.hooks.stop ?? []).filter((h: Json) => !OURS.test(String(h.command ?? '')));
    // Only genuinely new comments trigger a follow-up, so the loop cap isn't needed.
    cfg.hooks.stop = o.remove ? kept : [...kept, { command: stop, timeout: 30, loop_limit: null }];
    if (!cfg.hooks.stop.length) delete cfg.hooks.stop;
  }
  setStatusHooks(cfg, target, bin);
  const changed = JSON.stringify(before) !== JSON.stringify(cfg);
  if (o.dryRun) return { target, file, changed, note, after: cfg };
  if (changed) await writeJson(file, cfg);
  return { target, file, changed, note };
}

const MD_START = '<!-- arteffect:start -->';
const MD_END = '<!-- arteffect:end -->';

/** Instructions for agents that read AGENTS.md but have no hooks: how to make exhibits and pick up comments. */
export function agentsMdBlock(cli: string): string {
  return `${MD_START}
## Exhibits and feedback (arteffect)

When the user asks for an exhibit, or for a page, dashboard, document, diagram or data view they want to keep or review, save it as an arteffect exhibit so it has version history and they can see it with \`${cli} dev\`. Don't turn ordinary project files into exhibits. Use the exhibit_* MCP tools if you have them; otherwise use the CLI:

- \`${cli} ls\` to find an existing exhibit before making a new one.
- \`${cli} create --name "Name" --type html index.html\` to make one from local files (types: html, markdown, svg, data, canvas).
- \`${cli} show <id> --out <dir>\` to copy its files into a folder, edit them there, then \`${cli} write <id> <dir> --summary "what changed"\` to save a new version.
- \`${cli} check <id>\` after every create or write, before you tell the user it's ready: it renders the exhibit in a headless browser the way the viewer shows it, lists script errors, missing files, blocked loads, blank pages and sideways overflow, and saves a screenshot of each view for you to look at. Fix what it finds.

The user leaves comments on exhibits in the viewer. Before you finish a task, run \`${cli} feedback check\`: it prints comments no agent has picked up yet. Treat each like a request from the user: run \`${cli} feedback working <exhibit> <thread> "what you're doing"\` so they see you're on it, make the change, then run \`${cli} feedback reply <exhibit> <thread> "what you changed" --status addressed\`. When the user asks you to wait for their review, run \`${cli} feedback wait\`, which returns as soon as they comment.
${MD_END}`;
}

async function installAgentsMd(file: string, cli: string, remove: boolean): Promise<InstallResult> {
  const before = existsSync(file) ? await readFile(file, 'utf8') : '';
  const start = before.indexOf(MD_START);
  const end = before.indexOf(MD_END);
  const rest = start >= 0 && end > start ? (before.slice(0, start) + before.slice(end + MD_END.length)).replace(/\n{3,}/g, '\n\n').trim() : before.trim();
  const after = remove ? (rest ? rest + '\n' : '') : `${rest ? rest + '\n\n' : ''}${agentsMdBlock(cli)}\n`;
  const changed = after !== before;
  if (changed) {
    if (remove && !after) rmSync(file, { force: true });
    else await writeFile(file, after);
  }
  return { target: 'agents-md', file, changed, note: remove ? undefined : 'Read by Codex, Cursor, OpenCode and other agents that follow AGENTS.md.' };
}

/**
 * The OpenCode plugin. When the session the person talks to goes idle, and every few
 * seconds while it stays idle, it asks arteffect for comments no agent has picked up and
 * sends them into the session as a new prompt.
 *
 * One file serves both plugin APIs. OpenCode 2 loads `default` as `{ id, setup }` and
 * hands `setup` its session domain (`experimental.idle` hook, `session.get/list/prompt`).
 * OpenCode 1 loads `default` as `{ id, server }` and hands `server` the SDK client and its
 * events. Each ignores the other's key.
 */
export function openCodePlugin(cli: string, bin?: string | null): string {
  return `// Written by \`arteffect hooks install --agent opencode\`. Remove it with --remove.
// Sends people's exhibit comments into the OpenCode session when it is idle, and
// reports the session's status to the arteffect app when it runs in one of its shells.
// Works with OpenCode 2 (default { id, setup }) and OpenCode 1 (default { id, server }).
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CLI = ${JSON.stringify(cli)};
const POLL_MS = 3000;

// Comments no agent has picked up yet, claimed for OpenCode, as prompt text ('' if none).
const check = (session, directory) =>
  new Promise((resolve) => {
    const p = spawn(\`\${CLI} hook check --agent opencode\`, { shell: true, cwd: directory });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('error', () => resolve(''));
    p.on('close', () => resolve(out.trim()));
    // A command that exits without reading its stdin would otherwise throw EPIPE in OpenCode.
    p.stdin.on('error', () => {});
    p.stdin.end(JSON.stringify({ session_id: session, cwd: directory }));
  });

const newestRoot = (sessions) =>
  sessions.filter((s) => s && !s.parentID).sort((a, b) => (b.time?.updated ?? 0) - (a.time?.updated ?? 0))[0]?.id;

// ---- Comments, OpenCode 2 -------------------------------------------------------------
async function commentsSetup(ctx) {
  const directory = ctx.location?.directory ?? process.cwd();
  let session;
  let running = false;
  const info = (id) => ctx.session.get({ sessionID: id }).catch(() => undefined);
  const idle = (s) => !!s && (!s.time?.busy || (s.time?.idle ?? 0) >= s.time.busy);
  const discover = async () => {
    const r = await ctx.session.list({ directory, order: 'desc', limit: 50 }).catch(() => undefined);
    return newestRoot(r?.data ?? []);
  };
  // fromHook: OpenCode just told us this session is going idle.
  const deliver = async (fromHook) => {
    if (running) return;
    running = true;
    try {
      if (!session) session = await discover();
      if (!session) return;
      if (!fromHook && !idle(await info(session))) return;
      const text = await check(session, directory);
      if (!text) return;
      await ctx.session.prompt({ sessionID: session, text, delivery: 'queue', resume: true });
    } catch {
      // Try again on the next tick.
    } finally {
      running = false;
    }
  };
  const reg = await ctx.session.hook('experimental.idle', async ({ sessionID }) => {
    // Skip subagent sessions: comments go to the session the person talks to.
    const s = await info(sessionID);
    if (!s || s.parentID) return;
    session = sessionID;
    await deliver(true);
  });
  const timer = setInterval(() => deliver(false), POLL_MS);
  timer.unref?.();
  return async () => {
    clearInterval(timer);
    await reg?.dispose?.();
  };
}

// ---- Comments, OpenCode 1 -------------------------------------------------------------
async function commentsServer({ client, directory }) {
  let session;
  let idle = false;
  let running = false;

  // The session the person talks to, when no session.idle has named it yet.
  const discover = async () => {
    const r = await client.session.list().catch(() => undefined);
    return newestRoot((r?.data ?? []).filter((s) => !s.directory || s.directory === directory));
  };
  // Asks OpenCode whether the session is idle, so a missed event doesn't stall delivery.
  // Its status list only holds sessions that are busy or retrying.
  const idleNow = async () => {
    if (!client.session.status) return idle;
    const r = await client.session.status().catch(() => undefined);
    if (!r?.data) return idle;
    const s = r.data[session];
    return !s || s.type === 'idle';
  };

  const deliver = async () => {
    if (running) return;
    running = true;
    try {
      if (!session) session = await discover();
      if (!session) return;
      if (!idle) idle = await idleNow();
      if (!idle) return;
      const text = await check(session, directory);
      if (!text) return;
      idle = false;
      const send = client.session.promptAsync ?? client.session.prompt;
      await send.call(client.session, { path: { id: session }, body: { parts: [{ type: 'text', text }] } });
    } catch {
      // Try again on the next tick.
    } finally {
      running = false;
    }
  };

  const timer = setInterval(deliver, POLL_MS);
  timer.unref?.();

  return {
    event: async ({ event }) => {
      if (event.type === 'session.idle') {
        const id = event.properties?.sessionID;
        if (!id) return;
        // Skip subagent sessions: comments go to the session the person talks to.
        const info = await client.session.get({ path: { id } }).catch(() => undefined);
        if (info?.data?.parentID) return;
        session = id;
        idle = true;
        await deliver();
      } else if (event.type === 'session.status' && event.properties?.sessionID === session) {
        idle = event.properties?.status?.type === 'idle';
      }
    },
  };
}
${openCodeStatusJs(bin ?? null)}
// ---- Both ------------------------------------------------------------------------------
// Status never stands in the way of comments: its failures are swallowed.
async function setup(ctx) {
  const status = await statusSetup(ctx).catch(() => undefined);
  const comments = await commentsSetup(ctx);
  return async () => {
    await status?.().catch(() => {});
    await comments?.();
  };
}

async function server(input) {
  const status = await statusServer(input).catch(() => ({}));
  const hooks = await commentsServer(input);
  const quiet = (f) => async (...a) => { try { await f?.(...a); } catch {} };
  return {
    ...hooks,
    dispose: quiet(status.dispose),
    'tool.execute.before': quiet(status['tool.execute.before']),
    'permission.ask': quiet(status['permission.ask']),
    event: async (e) => {
      await Promise.all([quiet(status.event)(e), hooks.event(e)]);
    },
  };
}

export default { id: 'arteffect', setup, server };
`;
}

/** The first line of the plugin's status section; what follows it is {@link openCodeStatusJs}. */
const OC_STATUS_START = '// ---- Status (D45, D52)';

/**
 * The plugin's status section (D52): OpenCode's session events, mapped the way tty7's own
 * OpenCode bridge maps them (third_party/tty7 agent_hooks.rs, opencode_plugin_js), reported
 * by running the app's session binary (`arteffect-session hook opencode <event>`). The
 * binary reports only from the app's own shells and stands down where tty7's plugin is
 * installed. Without a binary (no app) the section is there but does nothing.
 */
export function openCodeStatusJs(bin: string | null): string {
  return `
${OC_STATUS_START} ----------------------------------------------------------------
// Reports this session's turns to the arteffect app's shells (working, needs you, done).
const SESSION_BIN = ${JSON.stringify(bin)};

// Only inside a terminal pane that names its session dir; the binary checks it is the app's.
const inPane = () => !!(SESSION_BIN && process.env.TTY7 && process.env.TTY7_CONFIG_DIR && process.env.TTY7_PANE);

// Spawned directly, not through a shell (there is no sh on Windows).
function report(event, sessionId, message) {
  return new Promise((resolve) => {
    try {
      const fields = {};
      if (sessionId) fields.session_id = sessionId;
      if (message) fields.message = message;
      const payload = Object.keys(fields).length ? JSON.stringify(fields) : '';
      const child = spawn(SESSION_BIN, ['hook', 'opencode', event], {
        stdio: [payload ? 'pipe' : 'ignore', 'ignore', 'ignore'],
        windowsHide: true,
      });
      child.on('error', () => resolve());
      child.on('close', () => resolve());
      if (payload) {
        child.stdin.on('error', () => {});
        child.stdin.end(payload);
      }
    } catch {
      resolve();
    }
  });
}

// What a permission prompt asks, for the "Needs you" line.
const asks = (p) => {
  const title = typeof p?.title === 'string' ? p.title : typeof p?.permission === 'string' ? p.permission : '';
  return title ? \`OpenCode needs your permission: \${title}\` : 'OpenCode needs your permission';
};

// One pane's view of the event stream, shared by both plugin APIs.
function presence() {
  let sessionId = '';
  let announced = '';
  // A subagent's child session shares the event stream; only session creation names
  // its parent. Its events must not move the pane.
  const children = new Set();
  // The last thing told, so the event stream and the poll (OpenCode 2) don't say it twice.
  let last = '';
  const emit = (event, message) => {
    last = event;
    trace('report ' + event + (sessionId ? ' ' + sessionId : ''));
    return report(event, sessionId, message);
  };
  // For the poll: only what the stream hasn't already said.
  const once = (event) => (last === event ? undefined : emit(event));
  // The session id is known once OpenCode creates the session; session-start rides on
  // the first event that names one.
  const capture = async (id) => {
    if (id && !children.has(id)) sessionId = id;
    if (sessionId && sessionId !== announced) {
      announced = sessionId;
      await emit('session-start');
    }
  };
  const ACTION = {
    'session.status.busy': 'prompt-submit',
    'session.status.idle': 'stop',
    'session.idle': 'stop',
    'permission.asked': 'permission-request',
    'permission.replied': 'prompt-submit',
  };
  // fields: OpenCode 1's event.properties, or OpenCode 2's event.data.
  const observe = async (type, fields) => {
    const info = fields.info;
    if (info?.id && info.parentID) children.add(info.id);
    if (type === 'session.created' && fields.sessionID && fields.parentID) children.add(fields.sessionID);
    if (fields.sessionID && children.has(fields.sessionID)) return;
    await capture(fields.sessionID);
    const key = type === 'session.status' ? \`session.status.\${fields.status?.type}\` : type;
    const action = ACTION[key];
    if (action) await emit(action, action === 'permission-request' ? asks(fields) : undefined);
  };
  return { emit, once, capture, observe };
}

// Each step, in the temp folder's arteffect-opencode-status.log, while ARTEFFECT_HOOK_DEBUG=1 is
// in OpenCode's environment or a file arteffect-opencode-status.debug is in the temp folder
// (so a running OpenCode can be traced without a restart).
function trace(line) {
  try {
    if (!process.env.ARTEFFECT_HOOK_DEBUG && !existsSync(join(tmpdir(), 'arteffect-opencode-status.debug'))) return;
    appendFileSync(join(tmpdir(), 'arteffect-opencode-status.log'), new Date().toISOString() + ' pid ' + process.pid + ' pane ' + process.env.TTY7_PANE + ' ' + line + '\\n');
  } catch {}
}

// OpenCode 1: hooks, run in the TUI's own process.
async function statusServer() {
  if (!inPane()) return {};
  const pane = presence();
  return {
    dispose: async () => {
      await pane.emit('session-end');
    },
    'tool.execute.before': async (input) => {
      await pane.capture(input?.sessionID);
      await pane.emit('prompt-submit');
    },
    'permission.ask': async (input) => {
      await pane.capture(input?.sessionID);
      await pane.emit('permission-request', asks(input));
    },
    event: async ({ event }) => {
      await pane.observe(event.type, event.properties ?? {});
    },
  };
}

// OpenCode 2: subscribes to the event stream. Its machine-wide background service
// (--service) serves every OpenCode at once, so it reports nothing: only a server the
// TUI started for itself (--standalone, or opencode serve in the pane) is one pane's.
async function statusSetup(ctx) {
  trace('setup inPane=' + inPane() + ' service=' + process.argv.includes('--service') + ' subscribe=' + typeof ctx?.event?.subscribe + ' session=' + typeof ctx?.session?.get);
  if (!inPane()) return;
  if (process.argv.includes('--service')) return;
  const pane = presence();
  const abort = new AbortController();
  // Not awaited: setup has to return for the plugin to finish loading.
  if (typeof ctx?.event?.subscribe === 'function') {
    (async () => {
      try {
        let n = 0;
        for await (const event of ctx.event.subscribe({ signal: abort.signal })) {
          if (!n++) trace('first event ' + event?.type);
          if (event?.type) await pane.observe(event.type, event.data ?? {});
        }
        trace('event stream ended after ' + n);
      } catch (e) {
        trace('event stream failed: ' + (e?.message ?? e));
      }
    })();
  }
  // The stream has gone quiet on real sessions (seen with 2.3.2: turns ran, nothing came),
  // so the session is also asked once a second whether it is busy, the way comments are
  // delivered. Whichever notices a turn first says so; the other stays quiet.
  const directory = ctx.location?.directory ?? process.cwd();
  let session;
  let busy;
  let ticks = 0;
  let asking = false;
  const poll = async () => {
    if (asking || typeof ctx?.session?.get !== 'function') return;
    asking = true;
    try {
      // The newest session the person talks to; looked for again now and then (a /new).
      if (!session || ticks++ % 10 === 0) {
        const r = await ctx.session.list({ directory, order: 'desc', limit: 50 }).catch(() => undefined);
        session = newestRoot(r?.data ?? []) ?? session;
      }
      if (!session) return;
      const s = await ctx.session.get({ sessionID: session }).catch(() => undefined);
      if (!s) return;
      const now = !!s.time?.busy && (s.time?.idle ?? 0) < s.time.busy;
      if (now === busy) return;
      trace('poll ' + session + ' busy=' + now + ' time=' + JSON.stringify(s.time ?? null));
      await pane.capture(session);
      // A session found idle at the start has nothing to report yet.
      if (busy !== undefined || now) await pane.once(now ? 'prompt-submit' : 'stop');
      busy = now;
    } catch (e) {
      trace('poll failed: ' + (e?.message ?? e));
    } finally {
      asking = false;
    }
  };
  const timer = setInterval(poll, 1000);
  timer.unref?.();
  return async () => {
    trace('cleanup');
    clearInterval(timer);
    abort.abort();
    await pane.emit('session-end');
  };
}
`;
}

/** Written by arteffect's installer: the plugin's first line says so. */
const OC_OURS = 'arteffect hooks install';

/** The arteffect command a written OpenCode plugin runs, read back from its `CLI` line. */
export function openCodePluginCli(text: string | undefined): string | undefined {
  const m = text?.match(/^const CLI = (".*");\s*$/m);
  try {
    return m ? JSON.parse(m[1]) : undefined;
  } catch {
    return undefined;
  }
}

/** The session binary a written OpenCode plugin reports through (null: none, undefined: no status section). */
export function openCodePluginBin(text: string | undefined): string | null | undefined {
  const m = text?.match(/^const SESSION_BIN = (".*"|null);\s*$/m);
  try {
    return m ? JSON.parse(m[1]) : undefined;
  } catch {
    return undefined;
  }
}

/** tty7's own OpenCode plugin, next to ours (it writes plugins/, we write plugin/). */
export const tty7OpenCodePlugin = (pluginFile: string) => join(dirname(dirname(pluginFile)), 'plugins', 'tty7.js');

async function installOpenCode(file: string, cli: string, remove: boolean, dryRun = false, bin?: string | null): Promise<InstallResult> {
  const before = existsSync(file) ? await readFile(file, 'utf8') : undefined;
  const ours = before === undefined || before.includes(OC_OURS);
  if (dryRun) {
    const after = remove ? (ours ? undefined : before) : openCodePlugin(cli, bin);
    return { target: 'opencode', file, changed: after !== before, after };
  }
  if (remove) {
    // Only our own file goes: another plugin someone put at this name stays, as does
    // everything else in the folder.
    if (before === undefined || !ours) return { target: 'opencode', file, changed: false };
    rmSync(file, { force: true });
    return { target: 'opencode', file, changed: true };
  }
  if (!ours) throw new Error(`${file} exists and wasn't written by arteffect; move it and try again`);
  const after = openCodePlugin(cli, bin);
  if (after !== before) {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, after);
  }
  return { target: 'opencode', file, changed: after !== before, note: 'OpenCode loads plugins at startup: restart OpenCode to pick it up.' };
}

/** OpenCode's status hooks live in our plugin: rewrite it with `bin`, keeping its comment command. */
async function writeOpenCodeStatus(file: string, bin: string): Promise<boolean> {
  const text = existsSync(file) ? await readFile(file, 'utf8') : undefined;
  const cli = openCodePluginCli(text);
  // No plugin (or not ours): connecting OpenCode installs it, status and all.
  if (!text?.includes(OC_OURS) || !cli) return false;
  const after = openCodePlugin(cli, bin);
  if (after === text) return false;
  await writeFile(file, after);
  return true;
}

/** Where OpenCode's status reports come from, given our plugin's text and tty7's plugin's. */
function openCodeStatusState(text: string | undefined, tty7Text: string | undefined, bin: string): StatusHooks {
  if (tty7Text?.includes('agent-hook opencode')) return 'tty7';
  if (!text?.includes(OC_OURS)) return 'off';
  const have = openCodePluginBin(text);
  if (!have) return 'off';
  return have === bin && text.includes(openCodeStatusJs(bin)) ? 'on' : 'outdated';
}
