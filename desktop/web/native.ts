// What the workbench page asks of its native shell, in one place. In the Mac app (Tauri) it
// is the app's IPC. In a browser (the viewer serves this same page at /, for Tailscale and
// any other browser) there is no app: no window to drag and no SSH hosts. Shells come from
// the viewer instead, over a WebSocket (/api/term, src/term-bridge.ts, which runs
// `arteffect-session --web`), when the viewer can offer them to whoever is asking. Without
// them the page shows exhibits only, in the same layout, tabs and splits as the app.
import { Channel as TauriChannel, invoke as tauriInvoke, type InvokeArgs, type InvokeOptions } from '@tauri-apps/api/core';

/** In the desktop app's webview (it injects its IPC before the page runs). */
export const IN_APP = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** A pane's message stream: the app's IPC channel, or in a browser, one view's share of the socket. */
export interface PaneChannel {
  onmessage: (buf: ArrayBuffer) => void;
}

class BrowserChannel implements PaneChannel {
  onmessage: (buf: ArrayBuffer) => void = () => {};
}

export function newChannel(on: (buf: ArrayBuffer) => void): PaneChannel {
  const c = IN_APP ? new TauriChannel<ArrayBuffer>() : new BrowserChannel();
  c.onmessage = on;
  return c;
}

/** Whether this page can open shells: always in the app; in a browser, when the viewer says so. */
let shells = IN_APP;
let shellsWhy = '';
export const shellsReady: Promise<boolean> = IN_APP
  ? Promise.resolve(true)
  : fetch('/api/term/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { available: false }))
      .then((s: { available?: boolean; reason?: string }) => {
        shells = !!s.available;
        shellsWhy = s.reason ?? '';
        return shells;
      })
      .catch(() => false);
export const hasShells = () => shells;
/** Why a browser has no shells here (who's asking, or no app on that computer). */
export const noShellsWhy = () => shellsWhy;

/** The page's address in a browser: the viewer that served it. */
function browserViewer() {
  const u = new URL('/', location.href);
  u.search = '?app=desktop&embed=1&host=browser' + (shells ? '&shells=1' : '');
  // /#/<id> (a link someone shared, a notification) opens that exhibit first.
  const m = /^#\/([a-z0-9][a-z0-9-]*)/.exec(location.hash);
  return { workbench: true, url: u.toString(), open: m ? m[1] : null };
}

/** The viewer's shell socket: one per page, opened on first use, again after it drops. */
class Shells {
  private ws: WebSocket | null = null;
  private opening: Promise<WebSocket> | null = null;
  private next = 1;
  private waiting = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>();
  private views = new Map<number, PaneChannel>();

  private socket(): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve(this.ws);
    this.opening ??= new Promise<WebSocket>((resolve, reject) => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/term`);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => {
        this.ws = ws;
        this.opening = null;
        resolve(ws);
      };
      ws.onmessage = (e) => this.message(e.data as ArrayBuffer | string);
      ws.onclose = (e) => {
        const why = e.reason || 'the connection to this computer dropped';
        if (this.ws !== ws) {
          this.opening = null;
          return reject(new Error(`Couldn't reach this computer's shells: ${why}`));
        }
        this.ws = null;
        for (const w of this.waiting.values()) w.fail(new Error(why));
        this.waiting.clear();
        // Every open view lost its link: the page reconnects them (terminal.ts reconnect).
        const lost = new TextEncoder().encode(why);
        for (const ch of this.views.values()) {
          const m = new Uint8Array(lost.length + 1);
          m[0] = 5;
          m.set(lost, 1);
          ch.onmessage(m.buffer);
        }
        this.views.clear();
      };
    });
    return this.opening;
  }

  private message(data: ArrayBuffer | string) {
    if (typeof data === 'string') return;
    const view = new DataView(data).getUint32(0, true);
    if (view === 0xffffffff) {
      const r = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4))) as { id: number; ok: boolean; result?: unknown; error?: string };
      const w = this.waiting.get(r.id);
      this.waiting.delete(r.id);
      if (r.ok) w?.ok(r.result);
      else w?.fail(new Error(r.error ?? 'failed'));
      return;
    }
    this.views.get(view)?.onmessage(data.slice(4));
  }

  async ask<T>(req: Record<string, unknown>): Promise<T> {
    const ws = await this.socket();
    const id = this.next++;
    return new Promise<T>((ok, fail) => {
      this.waiting.set(id, { ok: ok as (v: unknown) => void, fail });
      ws.send(JSON.stringify({ ...req, id }));
    });
  }

  tell(req: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(req));
  }

  async open(a: Record<string, unknown>) {
    const view = Number(a.view);
    const ch = a.onEvent as PaneChannel;
    this.views.set(view, ch);
    const { onEvent: _, host: __, ...rest } = a;
    try {
      return await this.ask({ op: 'open', ...rest });
    } catch (e) {
      if (this.views.get(view) === ch) this.views.delete(view);
      throw e;
    }
  }

  close(view: number, kill: boolean) {
    this.views.delete(view);
    this.tell({ op: 'close', view, kill });
  }
}

const web = new Shells();

/** The app commands that have a browser answer; the rest fail as "not in the app". */
async function inBrowser<T>(cmd: string, a: Record<string, unknown> = {}): Promise<T> {
  switch (cmd) {
    case 'viewer_url':
      await shellsReady;
      return browserViewer() as T;
    case 'term_panes':
      if (!(await shellsReady)) return { dir: 'browser', panes: [] } as T;
      return (await web.ask<{ dir: string | null; panes: unknown[] }>({ op: 'panes' }).then(
        (r) => ({ dir: 'browser:' + (r.dir ?? ''), panes: r.panes }),
        () => ({ dir: 'browser', panes: [] }),
      )) as T;
    case 'term_hosts':
      return { config: [], hosts: [] } as T;
    case 'term_bench_config':
      return null as T;
    case 'term_open':
      if (!shells) break;
      return (await web.open(a)) as T;
    case 'term_input':
      web.tell({ op: 'input', view: a.view, data: a.data });
      return undefined as T;
    case 'term_input_bytes':
      web.tell({ op: 'input', view: a.view, bytes: a.bytes });
      return undefined as T;
    case 'term_resize':
      web.tell({ op: 'resize', view: a.view, cols: a.cols, rows: a.rows });
      return undefined as T;
    case 'term_close':
      web.close(Number(a.view), a.kill === true);
      return undefined as T;
    case 'term_kill':
      if (!shells) break;
      return (await web.ask({ op: 'kill', pane: a.pane })) as T;
  }
  throw new Error('Not in the app');
}

export function invoke<T>(cmd: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  return IN_APP ? tauriInvoke<T>(cmd, args, options) : inBrowser<T>(cmd, (args ?? {}) as Record<string, unknown>);
}
