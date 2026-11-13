import { mkdir, readFile, rename, rmdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { listFeedback, type FeedbackItem } from './comments.js';
import { homeStorePath, type Workspace } from './workspace.js';

/**
 * Which comments have already been handed to an agent, so each one reaches an agent
 * once, whichever way it travels: a hook, `arteffect feedback check`/`wait`, or the MCP
 * server's channel push. Kept in the home store as `delivered.json`, keyed by comment
 * message id. A comment left while no agent was running stays pending until the next
 * agent picks it up.
 */
export interface DeliveryRecord {
  /** Who took it, e.g. "claude-code" or "cli". */
  to: string;
  session?: string;
  at: string;
}

export interface Handover {
  /** Threads with at least one person comment that had not been handed over before. */
  threads: FeedbackItem[];
  /** How many person messages were new. */
  count: number;
  /** Their message ids. */
  ids: string[];
}

const LEDGER = 'delivered.json';
const LOCK = 'delivered.lock';
const STALE_LOCK_MS = 10_000;

function paths(home = homeStorePath()) {
  return { ledger: join(home, LEDGER), lock: join(home, LOCK) };
}

async function readLedger(file: string): Promise<Record<string, DeliveryRecord>> {
  try {
    return JSON.parse(await readFile(file, 'utf8')).messages ?? {};
  } catch {
    return {};
  }
}

/** A short cross-process lock (mkdir is atomic), so two agents never take the same comment. */
async function withLock<T>(lock: string, fn: () => Promise<T>): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      await mkdir(lock);
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      const age = await stat(lock).then((s) => Date.now() - s.mtimeMs, () => 0);
      if (age > STALE_LOCK_MS) await rmdir(lock).catch(() => {});
      else if (Date.now() - start > STALE_LOCK_MS * 2) throw new Error(`Timed out waiting for ${lock}`);
      else await new Promise((r) => setTimeout(r, 25));
    }
  }
  try {
    return await fn();
  } finally {
    await rmdir(lock).catch(() => {});
  }
}

function pendingIn(items: FeedbackItem[], ledger: Record<string, DeliveryRecord>) {
  const threads: FeedbackItem[] = [];
  const ids: string[] = [];
  for (const t of items) {
    const fresh = t.messages.filter((m) => m.author.kind === 'person' && !ledger[m.id]);
    if (!fresh.length) continue;
    threads.push(t);
    ids.push(...fresh.map((m) => m.id));
  }
  return { threads, ids };
}

/** Open threads with person comments no agent has been handed yet. Changes nothing. */
export async function peekFeedback(ws: Workspace): Promise<Handover> {
  const { threads, ids } = pendingIn(await listFeedback(ws), await readLedger(paths().ledger));
  return { threads, count: ids.length, ids };
}

/**
 * Takes every open comment no agent has been handed yet, records it as handed to `to`,
 * and returns it. Safe to call from several processes at once.
 */
export async function claimFeedback(ws: Workspace, to: { agent: string; session?: string }, filter?: (t: FeedbackItem) => boolean): Promise<Handover> {
  const { ledger, lock } = paths();
  await mkdir(homeStorePath(), { recursive: true });
  return withLock(lock, async () => {
    const records = await readLedger(ledger);
    const items = (await listFeedback(ws)).filter((t) => !filter || filter(t));
    const { threads, ids } = pendingIn(items, records);
    if (!ids.length) return { threads, count: 0, ids };
    const at = new Date().toISOString();
    for (const id of ids) records[id] = { to: to.agent, ...(to.session ? { session: to.session } : {}), at };
    const tmp = `${ledger}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({ messages: records }, null, 2) + '\n');
    await rename(tmp, ledger);
    return { threads, count: ids.length, ids };
  });
}

/** Puts comments back as not handed over, e.g. when passing them to the agent failed. */
export async function releaseFeedback(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { ledger, lock } = paths();
  await withLock(lock, async () => {
    const records = await readLedger(ledger);
    for (const id of ids) delete records[id];
    const tmp = `${ledger}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({ messages: records }, null, 2) + '\n');
    await rename(tmp, ledger);
  });
}
