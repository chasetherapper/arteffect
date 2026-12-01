// Agents in the desktop workbench's own shells (D34, D41). The workbench sidebar reports the
// app's panes and the processes running in each; an agent session whose process is one of
// them runs in that pane, so the viewer can show it there instead of in another terminal.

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
