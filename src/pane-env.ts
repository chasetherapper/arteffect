import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * Which of the app's shells this process runs in, and which exhibits work in each shell
 * touched (D46). No process table needed: tty7-core gives every process in a pane
 * `TTY7_PANE` and `TTY7_CONFIG_DIR` (the session dir it runs on), so an agent's MCP server,
 * hooks and CLI calls know their pane from their environment. Only our session dir counts;
 * a tty7 pane's numbers mean nothing here.
 *
 * No imports from the rest of arteffect: the store calls in here, and workspace.ts wires it.
 */

/** The session dir the app's daemon uses by default (crates/session default_dir). */
export function defaultSessionDir(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (env.ARTEFFECT_SESSION_DIR) return resolve(env.ARTEFFECT_SESSION_DIR);
  const home = env.HOME || homedir();
  if (!home) return undefined;
  if (process.platform === 'darwin') return join(home, 'Library', 'Application Support', 'arteffect', 'session');
  if (process.platform === 'win32') return env.APPDATA ? join(env.APPDATA, 'arteffect', 'session') : undefined;
  const xdg = env.XDG_DATA_HOME && env.XDG_DATA_HOME.startsWith('/') ? env.XDG_DATA_HOME : join(home, '.local', 'share');
  return join(xdg, 'arteffect', 'session');
}

/** The marker the session crate's isolate() leaves in our session dir. */
const MARKER = '.arteffect-session';

/** The app's shell this process runs in, or undefined (a tty7 pane, any other terminal, none). */
export function myPane(env: NodeJS.ProcessEnv = process.env): number | undefined {
  const dir = env.TTY7_CONFIG_DIR;
  const pane = Number(env.TTY7_PANE);
  if (!dir || !Number.isInteger(pane) || pane <= 0) return undefined;
  const ours = existsSync(join(dir, MARKER)) || resolve(dir) === defaultSessionDir(env);
  return ours ? pane : undefined;
}

export interface PaneTouch {
  pane: number;
  at: string;
}

const FILE = 'workbench-touch.json';
/** Touches older than this don't count: the shell has likely moved on to other work. */
export const TOUCH_TTL_MS = 6 * 3600_000;

/** What each exhibit's latest touch from a shell was: an agent's save, or it taking the exhibit's comments. */
export function paneTouches(home: string, now = Date.now()): Record<string, PaneTouch> {
  try {
    const all = JSON.parse(readFileSync(join(home, FILE), 'utf8'));
    const out: Record<string, PaneTouch> = {};
    for (const [id, t] of Object.entries(all ?? {}) as [string, PaneTouch][]) {
      if (t && Number.isInteger(t.pane) && now - Date.parse(t.at) < TOUCH_TTL_MS) out[id] = t;
    }
    return out;
  } catch {
    return {};
  }
}

/** Notes that work in this process's shell touched these exhibits. A no-op outside the app's shells. */
export function notePaneTouch(home: string, exhibits: string[], env: NodeJS.ProcessEnv = process.env): void {
  const pane = myPane(env);
  if (pane === undefined || !exhibits.length) return;
  try {
    const at = new Date().toISOString();
    const all = { ...paneTouches(home) };
    for (const id of exhibits) all[id] = { pane, at };
    mkdirSync(home, { recursive: true });
    const tmp = join(home, `${FILE}.${process.pid}.tmp`);
    writeFileSync(tmp, JSON.stringify(all));
    renameSync(tmp, join(home, FILE));
  } catch {
    // Best effort: a missed touch only leaves a row without its dot.
  }
}

/** Called after every save; workspace.ts points it at the home store. */
let onAgentSave: ((exhibit: string) => void) | undefined;
export function setAgentSaveListener(f: ((exhibit: string) => void) | undefined): void {
  onAgentSave = f;
}
export function agentSaved(exhibit: string): void {
  onAgentSave?.(exhibit);
}
