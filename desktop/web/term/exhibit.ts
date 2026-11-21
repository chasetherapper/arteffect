// An exhibit pane (D28): the viewer in its single-exhibit mode (?embed=1, src/viewer/app.ts)
// in a frame, a leaf of the same split tree as the terminals. The frame tells us which
// exhibit it shows, when it's clicked into, and the layout keys pressed in it (it's another
// origin, so its key events never reach this page).
import { invoke } from '@tauri-apps/api/core';

export interface ExhibitHooks {
  focus(p: ExhibitPane): void;
  title(p: ExhibitPane): void;
  key(e: KeyLike): void;
  /** Its × was clicked. */
  close(p: ExhibitPane): void;
}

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

window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.arteffectEmbed !== 1 || e.origin !== origin) return;
  const p = [...all].find((x) => x.frame.contentWindow === e.source);
  if (!p) return;
  if (m.type === 'exhibit') {
    p.exhibit = typeof m.id === 'string' ? m.id : null;
    p.title = typeof m.name === 'string' ? m.name : p.exhibit ?? '';
    p.hooks.title(p);
  } else if (m.type === 'close') {
    p.hooks.close(p);
  } else if (m.type === 'focus') {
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
  readonly el: HTMLDivElement;
  readonly frame: HTMLIFrameElement;
  private readonly msg: HTMLDivElement;
  private base: string | null = null;

  constructor(readonly hooks: ExhibitHooks, exhibit: string | null) {
    this.exhibit = exhibit;
    this.el = document.createElement('div');
    this.el.className = 'pane exhibit-pane';
    this.frame = document.createElement('iframe');
    this.frame.title = 'arteffect exhibit';
    this.msg = document.createElement('div');
    this.msg.className = 'pane-msg';
    this.msg.textContent = 'Starting the viewer…';
    this.el.append(this.frame, this.msg);
    all.add(this);
    void viewer().then((v) => {
      if (!v.url) {
        this.msg.textContent = "The viewer isn't available here.";
        return;
      }
      this.base = v.url;
      origin = new URL(v.url).origin;
      this.msg.hidden = true;
      this.frame.src = this.src(this.exhibit);
    });
  }

  private src(id: string | null) {
    return this.base + (id ? `#/${encodeURIComponent(id)}` : '');
  }

  /** Show another exhibit here. Only the fragment changes, so the viewer follows without reloading. */
  show(id: string) {
    this.exhibit = id;
    if (this.base) this.frame.src = this.src(id);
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
  }

  refit() {}
  setFontSize() {}

  close() {
    all.delete(this);
    this.el.remove();
  }
}
