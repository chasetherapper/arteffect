import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { recordAlive } from './procs.js';
import { join } from 'node:path';
import { profileOf } from './profiles.js';

/**
 * Which agents are connected right now. Each running MCP server keeps a small
 * file in `<home store>/presence/`, refreshed on a timer and removed on exit,
 * so the viewer can tell people whether an agent is there to take feedback.
 */
export interface Presence {
  pid: number;
  /** The MCP client's name, e.g. "claude-code", once it has said hello. */
  agent?: string;
  repo?: string;
  /** The agent's profile folder (CLAUDE_CONFIG_DIR, CODEX_HOME), for agents that have profiles. See profiles.ts. */
  profile?: string;
  startedAt: string;
  seenAt: string;
}

/** A presence file older than this is treated as gone, even if its process lives. */
export const PRESENCE_TTL_MS = 45_000;
const BEAT_MS = 15_000;

export function presenceDir(homeRoot: string): string {
  return join(homeRoot, 'presence');
}

/**
 * Starts announcing this process. `agent` is read on every beat, so it can
 * start out unknown and fill in once the client identifies itself.
 */
export function announce(homeRoot: string, info: { agent: () => string | undefined; repo?: string }): { stop(): void; beat(): void } {
  const dir = presenceDir(homeRoot);
  const file = join(dir, `${process.pid}.json`);
  const startedAt = new Date().toISOString();
  let stopped = false;
  const beat = () => {
    if (stopped) return;
    try {
      mkdirSync(dir, { recursive: true });
      const agent = info.agent();
      const profile = profileOf(agent);
      const p: Presence = { pid: process.pid, agent, repo: info.repo, ...(profile ? { profile } : {}), startedAt, seenAt: new Date().toISOString() };
      writeFileSync(file, JSON.stringify(p));
    } catch {
      // Presence is a convenience; never let it break the server.
    }
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    rmSync(file, { force: true });
  };
  beat();
  const timer = setInterval(beat, BEAT_MS);
  timer.unref();
  process.once('exit', stop);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(sig, () => {
      stop();
      process.exit(0);
    });
  }
  return { stop, beat };
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** The agents connected now, newest first. Cleans up files left by crashed servers. */
export function livePresence(homeRoot: string, now = Date.now()): Presence[] {
  const dir = presenceDir(homeRoot);
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith('.json'));
  } catch {
    return [];
  }
  const out: Presence[] = [];
  for (const name of names) {
    const path = join(dir, name);
    try {
      const p = JSON.parse(readFileSync(path, 'utf8')) as Presence;
      if (now - Date.parse(p.seenAt) > PRESENCE_TTL_MS || !alive(p.pid)) {
        rmSync(path, { force: true });
        continue;
      }
      out.push(p);
    } catch {
      // Half-written or foreign file: skip it.
    }
  }
  return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/**
 * An agent session that is idle but listening: its Stop hook left a background waiter
 * that wakes it the moment someone comments (Claude Code's asyncRewake, Codex's queue).
 * The waiter keeps a file in `<home store>/hooks/waiting/` while it runs.
 */
export interface Waiter {
  pid: number;
  agent: string;
  session?: string;
  repo?: string;
  /** The agent's profile folder, as in Presence. */
  profile?: string;
  /** Why the session can't work, e.g. its sign-in expired: it holds no comments while this is set. */
  problem?: string;
  since: string;
}

export function waitersDir(homeRoot: string): string {
  return join(homeRoot, 'hooks', 'waiting');
}

/** Records a waiter; returns a function that removes the record. */
export function announceWaiter(homeRoot: string, w: Omit<Waiter, 'pid' | 'since'>): () => void {
  const profile = w.profile ?? profileOf(w.agent);
  if (profile) w = { ...w, profile };
  const dir = waitersDir(homeRoot);
  const file = join(dir, `${(w.session ?? String(process.pid)).replace(/[^\w.-]/g, '_')}.json`);
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify({ ...w, pid: process.pid, since: new Date().toISOString() } satisfies Waiter));
  } catch {
    // A convenience for the viewer only.
  }
  return () => {
    try {
      if ((JSON.parse(readFileSync(file, 'utf8')) as Waiter).pid === process.pid) rmSync(file, { force: true });
    } catch {
      // Gone already.
    }
  };
}

/** Sessions listening for comments now. Cleans up records whose waiter died. */
export function liveWaiters(homeRoot: string): Waiter[] {
  const dir = waitersDir(homeRoot);
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith('.json'));
  } catch {
    return [];
  }
  const out: Waiter[] = [];
  for (const name of names) {
    const path = join(dir, name);
    try {
      const w = JSON.parse(readFileSync(path, 'utf8')) as Waiter;
      // A waiter from before a restart is gone, even if its pid is in use again.
      if (!recordAlive(w.pid, path)) {
        rmSync(path, { force: true });
        continue;
      }
      out.push(w);
    } catch {
      // Half-written: skip.
    }
  }
  return out.sort((a, b) => b.since.localeCompare(a.since));
}
