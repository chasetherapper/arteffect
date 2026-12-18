import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { recordAlive } from './procs.js';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { agentKey } from './agent-names.js';
import { readConfig, updateConfig } from './config.js';

/**
 * The comment agent: comments are worked on by an agent of their own, never by a session that
 * is busy with something else (the plan: exhibit comment-agent).
 *
 * - One comment shell per project folder (plus one for Loose), in the desktop app's workbench.
 *   It runs `arteffect comment-agent`, which starts the agent for one exhibit at a time.
 * - One agent session per exhibit, so contexts don't mix: a later comment on the same exhibit
 *   within a day resumes that exhibit's session; after that it starts fresh.
 * - Routing (routing.ts, commentAgentFor) hands a comment only to the comment agent for its
 *   exhibit, run as the agent the comment @mentions or the exhibit's picked owner, else as the
 *   default agent (the setting). So one exhibit can be OpenCode's while the rest are Claude Code's. A session knows it is one from
 *   ARTEFFECT_COMMENT_EXHIBIT, which the runner sets for the agent it starts (its hooks, MCP
 *   server and CLI calls inherit it).
 * - It's on while the desktop app's workbench is open (the viewer server keeps a marker file
 *   naming itself), and the setting "Who takes comments" is "The comment agent" (the default).
 *   Otherwise comments go to any running agent, as before.
 */

export const COMMENT_ENV = 'ARTEFFECT_COMMENT_EXHIBIT';
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;

/** The exhibit this process is the comment agent for, from its environment. */
export function commentExhibit(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const v = env[COMMENT_ENV];
  return v && SAFE_ID.test(v) ? v : undefined;
}

// ---- settings ------------------------------------------------------------------

export type CommentTaker = 'comment-agent' | 'any';
export interface CommentSettings {
  /** Who takes comments that name no agent: the comment agent (default), or any running agent. */
  taker: CommentTaker;
  /** The agent the comment agent runs unless a comment names one or the exhibit has a picked owner. Default Claude Code. */
  agent: string;
}

/** Agents the comment agent can be: those with a fresh and a resume command. */
export const COMMENT_AGENTS = ['claude-code', 'codex', 'opencode'] as const;

export function commentSettings(cfg = readConfig()): CommentSettings {
  const c: { taker?: unknown; agent?: unknown } = cfg.comments ?? {};
  const agent = typeof c.agent === 'string' ? agentKey(c.agent) : undefined;
  return {
    taker: c.taker === 'any' ? 'any' : 'comment-agent',
    agent: agent && (COMMENT_AGENTS as readonly string[]).includes(agent) ? agent : 'claude-code',
  };
}

export function setCommentSettings(patch: Partial<CommentSettings>): CommentSettings {
  const next = { ...commentSettings(), ...patch };
  if (next.taker !== 'any' && next.taker !== 'comment-agent') throw new Error(`Unknown taker: ${next.taker}`);
  if (!(COMMENT_AGENTS as readonly string[]).includes(next.agent)) throw new Error(`The comment agent can be ${COMMENT_AGENTS.join(' or ')}`);
  updateConfig({ comments: next });
  return next;
}

// ---- on or off -----------------------------------------------------------------

const HOST = 'comment-agent.json';


function readJson(file: string): Record<string, unknown> | undefined {
  try {
    const v = JSON.parse(readFileSync(file, 'utf8'));
    return v && typeof v === 'object' ? v : undefined;
  } catch {
    return undefined;
  }
}

function writeJson(file: string, value: unknown): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  renameSync(tmp, file);
}

/**
 * A viewer serving the desktop app on another computer (remote exhibits, TTY7 D99) marks a
 * file of its own, so it never clears the mark of an app running on this machine (this
 * computer as the other one's SSH host, D71), nor the other way round.
 */
const remoteHostFile = (pid = process.pid) => `comment-agent-remote-${pid}.json`;
const REMOTE_HOST = /^comment-agent-remote-\d+\.json$/;

/** The viewer server says a workbench is open (it can run comment shells), or that none is.
 * `forwarded`: the workbench is the desktop app on another computer, through a forward. */
export function setCommentHost(home: string, on: boolean, forwarded = false): void {
  const file = join(home, forwarded ? remoteHostFile() : HOST);
  try {
    if (on) {
      mkdirSync(home, { recursive: true });
      writeJson(file, { pid: process.pid, at: new Date().toISOString() });
    } else if (readJson(file)?.pid === process.pid) rmSync(file, { force: true });
  } catch {
    // Then comments go to any agent, as before.
  }
}

/** Whether comments go to the comment agent now: the setting says so and a workbench is open to run it. */
export function commentAgentOn(home: string, cfg = readConfig()): boolean {
  if (commentSettings(cfg).taker !== 'comment-agent') return false;
  // The mark of a viewer from before a restart counts for nothing, even if its pid is in use again:
  // comments would wait for a comment shell nobody is there to start.
  if (recordAlive(readJson(join(home, HOST))?.pid, join(home, HOST))) return true;
  let names: string[] = [];
  try {
    names = readdirSync(home).filter((n) => REMOTE_HOST.test(n));
  } catch {
    return false;
  }
  return names.some((n) => {
    const f = join(home, n);
    if (recordAlive(readJson(f)?.pid, f)) return true;
    rmSync(f, { force: true });
    return false;
  });
}

// ---- where an exhibit's comments are worked on -----------------------------------

/** The Loose group's key: home-store exhibits with no project folder. */
export const LOOSE = '';

/** The folder a Loose comment agent works in. */
export const looseFolder = () => homedir();

/** Which comment shell an exhibit's comments go to: its repo, the project it was made from, or Loose. */
export function commentFolderOf(ex: { store: string; repoRoot?: string; madeIn?: string[] }): string {
  if (ex.store === 'repo' && ex.repoRoot) return ex.repoRoot;
  return ex.madeIn?.[0] ?? LOOSE;
}

// ---- runners: the comment shells -------------------------------------------------

/** A comment shell's runner, as it describes itself in `<home>/comment-agents/`. */
export interface CommentRunner {
  pid: number;
  /** Its group: a project folder, or LOOSE. */
  folder: string;
  /** The app shell it runs in. */
  pane?: number;
  /** The exhibit whose agent runs now, if one does. */
  exhibit?: string;
  exhibitName?: string;
  agent?: string;
  /** The agent's process while it runs. */
  childPid?: number;
  since: string;
}

const RUNNERS = 'comment-agents';
const runnerFile = (home: string, folder: string) => join(home, RUNNERS, createHash('sha1').update(folder || 'loose').digest('hex').slice(0, 16) + '.json');

export function saveRunner(home: string, r: CommentRunner): void {
  try {
    mkdirSync(join(home, RUNNERS), { recursive: true });
    writeJson(runnerFile(home, r.folder), r);
  } catch {
    // The viewer then just starts another one.
  }
}

export function dropRunner(home: string, folder: string): void {
  const f = runnerFile(home, folder);
  if (readJson(f)?.pid === process.pid) rmSync(f, { force: true });
}

/** Comment shells running now. Cleans up the records of ones that ended. */
export function liveRunners(home: string): CommentRunner[] {
  let names: string[];
  try {
    names = readdirSync(join(home, RUNNERS)).filter((n) => n.endsWith('.json'));
  } catch {
    return [];
  }
  const out: CommentRunner[] = [];
  for (const n of names) {
    const f = join(home, RUNNERS, n);
    const r = readJson(f) as CommentRunner | undefined;
    if (!r || !recordAlive(r.pid, f)) {
      rmSync(f, { force: true });
      continue;
    }
    out.push(r);
  }
  return out;
}

// ---- one session per exhibit -----------------------------------------------------

/** An exhibit's comment session within this long is resumed; an older one starts fresh. */
export const RESUME_WITHIN_MS = 24 * 3600_000;

export interface CommentSession {
  agent: string;
  session: string;
  folder: string;
  at: string;
}

const SESSIONS = 'comment-sessions.json';

/** Sessions are kept per exhibit and agent, so an exhibit can have an OpenCode and a Claude Code one. */
const sessionKey = (exhibit: string, agent: string) => `${exhibit}@${agent}`;

export function readCommentSessions(home: string): Record<string, CommentSession> {
  return (readJson(join(home, SESSIONS))?.exhibits as Record<string, CommentSession>) ?? {};
}

/** Records (or refreshes) the session that works on an exhibit's comments. */
export function noteCommentSession(home: string, exhibit: string, s: Omit<CommentSession, 'at'>): void {
  if (!SAFE_ID.test(exhibit) || !SAFE_ID.test(s.session)) return;
  try {
    const all = readCommentSessions(home);
    const now = Date.now();
    for (const [id, x] of Object.entries(all)) if (now - Date.parse(x.at) > RESUME_WITHIN_MS) delete all[id];
    if (all[exhibit]?.agent === s.agent) delete all[exhibit];
    all[sessionKey(exhibit, s.agent)] = { ...s, at: new Date(now).toISOString() };
    mkdirSync(home, { recursive: true });
    writeJson(join(home, SESSIONS), { exhibits: all });
  } catch {
    // The next comment then starts fresh.
  }
}

/** The exhibit's comment session to resume: same agent, same folder, used within a day. */
export function sessionToResume(home: string, exhibit: string, agent: string, folder: string, now = Date.now()): string | undefined {
  const all = readCommentSessions(home);
  // Older records are keyed by the exhibit alone.
  const s = all[sessionKey(exhibit, agent)] ?? all[exhibit];
  if (!s || s.agent !== agent || s.folder !== folder || now - Date.parse(s.at) > RESUME_WITHIN_MS) return undefined;
  return SAFE_ID.test(s.session) ? s.session : undefined;
}

/** A new session id, for agents that take one (Claude Code's --session-id). */
export const newSessionId = () => randomUUID();

// ---- what the agent runs -------------------------------------------------------

/** What the comment agent is told: which exhibit, and how to take its comments. Never the comments themselves. */
export function commentPrompt(exhibit: string, name: string, cli: string, agent?: string): string {
  const safeName = name.replace(/["`\\\n\r]/g, ' ').slice(0, 80);
  // Codex, resuming a thread where it once had to leave its sandbox for these, asks again out of
  // habit; the sandbox it is started with now lets them run (see codexWritable).
  const inSandbox = agent === 'codex' ? `arteffect's commands work inside your sandbox as it is set up here: run them as they are and do not ask to run them outside it. ` : '';
  return (
    `You are the comment agent for arteffect exhibit ${exhibit} ("${safeName}"): people's comments on it come to you here. ` +
    `Run \`${cli} feedback check\` to read the waiting ones and do what it says. ${inSandbox}Change only this exhibit. ` +
    `If a comment is unclear, ask the person here before guessing. When you're done, stop: the next comment on this exhibit comes to you here.`
  );
}

/**
 * Codex: the folders arteffect's own commands write to, added to its sandbox for this run
 * (`-c sandbox_workspace_write.writable_roots=[…]`). Taking a comment, replying and marking it
 * done write the home store and the repo's .git (the store's lock and history); neither is in
 * Codex's workspace sandbox, so without this it asks the person to run each one outside it.
 * Nothing is approved for it and its network stays as it was. Replaces a `writable_roots` of
 * the person's own for this run.
 */
export function codexWritable(roots: string[]): string[] {
  const list = roots.filter((r) => r.startsWith('/') && !/["\\\n]/.test(r));
  return list.length ? ['-c', `sandbox_workspace_write.writable_roots=[${list.map((r) => `"${r}"`).join(', ')}]`] : [];
}

/** The command that starts (or resumes) the comment agent for one exhibit, as argv. */
export function commentAgentArgv(agent: string, prompt: string, resume?: string, fresh?: string, openCodeMajor?: number, writable: string[] = []): string[] {
  if (agent === 'codex') {
    const own = codexWritable(writable);
    return resume ? ['codex', 'resume', ...own, resume, prompt] : ['codex', ...own, prompt];
  }
  // OpenCode's positional is the project folder, so the prompt goes in a flag; its session ids are its own.
  // OpenCode 2's TUI otherwise attaches to its machine-wide background service, which runs the
  // tools (and the arteffect plugin) outside this terminal: without this shell's environment
  // they can't take this exhibit's comments, and its status never reaches the shell (a false
  // "Needs you", and "No agent" on the exhibit). --standalone runs the server in this terminal.
  if (agent === 'opencode') {
    const own = (openCodeMajor ?? 1) >= 2 ? ['--standalone'] : [];
    return resume ? ['opencode', ...own, '--session', resume, `--prompt=${prompt}`] : ['opencode', ...own, `--prompt=${prompt}`];
  }
  // Claude Code: a session id we pick, so the next comment can resume it.
  return resume ? ['claude', '--resume', resume, prompt] : ['claude', ...(fresh ? ['--session-id', fresh] : []), prompt];
}
