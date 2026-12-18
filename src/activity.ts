import { mkdir, readFile } from 'node:fs/promises';
import { serial, writeFileAtomic } from './file-lock.js';
import { join } from 'node:path';
import { homeStorePath } from './workspace.js';
import { myPane } from './pane-env.js';

/**
 * What agents say they are doing about a comment thread right now, so the person sees
 * more than silence between leaving a comment and getting a reply. Kept in the home
 * store as `activity.json`, keyed by thread id. An entry is a heartbeat: it counts only
 * while it is fresh, and an agent's reply clears it.
 */
export interface Activity {
  agent: string;
  note?: string;
  at: string;
  /** The app's shell the agent works in, when it runs in one: the comment links to it. */
  pane?: number;
}

/** How long a "working" heartbeat counts without being renewed. */
export const ACTIVITY_TTL_MS = 3 * 60_000;

const FILE = 'activity.json';
const file = (home = homeStorePath()) => join(home, FILE);

export async function readActivity(home = homeStorePath()): Promise<Record<string, Activity>> {
  try {
    return JSON.parse(await readFile(file(home), 'utf8')).threads ?? {};
  } catch {
    return {};
  }
}

async function update(fn: (all: Record<string, Activity>) => boolean, home = homeStorePath()): Promise<void> {
  // Last write wins: heartbeats are small and renewed often, so a lost one costs nothing.
  await serial(file(home), async () => {
    const all = await readActivity(home);
    if (!fn(all)) return;
    const now = Date.now();
    for (const [id, a] of Object.entries(all)) if (now - Date.parse(a.at) > ACTIVITY_TTL_MS) delete all[id];
    await mkdir(home, { recursive: true });
    await writeFileAtomic(file(home), JSON.stringify({ threads: all }, null, 2) + '\n');
  });
}

/** Records (or renews) that `agent` is working on a thread, with an optional short note. */
export function markWorking(thread: string, agent: string, note?: string): Promise<void> {
  const n = note?.trim().slice(0, 200);
  return update((all) => {
    const pane = myPane();
    all[thread] = { agent, ...(n ? { note: n } : {}), at: new Date().toISOString(), ...(pane !== undefined ? { pane } : {}) };
    return true;
  });
}

/** Ends a thread's heartbeat, e.g. when the agent replies. */
export function clearWorking(thread: string): Promise<void> {
  return update((all) => {
    if (!all[thread]) return false;
    delete all[thread];
    return true;
  }).catch(() => {});
}

export function isFresh(a: Activity | undefined, now = Date.now()): a is Activity {
  return !!a && now - Date.parse(a.at) <= ACTIVITY_TTL_MS;
}
