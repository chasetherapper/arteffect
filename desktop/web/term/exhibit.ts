// An exhibit pane (D28): the viewer in its single-exhibit mode (?embed=1, src/viewer/app.ts)
// in a frame, a leaf of the same split tree as the terminals. The frame tells us which
// exhibit it shows, when it's clicked into, and the layout keys pressed in it (it's another
// origin, so its key events never reach this page).
import { invoke } from '../native.js';

export interface ExhibitHooks {
  focus(p: ExhibitPane): void;
  title(p: ExhibitPane): void;
  key(e: KeyLike): void;
  /** Its × was clicked. */
  close(p: ExhibitPane): void;
  /** Its new frame has drawn what it shows (or gave up waiting): see `ready`. */
  ready?(p: ExhibitPane): void;
}

/** How long a new pane may keep the one it replaces on screen while its viewer boots. */
const READY_WAIT = 4000;

/** What binding() reads from a key event. */
export type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>;

interface ViewerInfo {
  workbench: boolean;
  /** The viewer's embed URL (without a fragment), once its server is up. */
  url: string | null;
  /** An exhibit to open first (the command line, a notification), main window only. */
  open: string | null;
}

let info: Promise<ViewerInfo> | null = null;
/** The viewer's address, waiting while its server starts. */
export function viewer(): Promise<ViewerInfo> {
  info ??= (async () => {
    for (;;) {
      const r = await invoke<ViewerInfo>('viewer_url').catch(() => null);
      if (!r) return { workbench: false, url: null, open: null };
      if (r.url) return r;
      await new Promise((res) => setTimeout(res, 400));
    }
  })();
  return info;
}

const all = new Set<ExhibitPane>();
let origin = '';

// ---- remote exhibits (M5, TTY7 D74-D78) -------------------------------------------------
//
// `<id>@<alias>` is an exhibit on an SSH host: that host's own viewer (arteffect dev
// --forwarded, run there by our session server) shows it, through a port the local daemon
// forwards here. While the host's link is down, or its viewer isn't up yet, the pane shows
// the same strip as that host's shells (D60) and takes no input (D62); it loads again when
// both are back.

/** A watched host's link and viewer, as remote.rs hosts_json reports them. */
export interface HostView {
  alias: string;
  link: { state: 'connecting' | 'connected' | 'reconnecting' | 'disconnected'; n?: number };
  error?: string | null;
  viewer?: { state: 'starting' | 'ready' | 'failed'; url?: string; error?: string; fix?: 'install' | 'update' | null } | null;
}

/** An exhibit id's host, or null for one on this computer (local ids have no '@'). */
export function remoteOf(id: string | null): { id: string; alias: string } | null {
  const m = id ? /^([a-z0-9-]+)@([A-Za-z0-9._-]+)$/.exec(id) : null;
  return m ? { id: m[1], alias: m[2] } : null;
}

let hostViews: HostView[] = [];
/** Retry / Connect on a remote exhibit pane's strip (terminal.ts: watch the host again). */
let onRetry: (alias: string) => void = () => {};
/** Install / Update arteffect there (D84), when that's what's missing. */
let onFix: (alias: string, mode: 'install' | 'update') => void = () => {};

/** The hosts' states arrived (terminal.ts onHosts): remote panes follow them. */
export function setHosts(list: HostView[], retry: (alias: string) => void, fix?: (alias: string, mode: 'install' | 'update') => void) {
  hostViews = list;
  onRetry = retry;
  if (fix) onFix = fix;
  for (const p of all) p.follow();
}

window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.arteffectEmbed !== 1) return;
  const p = [...all].find((x) => x.frame.contentWindow === e.source);
  if (!p || e.origin !== (p.remote ? p.origin : origin)) return;
  if (m.type === 'exhibit') {
    // A remote viewer names its own exhibits; here they carry their host.
    p.exhibit = typeof m.id === 'string' && m.id ? (p.remote ? `${m.id}@${p.remote}` : m.id) : null;
    p.title = typeof m.name === 'string' ? m.name : p.exhibit ?? '';
    p.hooks.title(p);
  } else if (m.type === 'ready') {
    // It may have been parked before the viewer finished loading.
    p.syncVisibility(true);
    // Its first view is drawn (whatever it shows): give it a frame to paint, then show it.
    requestAnimationFrame(() => requestAnimationFrame(() => p.markReady()));
  } else if (m.type === 'close') {
    p.hooks.close(p);
  } else if (m.type === 'focus') {
    p.hooks.focus(p);
  } else if (m.type === 'takefocus') {
    // A blank page wants the caret in its title: hand the pane keyboard focus too.
    p.frame.focus();
    p.hooks.focus(p);
  } else if (m.type === 'key') {
    const k = { key: String(m.key), code: String(m.code), ctrlKey: !!m.ctrlKey, shiftKey: !!m.shiftKey, altKey: !!m.altKey, metaKey: !!m.metaKey };
    p.hooks.focus(p);
    p.hooks.key(k);
  }
});

export class ExhibitPane {
  readonly kind = 'exhibit';
  /** The exhibit shown, or null while it asks which. */
  exhibit: string | null;
  title = '';
  /** False while a new frame boots: the workbench keeps the pane it replaces on screen until
   * then, so switching exhibits never shows a half-started viewer. */
  ready = false;
  readonly el: HTMLDivElement;
  readonly frame: HTMLIFrameElement;
  private readonly msg: HTMLDivElement;
  private base: string | null = null;
  private visible = true;
  /** The SSH host whose viewer this pane shows (an `<id>@<alias>` exhibit), or null. */
  remote: string | null = null;
  /** That viewer's origin (its forward here), once up. */
  origin = '';
  private strip: { el: HTMLDivElement; msg: HTMLSpanElement; btn: HTMLButtonElement } | null = null;

  /** An empty pane's project (a repo path), which its New tab page opens on. */
  private at: string | null;

  constructor(readonly hooks: ExhibitHooks, exhibit: string | null, at: string | null = null) {
    this.exhibit = exhibit;
    this.at = exhibit ? null : at;
    this.el = document.createElement('div');
    this.el.className = 'pane exhibit-pane';
    this.frame = document.createElement('iframe');
    this.frame.title = 'arteffect exhibit';
    this.msg = document.createElement('div');
    this.msg.className = 'pane-msg';
    this.msg.textContent = 'Starting the viewer…';
    this.el.append(this.frame, this.msg);
    all.add(this);
    // Nothing to keep on screen for a pane that asks what to show; and a remote one has its strip.
    if (exhibit) setTimeout(() => this.markReady(), READY_WAIT);
    else this.ready = true;
    this.remote = remoteOf(exhibit)?.alias ?? null;
    if (this.remote) {
      this.ready = true;
      this.msg.hidden = true;
      this.follow();
      return;
    }
    void viewer().then((v) => {
      if (!v.url) {
        this.msg.textContent = "The viewer isn't available here.";
        this.markReady();
        return;
      }
      if (this.remote) return;
      this.base = v.url;
      origin = new URL(v.url).origin;
      this.msg.hidden = true;
      this.frame.src = this.src(this.exhibit);
    });
  }

  private src(id: string | null) {
    const r = remoteOf(id);
    return this.base + (id ? `#/${encodeURIComponent(r ? r.id : id)}` : this.at ? `&at=${encodeURIComponent(this.at)}` : '');
  }

  /** CSS visibility doesn't fire document.visibilitychange in a warm iframe. */
  syncVisibility(loaded = false) {
    const visible = !this.el.classList.contains('off');
    if (loaded) this.visible = true;
    if (this.visible === visible || !this.base || !this.frame.contentWindow) return;
    this.visible = visible;
    this.frame.contentWindow.postMessage({ arteffectHost: 1, type: 'pane-visible', visible }, new URL(this.base).origin);
  }

  static syncAllVisibility() {
    for (const p of all) p.syncVisibility();
  }

  /** Its frame showed something (or it's waited long enough). */
  markReady() {
    if (this.ready) return;
    this.ready = true;
    this.hooks.ready?.(this);
  }

  /** Show another exhibit here. Only the fragment changes, so the viewer follows without
   * reloading; one on another machine loads that machine's viewer. */
  show(id: string) {
    const was = this.remote;
    this.exhibit = id;
    this.remote = remoteOf(id)?.alias ?? null;
    if (this.remote !== was) {
      this.base = null;
      this.origin = '';
      if (this.remote) return this.follow();
      this.setStrip(null);
      void viewer().then((v) => {
        if (this.remote || !v.url) return;
        this.base = v.url;
        this.frame.src = this.src(id);
      });
      return;
    }
    if (this.base) this.frame.src = this.src(id);
  }

  /** A remote pane: load its host's viewer when it's up, or say why it isn't (the strip). */
  follow() {
    if (!this.remote) return;
    const alias = this.remote;
    const h = hostViews.find((x) => x.alias === alias);
    const retry = { label: 'Retry', run: () => onRetry(alias) };
    const v = h?.viewer;
    if (!h) return this.setStrip(`Not connected to ${alias}`, true, { label: 'Connect', run: () => onRetry(alias) });
    if (h.link.state === 'disconnected') return this.setStrip(`${alias} is unreachable${h.error ? `: ${h.error}` : ''}`, true, retry);
    if (h.link.state === 'reconnecting') return this.setStrip(`Reconnecting to ${alias}… (${h.link.n ?? 1})`);
    if (h.link.state === 'connecting') return this.setStrip(`Connecting to ${alias}…`);
    if (!v || v.state === 'starting') return this.setStrip(`Starting arteffect on ${alias}…`);
    if (v.state === 'failed' && v.fix) {
      // The first sentence on the strip; the dialog says the rest.
      const first = (v.error ?? '').split(/(?<=\.) /)[0];
      const mode = v.fix;
      return this.setStrip(`Can't show ${alias}'s exhibits: ${first}`, true, { label: mode === 'update' ? 'Update arteffect…' : 'Install arteffect…', run: () => onFix(alias, mode) });
    }
    if (v.state === 'failed' || !v.url) return this.setStrip(`Can't show ${alias}'s exhibits: ${v.error ?? 'its viewer is not running'}`, true, retry);
    const base = `${v.url}/?app=desktop&embed=1`;
    // Back from a drop, or a new forward: load it again (its old connections are gone).
    if (base !== this.base || this.el.classList.contains('linkdown')) {
      this.base = base;
      this.origin = new URL(v.url).origin;
      this.frame.src = this.src(this.exhibit);
    }
    this.setStrip(null);
  }

  /** The strip over a remote pane (as on that host's shells), with an optional button; null hides it. */
  private setStrip(text: string | null, down = false, button?: { label: string; run: () => void }) {
    this.el.classList.toggle('linkdown', text !== null);
    this.frame.inert = text !== null;
    if (text === null) {
      if (this.strip) this.strip.el.hidden = true;
      return;
    }
    if (!this.strip) {
      const el = document.createElement('div');
      el.className = 'strip';
      el.setAttribute('role', 'status');
      const dot = document.createElement('span');
      dot.className = 'dot';
      const msg = document.createElement('span');
      msg.className = 'msg';
      const btn = document.createElement('button');
      btn.type = 'button';
      el.append(dot, msg, btn);
      this.el.append(el);
      this.strip = { el, msg, btn };
    }
    const s = this.strip;
    s.el.hidden = false;
    s.el.classList.toggle('down', down);
    s.msg.textContent = text;
    s.el.title = text;
    s.btn.hidden = !button;
    if (button) {
      s.btn.textContent = button.label;
      s.btn.onclick = button.run;
    }
  }

  focus() {
    this.frame.focus();
    this.hooks.focus(this);
  }

  /** The viewer couldn't start (from Rust). */
  fail(text: string) {
    this.msg.textContent = text;
    this.msg.classList.add('error');
    this.msg.hidden = false;
    this.markReady();
  }

  refit() {}
  setFontSize() {}

  close() {
    all.delete(this);
    this.el.remove();
  }
}
