// Agents in the desktop workbench's own shells (D34, D41). The workbench sidebar reports the
// app's panes and the processes running in each; an agent session whose process is one of
// them runs in that pane, so the viewer can show it there instead of in another terminal.

import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ancestorsOf, type ProcTable } from './routing.js';
import { homeStorePath } from './workspace.js';

/** One of the workbench's shells, as its sidebar reports it. */
export interface WorkbenchPane {
  pane: number;
  title: string;
  /** Every process in the pane while something other than its shell runs. */
  pids: number[];
  /** The agent running in it, by name (from tty7's agent list), if any. */
  agent?: string;
  /** What that agent is doing, from its hooks (D44), as the sidebar shows it. */
  status?: PaneStatus;
  /** The repo it's in, on its own machine: sent on to a host's viewer for that host's shells (D77, D93). */
  repo?: string;
}

/** An agent's state in a pane: working, waiting on the person, a finished turn (unseen while
 * the person hasn't had the pane on screen since), or idle; since when (ms); what it said. */
export interface PaneStatus {
  state: 'idle' | 'working' | 'waiting' | 'done';
  since?: number;
  message?: string;
  unseen?: boolean;
}

const STATES = new Set(['idle', 'working', 'waiting', 'done']);

function readStatus(v: unknown): PaneStatus | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const { state, since, message, unseen } = v as Record<string, unknown>;
  if (typeof state !== 'string' || !STATES.has(state)) return undefined;
  return {
    state: state as PaneStatus['state'],
    ...(typeof since === 'number' && since > 0 ? { since } : {}),
    ...(typeof message === 'string' && message ? { message: message.slice(0, 200) } : {}),
    ...(unseen === true ? { unseen: true } : {}),
  };
}

/** What anyone watching the viewer may see of the panes (the status bridge, D47): no processes. */
export function publicPanes(panes: WorkbenchPane[]): Omit<WorkbenchPane, 'pids'>[] {
  return panes.map(({ pids: _pids, repo: _repo, ...rest }) => rest);
}

/** Keeps the panes from the sidebar's latest report; checks what a page sent. */
export function readPanes(body: unknown): WorkbenchPane[] | undefined {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { panes?: unknown }).panes)) return undefined;
  const out: WorkbenchPane[] = [];
  for (const p of (body as { panes: unknown[] }).panes.slice(0, 500)) {
    if (!p || typeof p !== 'object') continue;
    const { pane, title, pids, agent, status, repo } = p as Record<string, unknown>;
    if (!Number.isInteger(pane) || (pane as number) < 0) continue;
    const ok = Array.isArray(pids) ? pids.filter((x): x is number => Number.isInteger(x) && x > 1).slice(0, 2000) : [];
    const st = readStatus(status);
    out.push({
      pane: pane as number,
      title: typeof title === 'string' ? title.slice(0, 200) : '',
      pids: ok,
      ...(typeof agent === 'string' && agent ? { agent: agent.slice(0, 60) } : {}),
      ...(st ? { status: st } : {}),
      ...(typeof repo === 'string' && repo.startsWith('/') ? { repo: repo.slice(0, 4096) } : {}),
    });
  }
  return out;
}

/** The pane a session runs in: the first whose processes include its agent or one of its MCP servers or hooks. */
export function paneOf(panes: WorkbenchPane[], pids: (number | undefined)[]): WorkbenchPane | undefined {
  const want = pids.filter((p): p is number => !!p);
  if (!want.length) return undefined;
  return panes.find((p) => want.some((x) => p.pids.includes(x)));
}

// ---- the latest report, for agents' own processes (D43) ---------------------------
//
// Comment routing runs inside each agent's hook or MCP server, not in the viewer server,
// so the server also keeps the sidebar's report in the home store. It names the server's
// process: a report from a server that has exited counts as no workbench.

const FILE = 'workbench.json';
/**
 * A viewer serving the desktop app on another computer (remote exhibits, TTY7 D75) keeps
 * that app's report on this machine's shells in a file of its own, so it never overwrites
 * the report of an app running here (this computer as the other one's SSH host, D71).
 */
export const remoteReportFile = (pid = process.pid) => `workbench-remote-${pid}.json`;
const REMOTE_REPORT = /^workbench-remote-(\d+)\.json$/;

/** Saves the sidebar's report, or with no panes removes it (only if this process wrote it). */
export function savePanes(panes: WorkbenchPane[], home = homeStorePath(), name = FILE): void {
  const file = join(home, name);
  try {
    if (!panes.length) {
      if (readFile(file)?.pid === process.pid) rmSync(file, { force: true });
      return;
    }
    mkdirSync(home, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ pid: process.pid, panes }) + '\n');
    renameSync(tmp, file);
  } catch {
    // Routing then just doesn't prefer workbench shells.
  }
}

/** The panes of a running workbench, or none: this machine's app, and any other computer's app whose shells run here. */
export function savedPanes(home = homeStorePath()): WorkbenchPane[] {
  const out: WorkbenchPane[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(home).filter((n) => REMOTE_REPORT.test(n));
  } catch {
    // No home store yet.
  }
  for (const name of [FILE, ...names]) {
    const f = readFile(join(home, name));
    if (!f || typeof f.pid !== 'number' || !alive(f.pid)) {
      // A remote viewer that died without cleaning up: its report is no one's.
      if (name !== FILE && f && typeof f.pid === 'number') rmSync(join(home, name), { force: true });
      continue;
    }
    out.push(...(readPanes(f) ?? []));
  }
  return out;
}

function readFile(file: string): { pid?: number; panes?: unknown } | undefined {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Whether a process runs in one of the panes: it, or a parent (the agent above an MCP
 * server or hook started after the report), is among a pane's processes.
 */
export function inPaneTest(panes: WorkbenchPane[], table: ProcTable): (pid: number | undefined) => boolean {
  const pids = new Set(panes.flatMap((p) => p.pids));
  if (!pids.size) return () => false;
  return (pid) => !!pid && ancestorsOf(pid, table).some((p) => pids.has(p.pid));
}
