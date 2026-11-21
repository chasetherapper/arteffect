import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { appendFile, mkdir, open, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { CommentMessage, CommentStatus, CommentThread } from './store.js';

/**
 * One ordered stream of what happens to exhibits, per store, that agents, the viewer and
 * watchers read from a cursor. Events are pointers: ids, who, which exhibit, thread and
 * version, never a comment's text, so a reader fetches what it needs from the store.
 *
 * Each store appends to `arteffect-events.jsonl` in its history folder (the home store's
 * history/, a repo's .git), which is never committed. Appends happen under the store's
 * write lock, so sequence numbers are gap-free and in order even with several writers.
 */
export const EVENT_TYPES = [
  'comment.posted',
  'comment.replied',
  'thread.status',
  'exhibit.saved',
  'proposal.decided',
  // An agent's plan of new artboards (see plans.ts).
  'plan.posted',
  'plan.changed',
  'plan.stopped',
  'plan.closed',
  'frame.ready',
  'frame.failed',
  'frame.retry',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface ExhibitEvent {
  /** The store's key (see storeKey) and this event's place in that store's log, from 1. */
  store: string;
  seq: number;
  type: EventType;
  at: string;
  exhibit: string;
  thread?: string;
  message?: string;
  /** The exhibit version: the one saved, or the latest when a comment changed. */
  version?: string;
  author?: { kind: 'person' | 'agent'; name: string };
  /** For thread.status and proposal.decided: the thread's new status. */
  status?: CommentStatus;
  /** For proposal.decided. */
  outcome?: 'approved' | 'rejected';
  /** For plan.* and frame.* events: the plan, and the frame it is about. */
  plan?: string;
  frame?: string;
}

/** An event as written, before the log gives it its place. */
export type NewEvent = Omit<ExhibitEvent, 'store' | 'seq' | 'at'>;

export const EVENTS_FILE = 'arteffect-events.jsonl';
/** A line longer than this is never written (events are small pointers). */
const MAX_LINE = 4096;

/** A short, stable name for a store in cursors: "home", or "repo-" and a hash of its folder. */
export function storeKey(kind: 'home' | 'repo', repoRoot?: string): string {
  if (kind === 'home' || !repoRoot) return 'home';
  let p = repoRoot;
  try {
    p = realpathSync(p);
  } catch {
    // Not there (yet): the path as given.
  }
  return `repo-${createHash('sha1').update(p).digest('hex').slice(0, 8)}`;
}

/** The last sequence number in a log, read from its tail. 0 for no log. */
async function lastSeq(file: string): Promise<number> {
  let fh;
  try {
    fh = await open(file, 'r');
  } catch {
    return 0;
  }
  try {
    const size = (await fh.stat()).size;
    const len = Math.min(size, MAX_LINE * 2);
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n').filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const n = JSON.parse(lines[i]).seq;
        if (Number.isInteger(n)) return n;
      } catch {
        // A partial first line in the window, or a torn write: look further back.
      }
    }
    return 0;
  } finally {
    await fh.close();
  }
}

/**
 * Appends events to a store's log. The caller holds the store's write lock, which makes
 * the read-last-seq-then-append safe across processes. Never throws: a store write that
 * already landed must not fail because its event could not be logged.
 */
export async function appendEvents(file: string, store: string, events: NewEvent[]): Promise<ExhibitEvent[]> {
  if (!events.length) return [];
  try {
    await mkdir(dirname(file), { recursive: true });
    let seq = await lastSeq(file);
    const at = new Date().toISOString();
    const out: ExhibitEvent[] = [];
    let text = '';
    for (const e of events) {
      const full = { store, seq: seq + 1, at, ...stripUndefined(e) } as ExhibitEvent;
      const line = JSON.stringify(full);
      if (line.length >= MAX_LINE) continue;
      seq++;
      out.push(full);
      text += line + '\n';
    }
    // One write with O_APPEND: lines from one call are never interleaved with another's.
    await appendFile(file, text, { flag: 'a' });
    return out;
  } catch {
    return [];
  }
}

function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

const who = (m: CommentMessage) => ({ kind: m.author.kind, name: m.author.name });

/** The events a change to an exhibit's comment threads amounts to. */
export function commentEvents(exhibit: string, version: string | undefined, before: CommentThread[], after: CommentThread[]): NewEvent[] {
  const old = new Map(before.map((t) => [t.id, t]));
  const out: NewEvent[] = [];
  for (const t of after) {
    const prev = old.get(t.id);
    const seen = new Set(prev?.messages.map((m) => m.id) ?? []);
    const fresh = t.messages.filter((m) => !seen.has(m.id));
    const decided = !prev?.decision && t.decision;
    fresh.forEach((m, i) => {
      // A decision's message is the decision itself; it gets its own event below.
      if (decided && m.author.name === t.decision!.by.name && m.at === t.decision!.at) return;
      const posted = !prev && i === 0;
      out.push({ type: posted ? 'comment.posted' : 'comment.replied', exhibit, thread: t.id, message: m.id, version, author: who(m) });
    });
    if (decided) {
      const d = t.decision!;
      const m = t.messages.find((x) => x.at === d.at && x.author.name === d.by.name);
      out.push({ type: 'proposal.decided', exhibit, thread: t.id, message: m?.id, version: d.version ?? version, author: { kind: d.by.kind, name: d.by.name }, status: t.status, outcome: d.outcome });
    } else if (prev && prev.status !== t.status) {
      const last = fresh[fresh.length - 1];
      out.push({ type: 'thread.status', exhibit, thread: t.id, message: last?.id, version, author: last ? who(last) : undefined, status: t.status });
    }
  }
  return out;
}

// ---- reading ---------------------------------------------------------------

/** Where each store's log has been read up to, by store key. */
export type Cursor = Record<string, number>;

/** "home:12,repo-1a2b3c4d:5". Stores are listed in a stable order. */
export function formatCursor(c: Cursor): string {
  return Object.keys(c)
    .sort()
    .map((k) => `${k}:${c[k]}`)
    .join(',');
}

export function parseCursor(s: string): Cursor {
  const out: Cursor = {};
  for (const part of s.split(',').map((p) => p.trim()).filter(Boolean)) {
    const m = part.match(/^([a-z0-9-]+):(\d+)$/);
    if (!m) throw new Error(`Bad cursor "${s}": expected store:number pairs like "home:12", comma-separated`);
    out[m[1]] = Number(m[2]);
  }
  return out;
}

export interface LogSource {
  key: string;
  file: string;
}

export interface EventFilter {
  exhibit?: string;
  by?: 'person' | 'agent';
  types?: EventType[];
}

export function matches(e: ExhibitEvent, f: EventFilter): boolean {
  if (f.exhibit && e.exhibit !== f.exhibit) return false;
  if (f.by && e.author?.kind !== f.by) return false;
  if (f.types?.length && !f.types.includes(e.type)) return false;
  return true;
}

/**
 * Reads several stores' logs from a cursor. Keeps each log's byte offset so a long-running
 * reader (tail, the viewer) reads only what is new. A store missing from the cursor is read
 * from its start, so nothing logged after the cursor was taken is missed.
 */
export class EventReader {
  private offsets = new Map<string, { offset: number; seq: number }>();
  readonly cursor: Cursor;

  constructor(
    private sources: () => LogSource[],
    from: Cursor = {},
  ) {
    this.cursor = { ...from };
  }

  /** A reader positioned at the end of every log now (for "from here on"). */
  static async atEnd(sources: () => LogSource[]): Promise<EventReader> {
    const r = new EventReader(sources);
    for (const s of sources()) await r.seekEnd(s);
    return r;
  }

  /** Moves past everything in one store's log now. */
  async seekEnd(s: LogSource): Promise<void> {
    const size = await stat(s.file).then((x) => x.size, () => 0);
    const seq = await lastSeq(s.file);
    this.cursor[s.key] = seq;
    this.offsets.set(s.key, { offset: size, seq });
  }

  /** Every event logged since the last read, oldest first across stores; advances the cursor. */
  async read(): Promise<ExhibitEvent[]> {
    const perStore: ExhibitEvent[][] = [];
    for (const s of this.sources()) {
      const all: ExhibitEvent[] = [];
      perStore.push(all);
      const after = this.cursor[s.key] ?? 0;
      this.cursor[s.key] = after;
      let pos = this.offsets.get(s.key);
      // A log that shrank (deleted, or the cursor came from elsewhere) is read again from its start.
      const size = await stat(s.file).then((x) => x.size, () => 0);
      if (!pos || pos.offset > size || pos.seq > after) pos = { offset: 0, seq: 0 };
      if (size <= pos.offset) {
        this.offsets.set(s.key, pos);
        continue;
      }
      const fh = await open(s.file, 'r');
      let text: string;
      try {
        const buf = Buffer.alloc(size - pos.offset);
        await fh.read(buf, 0, buf.length, pos.offset);
        text = buf.toString('utf8');
      } finally {
        await fh.close();
      }
      // Only whole lines: a write still in progress is picked up next time.
      const end = text.lastIndexOf('\n') + 1;
      let seq = pos.seq;
      for (const line of text.slice(0, end).split('\n')) {
        if (!line) continue;
        let e: ExhibitEvent;
        try {
          e = JSON.parse(line);
        } catch {
          continue;
        }
        if (!Number.isInteger(e.seq) || e.seq <= seq) continue;
        seq = e.seq;
        if (e.seq > after) all.push({ ...e, store: s.key });
      }
      this.offsets.set(s.key, { offset: pos.offset + Buffer.byteLength(text.slice(0, end)), seq });
    }
    return mergeByTime(perStore);
  }

  /** Marks an event as read, so the cursor resumes right after it. */
  advance(e: ExhibitEvent): string {
    this.cursor[e.store] = Math.max(this.cursor[e.store] ?? 0, e.seq);
    return formatCursor(this.cursor);
  }
}

/** Interleaves per-store lists by time, never reordering events within a store. */
function mergeByTime(lists: ExhibitEvent[][]): ExhibitEvent[] {
  const out: ExhibitEvent[] = [];
  const idx = lists.map(() => 0);
  for (;;) {
    let best = -1;
    for (let i = 0; i < lists.length; i++) {
      const e = lists[i][idx[i]];
      if (e && (best < 0 || e.at < lists[best][idx[best]].at)) best = i;
    }
    if (best < 0) return out;
    out.push(lists[best][idx[best]++]);
  }
}

/**
 * Waits for the first event matching `filter` after `cursor` and returns it with the cursor
 * to pass next time. Events before it that don't match are skipped (and the cursor moves past
 * them). On timeout, returns no event and the cursor reached so far.
 */
export async function waitForEvent(
  sources: () => LogSource[],
  cursor: Cursor,
  filter: EventFilter,
  opts: { timeoutMs?: number; intervalMs?: number; signal?: AbortSignal } = {},
): Promise<{ event?: ExhibitEvent; cursor: string }> {
  const r = new EventReader(sources, cursor);
  const until = opts.timeoutMs ? Date.now() + opts.timeoutMs : Infinity;
  for (;;) {
    const events = await r.read();
    for (const e of events) {
      const next = r.advance(e);
      // Later events in this batch stay unread: the returned cursor stops right at this one.
      if (matches(e, filter)) return { event: e, cursor: next };
    }
    if (Date.now() >= until || opts.signal?.aborted) return { cursor: formatCursor(r.cursor) };
    await new Promise((res) => setTimeout(res, opts.intervalMs ?? 500));
  }
}

/** The log file of a store whose history lives in `gitDir`. */
export function logFile(gitDir: string): string {
  return join(gitDir, EVENTS_FILE);
}
