// Remote exhibits (TTY7 M5, D74–D78). The desktop app shows another computer's exhibits by
// running `arteffect dev --forwarded` over there (in a pane of our session server, so it
// outlives a dropped SSH link) and reaching it through an SSH port forward the local session
// daemon holds. This file has both ends of that in Node:
//
// - on the host: the state file the forwarded viewer leaves, so the app can find its port;
// - here: `RemoteViewers`, which the local viewer uses to list each host's exhibits in the
//   workbench sidebar (as `<id>@<alias>`, grouped under repo@alias like the host's shells,
//   D64), to follow their changes live, and to hand that host's viewer the app's report on
//   the shells it runs there, so comment routing on the host prefers agents in the app's
//   shells the way D43 does here.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { WorkbenchPane } from './workbench.js';

/** Bumped when what the app expects of a forwarded viewer changes. */
export const FORWARDED_PROTOCOL = 1;

export interface ForwardedState {
  pid: number;
  port: number;
  version: string;
  forwarded: number;
  /** The build (dist/build-info.json), so the app can tell an older one from its own (D85). */
  commit?: string;
  committedAt?: string;
  startedAt: string;
}

/** Writes the state file through a temp name, so the app never reads half of it. */
export async function writeStateFile(file: string, state: ForwardedState): Promise<void> {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(state) + '\n');
  renameSync(tmp, file);
}

/** Removes the state file if this process wrote it. */
export function removeStateFile(file: string, pid: number): void {
  try {
    if (JSON.parse(readFileSync(file, 'utf8')).pid === pid) rmSync(file, { force: true });
  } catch {
    // Gone already, or not ours.
  }
}

// ---- the local side ------------------------------------------------------------------

/** A host's forwarded viewer as the workbench page reports it: its alias and where its forward listens here. */
export interface RemoteViewerRef {
  alias: string;
  url: string;
}

/** What the sidebar gets for one host. */
export interface RemoteLibrary {
  alias: string;
  url: string;
  state: 'loading' | 'ok' | 'error';
  error?: string;
  repos: { path: string; name: string; display: string; branch: string | null }[];
  exhibits: Record<string, unknown>[];
}

const LOOPBACK_URL = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;
/** An alias as ~/.ssh/config spells one: no spaces, no '@' (it separates id and alias). */
const ALIAS = /^[A-Za-z0-9._-]{1,100}$/;

/** The page's list, checked: only forwards on this machine's loopback. */
export function readRemoteRefs(v: unknown): RemoteViewerRef[] {
  if (!Array.isArray(v)) return [];
  const out: RemoteViewerRef[] = [];
  for (const r of v.slice(0, 50)) {
    if (!r || typeof r !== 'object') continue;
    const { alias, url } = r as Record<string, unknown>;
    if (typeof alias !== 'string' || !ALIAS.test(alias) || typeof url !== 'string') continue;
    const u = url.replace(/\/+$/, '');
    if (!LOOPBACK_URL.test(u) || out.some((x) => x.alias === alias)) continue;
    out.push({ alias, url: u });
  }
  return out;
}

/** `<id>@<alias>`: a remote exhibit's id in the workbench (sidebar rows, panes, saved layouts). */
export const remoteId = (id: string, alias: string) => `${id}@${alias}`;

/** A shell a host's viewer asks the app to open on that host (D99), checked. */
export interface RemoteLaunch {
  cwd?: string;
  command: string;
  title?: string;
  background?: boolean;
}

/** A host viewer's `launch` event, checked: a command line, and an absolute folder there if any. */
export function readRemoteLaunch(data: string | undefined): RemoteLaunch | undefined {
  let d: unknown;
  try {
    d = JSON.parse(data ?? '');
  } catch {
    return undefined;
  }
  if (!d || typeof d !== 'object') return undefined;
  const { cwd, command, title, background } = d as Record<string, unknown>;
  if (typeof command !== 'string' || !command.trim() || command.length > 16_384) return undefined;
  return {
    command,
    ...(typeof cwd === 'string' && cwd.startsWith('/') && cwd.length < 4096 ? { cwd } : {}),
    ...(typeof title === 'string' ? { title: title.slice(0, 200) } : {}),
    ...(background === true ? { background: true } : {}),
  };
}

interface Remote {
  ref: RemoteViewerRef;
  /** The stream being read now: dropped to reconnect when the workbench comes or goes. */
  stream?: AbortController;
  /** Dropped on purpose (the workbench came or went): connect again at once, nothing failed. */
  again?: boolean;
  lib: RemoteLibrary;
  abort: AbortController;
  /** The pane report last sent, and to which boot of that viewer. */
  panesSaid: string;
  boot: string;
  panes: WorkbenchPane[];
}

/**
 * Each host's forwarded viewer, followed from here. `onChange` gets the workbench ids of
 * exhibits that changed (all of a host's on a reload), like the viewer's own "changed" event.
 */
export class RemoteViewers {
  private remotes = new Map<string, Remote>();

  /** Whether a workbench (the desktop app) is connected here: the hosts' viewers are followed
   * as one (`?workbench=1`), so their comment agents run while it is (D99). */
  private workbench = false;

  constructor(
    private readonly onChange: (ids: string[]) => void,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly idleMs = 70_000,
    /** A host's viewer asks for a shell on that host (only ever there). */
    private readonly onLaunch?: (alias: string, launch: RemoteLaunch) => void,
  ) {}

  /** The workbench came or went: follow the hosts' viewers again, as one or not. */
  present(on: boolean): void {
    if (on === this.workbench) return;
    this.workbench = on;
    for (const r of this.remotes.values()) {
      if (!r.stream) continue;
      r.again = true;
      r.stream.abort();
    }
  }

  /** The hosts the workbench shows now: follow new ones, drop ones it let go (D63). */
  set(refs: RemoteViewerRef[]): void {
    for (const [alias, r] of this.remotes) {
      const now = refs.find((x) => x.alias === alias);
      if (!now || now.url !== r.ref.url) {
        r.abort.abort();
        this.remotes.delete(alias);
        if (!now) this.onChange(r.lib.exhibits.map((a) => String(a.id)));
      }
    }
    for (const ref of refs) {
      if (this.remotes.has(ref.alias)) continue;
      const r: Remote = { ref, lib: { alias: ref.alias, url: ref.url, state: 'loading', repos: [], exhibits: [] }, abort: new AbortController(), panesSaid: '', boot: '', panes: [] };
      this.remotes.set(ref.alias, r);
      void this.follow(r);
    }
  }

  /** Where a followed host's viewer is reached from here, if it's followed. */
  urlOf(alias: string): string | undefined {
    return this.remotes.get(alias)?.ref.url;
  }

  /**
   * Ask a host's viewer for something on the workbench's behalf (New exhibit in a repo@host,
   * D89): its JSON answer, or an error in words. Writes carry the viewer's write header.
   */
  async ask(alias: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
    const url = this.urlOf(alias);
    if (!url) return { status: 409, json: { error: `${alias}'s viewer isn't running` } };
    try {
      const res = await this.fetchImpl(`${url}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? {} : { 'content-type': 'application/json', 'x-arteffect': '1' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(20_000),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { status: res.status, json };
    } catch (e) {
      return { status: 502, json: { error: `Couldn't reach ${alias}'s viewer: ${e instanceof Error ? e.message : String(e)}` } };
    }
  }

  /** Read a host's exhibits again now, not at its next change event (a dashboard just opened there). */
  async refresh(alias: string): Promise<void> {
    const r = this.remotes.get(alias);
    if (r) await this.load(r).catch(() => undefined);
  }

  /** Every followed host's exhibits, for /api/exhibits. */
  libraries(): RemoteLibrary[] {
    return [...this.remotes.values()].map((r) => r.lib);
  }

  /** The app's shells on each host, with that host's process ids (D73 step 2). Sent on change. */
  setPanes(byHost: Map<string, WorkbenchPane[]>): void {
    for (const r of this.remotes.values()) {
      r.panes = byHost.get(r.ref.alias) ?? [];
      void this.sendPanes(r);
    }
  }

  close(): void {
    for (const r of this.remotes.values()) r.abort.abort();
    this.remotes.clear();
  }

  private live(r: Remote) {
    return this.remotes.get(r.ref.alias) === r && !r.abort.signal.aborted;
  }

  private async sendPanes(r: Remote) {
    const said = r.boot + JSON.stringify(r.panes);
    if (!r.boot || said === r.panesSaid) return;
    r.panesSaid = said;
    try {
      const res = await this.fetchImpl(`${r.ref.url}/api/workbench/panes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-arteffect': '1' },
        body: JSON.stringify({ panes: r.panes }),
        signal: AbortSignal.any([r.abort.signal, AbortSignal.timeout(5000)]),
      });
      if (!res.ok) r.panesSaid = '';
    } catch {
      r.panesSaid = '';
    }
  }

  private async load(r: Remote) {
    const res = await this.fetchImpl(`${r.ref.url}/api/exhibits`, { signal: AbortSignal.any([r.abort.signal, AbortSignal.timeout(8000)]) });
    if (!res.ok) throw new Error(`${r.ref.alias}'s viewer answered ${res.status}`);
    const body = (await res.json()) as { repos?: RemoteLibrary['repos']; exhibits?: Record<string, unknown>[] };
    if (!this.live(r)) return;
    const before = r.lib.exhibits.map((a) => String(a.id));
    const exhibits = (body.exhibits ?? []).map((a) => ({ ...a, id: remoteId(String(a.id), r.ref.alias), remoteId: a.id, host: r.ref.alias }));
    r.lib = { alias: r.ref.alias, url: r.ref.url, state: 'ok', repos: body.repos ?? [], exhibits };
    this.onChange([...new Set([...before, ...exhibits.map((a) => String(a.id))])]);
  }

  /** The host viewer's event stream: a reload on every change, reconnecting with backoff. */
  private async follow(r: Remote) {
    let wait = 500;
    while (this.live(r)) {
      // The viewer pings every 25s; a stream quiet for longer rides a dead link (the forward
      // can't tell yet), so give up on it and connect again.
      const stream = new AbortController();
      r.stream = stream;
      let idle: NodeJS.Timeout | undefined;
      const quiet = () => {
        clearTimeout(idle);
        idle = setTimeout(() => stream.abort(), this.idleMs);
      };
      try {
        quiet();
        const res = await this.fetchImpl(`${r.ref.url}/api/events${this.workbench ? '?workbench=1' : ''}`, { signal: AbortSignal.any([r.abort.signal, stream.signal]), headers: { accept: 'text/event-stream' } });
        if (!res.ok || !res.body) throw new Error(`${r.ref.alias}'s viewer answered ${res.status}`);
        await this.load(r);
        wait = 500;
        const decoder = new TextDecoder();
        let buf = '';
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          quiet();
          buf += decoder.decode(chunk, { stream: true });
          let i: number;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const event = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (event === 'hello') {
              // A new boot of that viewer has none of the app's report yet.
              try {
                r.boot = String(JSON.parse(data ?? '{}').boot ?? '') || 'up';
              } catch {
                r.boot = 'up';
              }
              void this.sendPanes(r);
            } else if (event === 'changed') {
              await this.load(r);
            } else if (event === 'launch' && this.workbench) {
              const l = readRemoteLaunch(data);
              if (l) this.onLaunch?.(r.ref.alias, l);
            }
          }
        }
        throw new Error(`${r.ref.alias}'s viewer closed the stream`);
      } catch (e) {
        clearTimeout(idle);
        if (!this.live(r)) return;
        if (r.again) {
          r.again = false;
          continue;
        }
        r.boot = '';
        r.panesSaid = '';
        r.lib = { ...r.lib, state: 'error', error: e instanceof Error ? e.message : String(e) };
        this.onChange(r.lib.exhibits.map((a) => String(a.id)));
        await new Promise((res) => setTimeout(res, wait));
        wait = Math.min(wait * 2, 10_000);
      }
    }
  }
}

/** The page's pane report split by machine: this computer's shells, and each host's with its own pids. */
export function splitPanes(body: unknown): { local: unknown[]; byHost: Map<string, unknown[]> } {
  const local: unknown[] = [];
  const byHost = new Map<string, unknown[]>();
  const panes = body && typeof body === 'object' && Array.isArray((body as { panes?: unknown }).panes) ? (body as { panes: unknown[] }).panes : null;
  if (!panes) return { local, byHost };
  for (const p of panes) {
    const host = p && typeof p === 'object' ? (p as { host?: unknown }).host : undefined;
    if (typeof host === 'string' && host) {
      byHost.set(host, [...(byHost.get(host) ?? []), p]);
      // Here, a host's process ids mean nothing (and could match a local process): none.
      local.push({ ...(p as object), pids: [] });
    } else local.push(p);
  }
  return { local, byHost };
}
