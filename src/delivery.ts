import { mkdir, readFile, rename, rmdir, stat, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { agentInbox, type FeedbackItem } from './comments.js';
import { homeStorePath, type Workspace } from './workspace.js';
import { callerStopped, liveOnFactory, mayTake, OWNER_HISTORY, ownerOf, procTable, readOwners, readStopped } from './routing.js';
import { inPaneTest, savedPanes } from './workbench.js';
import { myPane, notePaneTouch } from './pane-env.js';
import { heldForProfile, profileMismatch, profileOf, type ProfileMismatch } from './profiles.js';
import { commentAgentOn, commentExhibit, commentSettings, noteCommentSession } from './comment-agent.js';

/**
 * Which comments have already been handed to an agent, so each one reaches an agent
 * once, whichever way it travels: a hook, `arteffect feedback check`/`wait`, or the MCP
 * server's channel push. Kept in the home store as `delivered.json`, keyed by comment
 * message id. A comment left while no agent was running stays pending until the next
 * agent picks it up.
 *
 * A hand-over is a lease: the agent holds the comment until `until`. Its working
 * heartbeat renews the lease and its reply or status change settles it for good. If it
 * does neither (it crashed, ran out of context, the session closed), the lease runs out
 * and the comment goes to the next agent that asks, with a higher `epoch`. The agent
 * whose lease lapsed can still add a message but can no longer change the thread's
 * status. Records without `until` (settled, or written before leases) never expire.
 */
export interface DeliveryRecord {
  /** Who took it, e.g. "claude-code" or "cli". */
  to: string;
  session?: string;
  /** The project folder the taking agent worked in, so a stopped session can be resumed there. */
  repo?: string;
  /**
   * The taking session's profile folder (CLAUDE_CONFIG_DIR, CODEX_HOME), so it's resumed on
   * the same account. Absent in records from before profiles, and for agents without them.
   */
  profile?: string;
  at: string;
  /** The app's shell the taking session runs in, when it runs in one: the comment links to it. */
  pane?: number;
  /** When the lease runs out. Absent once settled. */
  until?: string;
  /** How many times the comment has been handed over; 1 for the first hand-over. */
  epoch?: number;
  /** Earlier holders whose lease ran out before someone else took the comment. */
  lapsed?: string[];
}

/** How long a hand-over lasts without a working heartbeat, reply or status change. */
export const LEASE_MS = 15 * 60_000;

/** Whether a comment is taken: leased and not run out, or settled. */
export function isHeld(rec: DeliveryRecord | undefined, now = Date.now()): rec is DeliveryRecord {
  return !!rec && (!rec.until || Date.parse(rec.until) > now);
}

/** Raised when an agent whose lease ran out (and was taken over) tries to change a thread's status. */
export class LeaseLostError extends Error {}

export interface Handover {
  /** Threads with at least one person comment that had not been handed over before. */
  threads: FeedbackItem[];
  /** How many person messages were new. */
  count: number;
  /** Their message ids. */
  ids: string[];
  /**
   * Per thread id, the lease epoch this hand-over holds. Above 1 means an earlier agent's
   * lease ran out; pass it back as `epoch` when replying.
   */
  epochs?: Record<string, number>;
  /**
   * Set when nothing was handed over because this session runs on another profile than its
   * folder's rule asks for (and the person chose to hold comments from it): how many wait.
   */
  held?: ProfileMismatch & { waiting: number };
}

const LEDGER = 'delivered.json';
const REPOS = 'exhibit-repos.json';
const LOCK = 'delivered.lock';
const STALE_LOCK_MS = 10_000;

function paths(home = homeStorePath()) {
  return { ledger: join(home, LEDGER), lock: join(home, LOCK), repos: join(home, REPOS) };
}

function canonical(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

/**
 * Which project folders each exhibit was made or edited from, so a comment goes to an
 * agent working on that project and not to whichever idle agent asks first. Kept in the
 * home store as `exhibit-repos.json`.
 */
export async function noteRepo(id: string, repoPath: string | undefined): Promise<void> {
  if (!repoPath) return;
  const { repos, lock } = paths();
  const repo = canonical(repoPath);
  await mkdir(homeStorePath(), { recursive: true });
  await withLock(lock, async () => {
    let all: Record<string, string[]> = {};
    try {
      all = JSON.parse(await readFile(repos, 'utf8')).exhibits ?? {};
    } catch {
      // First one.
    }
    const list = all[id] ?? [];
    if (list.includes(repo)) return;
    all[id] = [...list, repo];
    const tmp = `${repos}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({ exhibits: all }, null, 2) + '\n');
    await rename(tmp, repos);
  }).catch(() => {
    // Routing is a convenience; never fail an edit over it.
  });
}

async function readRepos(): Promise<Record<string, string[]>> {
  try {
    return JSON.parse(await readFile(paths().repos, 'utf8')).exhibits ?? {};
  } catch {
    return {};
  }
}

/** Every project folder an exhibit was made or edited from. */
export async function notedRepos(): Promise<string[]> {
  return [...new Set(Object.values(await readRepos()).flat())];
}

/** For each home-store exhibit, the project folders it was made or edited from. */
export function exhibitRepos(): Promise<Record<string, string[]>> {
  return readRepos();
}

/**
 * Keeps the threads an agent working in `repoPath` should get: exhibits in that repo's
 * own store, and home-store exhibits made or edited from that folder. Exhibits with no
 * record (made before arteffect kept one, or by hand) go to no agent automatically;
 * `arteffect feedback list` still shows them.
 */
export async function forRepo(repoPath: string): Promise<(t: FeedbackItem) => boolean> {
  const repo = canonical(repoPath);
  const repos = await readRepos();
  return (t) => t.exhibit.store === 'repo' || (repos[t.exhibit.id] ?? []).includes(repo);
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

function pendingIn(items: FeedbackItem[], ledger: Record<string, DeliveryRecord>, may?: (t: FeedbackItem, messageId: string) => boolean) {
  const threads: FeedbackItem[] = [];
  const ids: string[] = [];
  for (const t of items) {
    const fresh = t.messages.filter((m) => m.author.kind === 'person' && !isHeld(ledger[m.id]) && (!may || may(t, m.id)));
    if (!fresh.length) continue;
    threads.push(t);
    ids.push(...fresh.map((m) => m.id));
  }
  return { threads, ids };
}

/** Who each comment message was handed to, keyed by message id. */
export function deliveries(home = homeStorePath()): Promise<Record<string, DeliveryRecord>> {
  return readLedger(paths(home).ledger);
}

/** Open threads with person comments no agent has been handed yet. Changes nothing. */
export async function peekFeedback(ws: Workspace): Promise<Handover> {
  const { threads, ids } = pendingIn(await agentInbox(ws), await readLedger(paths().ledger));
  return { threads, count: ids.length, ids };
}

/**
 * Takes every open comment no agent has been handed yet, records it as handed to `to`,
 * and returns it. Safe to call from several processes at once.
 */
export async function claimFeedback(
  ws: Workspace,
  to: { agent: string; session?: string; profile?: string },
  filter?: (t: FeedbackItem) => boolean,
  opts: { scoped?: boolean; route?: boolean } = {},
): Promise<Handover> {
  // Every hook and MCP server inherits its session's profile variable.
  const profile = to.profile ?? profileOf(to.agent);
  const { ledger, lock } = paths();
  await mkdir(homeStorePath(), { recursive: true });
  // Unless told otherwise, an agent only gets comments on its own project's exhibits; a
  // comment agent only its own exhibit's (it may run outside any project, for a Loose one).
  const mine = commentExhibit();
  const scope = mine ? (t: FeedbackItem) => t.exhibit.id === mine : opts.scoped !== false && ws.repoPath ? await forRepo(ws.repoPath) : undefined;
  // A session the person stopped in the viewer takes nothing.
  const stopped = readStopped();
  if (callerStopped(stopped, to.session)) return { threads: [], count: 0, ids: [] };
  // A session on the wrong account for this folder takes nothing; say how much waits, so it can tell the person.
  if (heldForProfile(to.agent, profile, ws.repoPath)) {
    const items = (await agentInbox(ws)).filter((t) => (!filter || filter(t)) && (!scope || scope(t)));
    const waiting = pendingIn(items, await readLedger(ledger)).ids.length;
    return { threads: [], count: 0, ids: [], held: { ...profileMismatch(to.agent, profile, ws.repoPath)!, waiting } };
  }
  return withLock(lock, async () => {
    const records = await readLedger(ledger);
    const items = (await agentInbox(ws)).filter((t) => (!filter || filter(t)) && (!scope || scope(t)));
    const may = opts.route === false ? undefined : await router(ws, items, records, to);
    const { threads, ids } = pendingIn(items, records, may);
    if (!ids.length) return { threads, count: 0, ids };
    const now = Date.now();
    const at = new Date(now).toISOString();
    const until = new Date(now + LEASE_MS).toISOString();
    const pane = myPane();
    for (const id of ids) {
      const prev = records[id];
      const lapsed = prev ? [...new Set([...(prev.lapsed ?? []), prev.to])] : undefined;
      records[id] = { to: to.agent, ...(to.session ? { session: to.session } : {}), ...(to.session && ws.repoPath ? { repo: canonical(ws.repoPath) } : {}), ...(to.session && profile ? { profile } : {}), at, ...(pane !== undefined ? { pane } : {}), until, epoch: (prev?.epoch ?? 1) + (prev ? 1 : 0), ...(lapsed ? { lapsed } : {}) };
    }
    await writeLedger(ledger, records);
    // Taken from one of the app's shells: its exhibits' rows show that shell's agent (D46).
    notePaneTouch(homeStorePath(), [...new Set(threads.map((t) => t.exhibit.id))]);
    // A comment agent's session, so the exhibit's next comment resumes it (comment-agent.ts).
    if (mine && to.session && process.env.ARTEFFECT_COMMENT_FOLDER !== undefined) noteCommentSession(homeStorePath(), mine, { agent: to.agent, session: to.session, folder: process.env.ARTEFFECT_COMMENT_FOLDER });
    const epochs: Record<string, number> = {};
    for (const t of threads) epochs[t.id] = Math.max(...t.messages.map((m) => (ids.includes(m.id) ? records[m.id].epoch! : 1)));
    return { threads, count: ids.length, ids, epochs };
  });
}

/**
 * Whether `to` should be told about a thread now: it has person messages nobody holds
 * that the routing rules give to `to`, and `to` isn't stopped. Changes nothing; the MCP
 * server's comment push asks this so a comment meant for another agent isn't pushed.
 */
export async function isFor(ws: Workspace, to: { agent: string; session?: string }, threadId: string): Promise<boolean> {
  if (callerStopped(readStopped(), to.session)) return false;
  if (heldForProfile(to.agent, profileOf(to.agent), ws.repoPath)) return false;
  const records = await readLedger(paths().ledger);
  const items = (await agentInbox(ws)).filter((t) => t.id === threadId);
  const may = await router(ws, items, records, to);
  return pendingIn(items, records, may).ids.length > 0;
}

/**
 * The routing rules (see routing.ts) for one claimer: @mentions, then the thread's holder
 * or the exhibit's owner while it runs, then anyone. Reads owners and history only for
 * exhibits with comments waiting.
 */
async function router(ws: Workspace, items: FeedbackItem[], records: Record<string, DeliveryRecord>, to: { agent: string; session?: string }) {
  const waiting = new Set(items.filter((t) => t.messages.some((m) => m.author.kind === 'person' && !isHeld(records[m.id]))).map((t) => t.exhibit.id));
  if (!waiting.size) return undefined;
  const owners = readOwners();
  const repos = await readRepos();
  const ownerMap = new Map<string, string | undefined>();
  for (const id of waiting) {
    const history = owners[id] ? [] : await ws.storeFor(id).history(id, OWNER_HISTORY).catch(() => []);
    ownerMap.set(id, ownerOf(id, history, owners)?.agent);
  }
  const storeOf = new Map(items.map((t) => [t.exhibit.id, t.exhibit.store]));
  const folders = (id: string) => {
    const repo = storeOf.get(id) === 'repo' ? (ws.storeFor(id).repoRoot ?? ws.repoPath) : undefined;
    return repo ? [repo] : (repos[id] ?? []);
  };
  const liveOn = liveOnFactory(folders);
  // D43: sessions in the workbench's shells go first. Only looks at processes while one runs.
  const panes = savedPanes();
  const inPane = panes.length ? inPaneTest(panes, procTable()) : undefined;
  const inPaneOn = inPane ? liveOnFactory(folders, undefined, inPane) : undefined;
  const commentFor = commentExhibit();
  const me = { ...to, inPane: !!inPane?.(process.pid), ...(commentFor ? { commentFor } : {}) };
  const commentAgent = commentAgentOn(homeStorePath()) ? commentSettings().agent : undefined;
  const ctx = { liveOn, inPaneOn, ownerOf: (id: string) => ownerMap.get(id), ownerPickedAt: (id: string) => owners[id]?.at, ledger: records, ...(commentAgent ? { commentAgent } : {}) };
  return (t: FeedbackItem, messageId: string) => mayTake(t, messageId, me, ctx);
}

async function writeLedger(ledger: string, records: Record<string, DeliveryRecord>): Promise<void> {
  const tmp = `${ledger}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify({ messages: records }, null, 2) + '\n');
  await rename(tmp, ledger);
}

/** Who is asking to act on a thread: their agent name and, if they have it, the epoch they were handed. */
export interface LeaseHolder {
  agent: string;
  epoch?: number;
}

/**
 * The live lease on one of `messageIds` that someone else took over from `who` after
 * `who`'s lease ran out, if any. With an epoch, any re-handed lease newer than it counts;
 * without one, a lease whose earlier holders include `who`'s name.
 */
function takenOver(records: Record<string, DeliveryRecord>, messageIds: string[], who: LeaseHolder, now: number): DeliveryRecord | undefined {
  for (const mid of messageIds) {
    const r = records[mid];
    if (!r?.until || Date.parse(r.until) <= now || !r.lapsed?.length) continue;
    if (who.epoch !== undefined ? (r.epoch ?? 1) > who.epoch : r.to !== who.agent && r.lapsed.includes(who.agent)) return r;
  }
  return undefined;
}

/** The ids of a thread's person messages: what hand-overs and leases are kept for. */
export function personMessageIds(t: { messages: { id: string; author: { kind: string } }[] } | undefined): string[] {
  return (t?.messages ?? []).filter((m) => m.author.kind === 'person').map((m) => m.id);
}

/** Throws LeaseLostError if another agent has taken over these comments from `who`. */
export async function checkLease(messageIds: string[], who: LeaseHolder): Promise<void> {
  const r = takenOver(await readLedger(paths().ledger), messageIds, who, Date.now());
  if (r) {
    throw new LeaseLostError(
      `Your hand-over of this thread ran out and ${r.to} has it now (epoch ${r.epoch ?? 1}). You can still add a message, but not change its status.`,
    );
  }
}

async function editLeases(messageIds: string[], who: LeaseHolder, fn: (r: DeliveryRecord, now: number) => void): Promise<boolean> {
  if (!messageIds.length) return false;
  const { ledger, lock } = paths();
  return withLock(lock, async () => {
    const records = await readLedger(ledger);
    const now = Date.now();
    if (takenOver(records, messageIds, who, now)) return false;
    let changed = false;
    for (const mid of messageIds) {
      const r = records[mid];
      if (!r?.until) continue;
      fn(r, now);
      changed = true;
    }
    if (changed) await writeLedger(ledger, records);
    return changed;
  });
}

/**
 * Renews the leases on a thread's comments, e.g. on a working heartbeat, unless another
 * agent has taken them over. A lease that ran out but nobody took yet is renewed too.
 */
export async function renewLease(messageIds: string[], who: LeaseHolder): Promise<boolean> {
  await checkLease(messageIds, who);
  return editLeases(messageIds, who, (r, now) => {
    r.until = new Date(now + LEASE_MS).toISOString();
  }).catch(() => false);
}

/** Settles the leases on a thread's comments for good, e.g. once the agent replies. */
export function settleLease(messageIds: string[], who: LeaseHolder): Promise<boolean> {
  return editLeases(messageIds, who, (r) => {
    delete r.until;
  }).catch(() => false);
}

/** Puts comments back as not handed over, e.g. when passing them to the agent failed. */
export async function releaseFeedback(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { ledger, lock } = paths();
  await withLock(lock, async () => {
    const records = await readLedger(ledger);
    for (const id of ids) delete records[id];
    await writeLedger(ledger, records);
  });
}
