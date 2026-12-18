// Live dashboards: an exhibit whose dataSources carry `every` is kept live by arteffect itself.
// While a viewer has it open (it asks for /api/dashboards/<id> every few seconds, which is the
// lease), each source's tool is called on its timer through Settings › Connections, and the
// answer replaces the data file as the page sees it. Live answers aren't versions: Save snapshot
// makes one. Nothing is called until the person allows the dashboard's tools once.

import type { DataSource, Manifest } from './manifest.js';
import { allow, allowedFor, dashboardPrefs, parseEvery, setDashboardPrefs, serverNamed, toolKey } from './connections.js';
import { SignInNeeded, type ConnectionPool } from './mcp-client.js';

/** A source as the viewer shows it. */
export interface SourceState {
  file: string;
  server: string;
  tool: string;
  arguments?: Record<string, unknown>;
  /** Where the server is: its address, or the command that starts it on this computer. */
  where?: string;
  remote?: boolean;
  /**
   * live: called and answered. waiting: not called yet. allow: needs the person's OK. signin,
   * down: the server needs a sign-in or didn't answer. off: the server is turned off. missing:
   * no server by that name in Connections. blocked: the tool changes things or is turned off.
   */
  state: 'live' | 'waiting' | 'allow' | 'signin' | 'down' | 'off' | 'missing' | 'blocked';
  /** When the file last got a live answer. */
  updatedAt?: string;
  ms?: number;
  count?: number;
  error?: string;
  /** Bumped on each new answer, so the page knows to read the file again. */
  seq: number;
}

export interface DashboardState {
  live: true;
  every: string;
  /** The manifest's own interval, when the person picked another. */
  defaultEvery: string;
  paused: boolean;
  sources: SourceState[];
  /** The oldest live answer's time: how fresh the page is as a whole. */
  updatedAt?: string;
  fetching: boolean;
}

interface Cached {
  body: string;
  at: number;
  ms: number;
  count?: number;
  seq: number;
}

interface Watched {
  id: string;
  manifest: Manifest;
  version: string;
  lease: number;
  /** When each source was last tried, by file. */
  tried: Map<string, number>;
  /** Fetched once for "open" (only when opened), until the lease lapses. */
  openedOnce: Set<string>;
  busy: Set<string>;
  errors: Map<string, { state: SourceState['state']; error?: string; ms?: number }>;
}

/** How long a dashboard stays live after the viewer last asked about it. */
const LEASE_MS = 45_000;
/** A server that failed is tried again no sooner than this. */
const RETRY_MS = 20_000;
const DEFAULT_EVERY = '1m';

/** The sources arteffect keeps live itself: those with an interval. */
export function liveSources(m: Pick<Manifest, 'dataSources'>): DataSource[] {
  return (m.dataSources ?? []).filter((s) => typeof s.every === 'string' && parseEvery(s.every) !== undefined);
}

export function isDashboard(m: Pick<Manifest, 'dataSources'>): boolean {
  return liveSources(m).length > 0;
}

export class Dashboards {
  private watched = new Map<string, Watched>();
  private cache = new Map<string, Map<string, Cached>>();
  private seq = 0;
  private timer: NodeJS.Timeout;

  constructor(private pool: ConnectionPool, private read: (id: string) => Promise<{ manifest: Manifest; version: string }>) {
    this.timer = setInterval(() => this.tick(), 1000);
    this.timer.unref();
  }

  close(): void {
    clearInterval(this.timer);
  }

  /** The viewer has the dashboard open: keep it live a while longer, and say how it is. */
  async touch(id: string): Promise<DashboardState | undefined> {
    const snap = await this.read(id);
    if (!isDashboard(snap.manifest)) { this.watched.delete(id); return undefined; }
    let w = this.watched.get(id);
    if (!w) {
      w = { id, manifest: snap.manifest, version: snap.version, lease: 0, tried: new Map(), openedOnce: new Set(), busy: new Set(), errors: new Map() };
      this.watched.set(id, w);
    }
    w.manifest = snap.manifest;
    w.version = snap.version;
    w.lease = Date.now() + LEASE_MS;
    this.tick(id);
    return this.state(id);
  }

  state(id: string): DashboardState | undefined {
    const w = this.watched.get(id);
    if (!w) return undefined;
    const prefs = dashboardPrefs(id);
    const sources = liveSources(w.manifest);
    const allowed = new Set(allowedFor(id));
    const cached = this.cache.get(id);
    const rows: SourceState[] = sources.map((s) => {
      const c = cached?.get(s.file);
      const entry = serverNamed(s.server);
      const where = entry ? (entry.url ? { where: entry.url, remote: true } : { where: [entry.command, ...(entry.args ?? [])].join(' '), remote: false }) : {};
      const base = { file: s.file, server: entry?.name ?? s.server, tool: s.tool, ...(s.arguments ? { arguments: s.arguments } : {}), ...where, seq: c?.seq ?? 0, ...(c ? { updatedAt: new Date(c.at).toISOString(), ms: c.ms, count: c.count } : {}) };
      const st = this.blockedBy(s, allowed);
      if (st) return { ...base, state: st };
      const e = w.errors.get(s.file);
      if (e) return { ...base, state: e.state, ...(e.error ? { error: e.error } : {}) };
      return { ...base, state: c ? 'live' : 'waiting' };
    });
    const times = rows.map((r) => r.updatedAt).filter((t): t is string => !!t).sort();
    const own = everyOf(w.manifest);
    return {
      live: true,
      every: prefs.every ?? own,
      defaultEvery: own,
      paused: !!prefs.paused,
      sources: rows,
      ...(times.length === rows.length && times.length ? { updatedAt: times[0] } : {}),
      fetching: w.busy.size > 0,
    };
  }

  /** Why a source can't be called now, if it can't. */
  private blockedBy(s: DataSource, allowed: Set<string>): SourceState['state'] | undefined {
    const server = serverNamed(s.server);
    if (!server) return 'missing';
    if (server.off) return 'off';
    if (!allowed.has(toolKey(server.name, s.tool))) return 'allow';
    if (server.tools?.[s.tool] === false) return 'blocked';
    return undefined;
  }

  /** The person allowed the dashboard's tools (all of them, as the sheet lists them). */
  async allowAll(id: string): Promise<DashboardState | undefined> {
    const snap = await this.read(id);
    allow(id, liveSources(snap.manifest).map((s) => toolKey(serverNamed(s.server)?.name ?? s.server, s.tool)));
    const w = this.watched.get(id);
    if (w) { w.tried.clear(); w.errors.clear(); }
    return this.touch(id);
  }

  setPaused(id: string, paused: boolean) {
    setDashboardPrefs(id, { paused });
    if (!paused) this.watched.get(id)?.tried.clear();
  }

  setEvery(id: string, every: string | null) {
    setDashboardPrefs(id, { every, paused: false });
    this.watched.get(id)?.tried.clear();
  }

  /** Update now: every source is called again, whatever its timer says. */
  async fetchNow(id: string): Promise<DashboardState | undefined> {
    const w = this.watched.get(id);
    if (w) { w.tried.clear(); w.errors.clear(); w.openedOnce.clear(); }
    const st = await this.touch(id);
    await this.settled(id);
    return st && this.state(id);
  }

  /** Waits for calls under way (tests, Update now). */
  async settled(id: string, ms = 35_000): Promise<void> {
    const until = Date.now() + ms;
    while ((this.watched.get(id)?.busy.size ?? 0) > 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
  }

  /** The live answer for a file (the caller serves it only for the latest version). */
  fileFor(id: string, file: string): string | undefined {
    return this.cache.get(id)?.get(file)?.body;
  }

  /** The current live answers, for Save snapshot. */
  answers(id: string): { path: string; content: string }[] {
    return [...(this.cache.get(id) ?? new Map<string, Cached>())].map(([path, c]) => ({ path, content: c.body }));
  }

  private tick(only?: string) {
    const now = Date.now();
    for (const w of this.watched.values()) {
      if (only && w.id !== only) continue;
      if (w.lease < now) { w.openedOnce.clear(); continue; }
      const prefs = dashboardPrefs(w.id);
      if (prefs.paused) continue;
      const allowed = new Set(allowedFor(w.id));
      for (const s of liveSources(w.manifest)) {
        if (w.busy.has(s.file) || this.blockedBy(s, allowed)) continue;
        const every = parseEvery(prefs.every ?? s.every ?? DEFAULT_EVERY) ?? 60_000;
        const last = w.tried.get(s.file);
        const failed = w.errors.has(s.file);
        let due: boolean;
        if (last === undefined) due = true;
        else if (failed) due = now - last >= Math.max(RETRY_MS, every);
        else if (every === 0) due = !w.openedOnce.has(s.file);
        else due = now - last >= every;
        if (due) void this.fetch(w, s);
      }
    }
    // Forget dashboards nobody has had open for a while (their answers stay for the next open).
    for (const [id, w] of this.watched) if (w.lease + 10 * 60_000 < now && !w.busy.size) this.watched.delete(id);
  }

  private async fetch(w: Watched, s: DataSource) {
    w.busy.add(s.file);
    w.tried.set(s.file, Date.now());
    try {
      const out = await this.pool.call(s.server, s.tool, s.arguments ?? {});
      const body = /\.json$/i.test(s.file) && !isJson(out.content) ? JSON.stringify({ text: out.content }, null, 2) + '\n' : out.content;
      let files = this.cache.get(w.id);
      if (!files) this.cache.set(w.id, (files = new Map()));
      const prev = files.get(s.file);
      files.set(s.file, { body, at: Date.now(), ms: out.ms, count: out.count, seq: prev && prev.body === body ? prev.seq : ++this.seq });
      w.errors.delete(s.file);
      w.openedOnce.add(s.file);
    } catch (err) {
      w.errors.set(s.file, err instanceof SignInNeeded ? { state: 'signin' } : { state: /can't call it|turned off/.test(String((err as Error)?.message)) ? 'blocked' : 'down', error: err instanceof Error ? err.message.slice(0, 300) : String(err) });
    } finally {
      w.busy.delete(s.file);
    }
  }
}

function everyOf(m: Pick<Manifest, 'dataSources'>): string {
  const all = liveSources(m).map((s) => s.every!).sort((a, b) => (parseEvery(a) || Infinity) - (parseEvery(b) || Infinity));
  return all[0] ?? DEFAULT_EVERY;
}

function isJson(s: string): boolean {
  try { JSON.parse(s); return true; } catch { return false; }
}
