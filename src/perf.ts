/**
 * Local load timings for the viewer, so slow boards can be looked at after the fact.
 *
 * The viewer page times each Board it opens (how long the exhibit took to fetch, and when each
 * artboard's frame was queued, started and finished loading) and posts one record to its own
 * server, which adds how long the server spent reading exhibit files and appends the record to
 * <home>/perf/viewer.jsonl. Nothing is sent anywhere else. `arteffect perf dump` prints it.
 */
import { appendFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface BoardTiming {
  id: string;
  /** Milliseconds from the start of the load, each. */
  queued?: number;
  started?: number;
  loaded?: number;
  /** When the viewer stopped waiting for a frame that never finished loading. */
  gaveUp?: number;
  static?: boolean;
}

export interface PerfRecord {
  at: string;
  exhibit: string;
  kind: 'board';
  page?: string;
  version?: string;
  browser?: string;
  /** Milliseconds: fetching the exhibit's details, and until the first and last artboard loaded. */
  fetchMs?: number;
  firstMs?: number;
  allMs?: number;
  /** Artboards on the page, and how many were loaded when the record was written. */
  boards: number;
  loadedBoards: number;
  zoom?: number;
  timings: BoardTiming[];
  /** What the server spent serving the exhibit's files during the load. */
  server?: { requests: number; totalMs: number; maxMs: number };
}

const MAX_BYTES = 1024 * 1024;
const KEEP_LINES = 300;

export function perfLogPath(home: string): string {
  return join(home, 'perf', 'viewer.jsonl');
}

/** Server-side: how long each exhibit file request spent reading the store, kept briefly. */
export class ContentTimings {
  private recent: { id: string; at: number; ms: number }[] = [];

  content(id: string, ms: number) {
    this.recent.push({ id, at: Date.now(), ms });
    if (this.recent.length > 5000) this.recent.splice(0, this.recent.length - 4000);
  }

  since(id: string, from: number) {
    const hits = this.recent.filter((r) => r.id === id && r.at >= from);
    return {
      requests: hits.length,
      totalMs: Math.round(hits.reduce((n, r) => n + r.ms, 0)),
      maxMs: Math.round(hits.reduce((n, r) => Math.max(n, r.ms), 0)),
    };
  }
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 3_600_000 ? Math.round(v) : undefined);
const text = (v: unknown, max: number) => (typeof v === 'string' && v ? v.slice(0, max) : undefined);

/** Keeps only the fields a record has, at sane sizes: the page that posts it is the viewer, but still. */
export function cleanRecord(body: unknown): PerfRecord | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const b = body as Record<string, unknown>;
  const exhibit = text(b.exhibit, 200);
  if (!exhibit) return undefined;
  const timings = Array.isArray(b.timings)
    ? b.timings.slice(0, 500).flatMap((t) => {
        if (!t || typeof t !== 'object') return [];
        const o = t as Record<string, unknown>;
        const id = text(o.id, 200);
        if (!id) return [];
        return [{ id, queued: num(o.queued), started: num(o.started), loaded: num(o.loaded), gaveUp: num(o.gaveUp), ...(o.static === true ? { static: true } : {}) }];
      })
    : [];
  return {
    at: new Date().toISOString(),
    exhibit,
    kind: 'board',
    page: text(b.page, 200),
    version: text(b.version, 64),
    browser: text(b.browser, 40),
    fetchMs: num(b.fetchMs),
    firstMs: num(b.firstMs),
    allMs: num(b.allMs),
    boards: num(b.boards) ?? timings.length,
    loadedBoards: num(b.loadedBoards) ?? timings.filter((t) => t.loaded !== undefined).length,
    zoom: typeof b.zoom === 'number' && Number.isFinite(b.zoom) ? Math.round(b.zoom * 1000) / 1000 : undefined,
    timings,
  };
}

export function appendPerf(home: string, record: PerfRecord) {
  const file = perfLogPath(home);
  mkdirSync(join(home, 'perf'), { recursive: true });
  appendFileSync(file, JSON.stringify(record) + '\n');
  // Keep the log small: past a megabyte, keep the newest records.
  try {
    if (statSync(file).size > MAX_BYTES) {
      const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
      writeFileSync(file, lines.slice(-KEEP_LINES).join('\n') + '\n');
    }
  } catch {
    // A log that can't be trimmed is still a log.
  }
}

export function readPerf(home: string): PerfRecord[] {
  let raw = '';
  try {
    raw = readFileSync(perfLogPath(home), 'utf8');
  } catch {
    return [];
  }
  return raw.split('\n').flatMap((l) => {
    if (!l.trim()) return [];
    try {
      return [JSON.parse(l) as PerfRecord];
    } catch {
      return [];
    }
  });
}

export function clearPerf(home: string) {
  rmSync(perfLogPath(home), { force: true });
}

const ms = (n: number | undefined) => (n === undefined ? '-' : n >= 10_000 ? (n / 1000).toFixed(1) + 's' : n + 'ms');

/** A readable summary of each record: one line per board load, then its slowest artboards. */
export function formatPerf(records: PerfRecord[], opts: { slowest?: number } = {}): string {
  if (!records.length) return 'No load timings yet. Open a Board in the viewer, then run this again.';
  const out: string[] = [];
  for (const r of records) {
    const server = r.server ? `, server ${r.server.requests} files in ${ms(r.server.totalMs)} (slowest ${ms(r.server.maxMs)})` : '';
    out.push(`${r.at}  ${r.exhibit}${r.page ? ' / ' + r.page : ''}  ${r.browser ?? ''}`.trimEnd());
    out.push(`  ${r.loadedBoards}/${r.boards} artboards loaded; fetch ${ms(r.fetchMs)}, first ${ms(r.firstMs)}, all ${ms(r.allMs)}${server}${r.zoom ? `, zoom ${Math.round(r.zoom * 100)}%` : ''}`);
    const slow = r.timings
      .filter((t) => t.loaded !== undefined && t.started !== undefined)
      .map((t) => ({ ...t, took: t.loaded! - t.started! }))
      .sort((a, b) => b.took - a.took)
      .slice(0, opts.slowest ?? 3);
    for (const t of slow) out.push(`    ${t.id}: loaded in ${ms(t.took)} (queued ${ms(t.queued)}, started ${ms(t.started)}, done ${ms(t.loaded)})${t.static ? ', static' : ''}`);
  }
  return out.join('\n');
}
