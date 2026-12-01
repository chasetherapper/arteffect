// Agents in the desktop workbench's own shells (D34, D41). The workbench sidebar reports the
// app's panes and the processes running in each; an agent session whose process is one of
// them runs in that pane, so the viewer can show it there instead of in another terminal.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ancestorsOf, type ProcTable } from './routing.js';
import { homeStorePath } from './workspace.js';

/** One of the workbench's shells, as its sidebar reports it. */
export interface WorkbenchPane {
  pane: number;
  title: string;
  /** Every process in the pane while something other than its shell runs. */
  pids: number[];
}

/** Keeps the panes from the sidebar's latest report; checks what a page sent. */
export function readPanes(body: unknown): WorkbenchPane[] | undefined {
  if (!body || typeof body !== 'object' || !Array.isArray((body as { panes?: unknown }).panes)) return undefined;
  const out: WorkbenchPane[] = [];
  for (const p of (body as { panes: unknown[] }).panes.slice(0, 500)) {
    if (!p || typeof p !== 'object') continue;
    const { pane, title, pids } = p as Record<string, unknown>;
    if (!Number.isInteger(pane) || (pane as number) < 0) continue;
    const ok = Array.isArray(pids) ? pids.filter((x): x is number => Number.isInteger(x) && x > 1).slice(0, 2000) : [];
    out.push({ pane: pane as number, title: typeof title === 'string' ? title.slice(0, 200) : '', pids: ok });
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

/** Saves the sidebar's report, or with no panes removes it (only if this process wrote it). */
export function savePanes(panes: WorkbenchPane[], home = homeStorePath()): void {
  const file = join(home, FILE);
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

/** The panes of a running workbench, or none. */
export function savedPanes(home = homeStorePath()): WorkbenchPane[] {
  const f = readFile(join(home, FILE));
  if (!f || typeof f.pid !== 'number' || !alive(f.pid)) return [];
  return readPanes(f) ?? [];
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
