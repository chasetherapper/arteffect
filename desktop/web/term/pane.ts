// One terminal pane on the page: an xterm.js Terminal bound to a pane in the session
// daemon through a numbered *view* (desktop/src/terminal.rs documents the channel tags).
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { Channel, invoke } from '@tauri-apps/api/core';

export interface PaneHooks {
  /** A key went down in this pane. Return true when it was a binding (xterm then ignores it). */
  key(e: KeyboardEvent, p: Pane): boolean;
  focus(p: Pane): void;
  title(p: Pane): void;
  exit(p: Pane): void;
}

// Font: what tty7 draws on the user's screen (measured: 9px columns, 21px rows), Hack at
// 15px with rows of 1.4 × the font size. xterm multiplies the font's own line height
// (Hack ≈ 1.16em), so 1.17 lands on the same rows. The Nerd Font symbols are Doom's icons.
export const FONT_FAMILY = 'Hack, "Symbols Nerd Font Mono", "Maple Mono NF CN", "DejaVu Sans Mono", "Noto Sans CJK SC", "Noto Color Emoji", monospace';
export const DEFAULT_FONT_SIZE = 15;
const LINE_HEIGHT = 1.17;

const dark = matchMedia('(prefers-color-scheme: dark)').matches;
const THEME = dark
  ? { background: '#141413', foreground: '#ececea' }
  : { background: '#fbfbfa', foreground: '#1f1f1e', cursor: '#1f1f1e', selectionBackground: '#c9cdf5' };

let nextView = 1;

export class Pane {
  readonly kind = 'term';
  readonly view = nextView++;
  /** The daemon's pane id, once open. */
  pane = 0;
  title = '';
  exited = false;
  reattached = false;
  renderer = 'dom';
  readonly el: HTMLDivElement;
  readonly term: Terminal;
  private readonly fit = new FitAddon();
  private readonly chan = new Channel<ArrayBuffer>();
  private fitTimer = 0;
  private opened = false;
  private markOpen!: () => void;
  /** Resolves once the pane is attached and taking input. */
  readonly ready = new Promise<void>((r) => (this.markOpen = r));
  /** The last few hundred events (messages, scrolls, resizes, wheel, pointer) with where
   * the view was after each, for the bench's probe and Ctrl+Shift+F12 diagnostics. */
  trace: string[] = [];
  /** Every output chunk also goes here (bench mode watches for markers). */
  onOutput: ((bytes: Uint8Array) => void) | null = null;

  constructor(private readonly hooks: PaneHooks, fontSize: number) {
    this.el = document.createElement('div');
    this.el.className = 'pane';
    const host = document.createElement('div');
    host.className = 'xterm-host';
    this.el.append(host);
    this.term = new Terminal({
      allowProposedApi: true,
      cursorBlink: true,
      fontFamily: FONT_FAMILY,
      fontSize,
      lineHeight: LINE_HEIGHT,
      scrollback: 10000,
      theme: THEME,
    });
    this.term.loadAddon(this.fit);
    this.term.loadAddon(new Unicode11Addon());
    this.term.unicode.activeVersion = '11';
    this.term.open(host);
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => {
        webgl.dispose();
        this.renderer = 'dom (webgl lost)';
      });
      this.term.loadAddon(webgl);
      this.renderer = 'webgl';
    } catch (e) {
      console.warn('WebGL renderer unavailable, using DOM', e);
    }

    this.term.attachCustomKeyEventHandler((e) => !(e.type === 'keydown' && this.hooks.key(e, this)));
    this.term.textarea?.addEventListener('focus', () => this.hooks.focus(this));
    this.term.onData((data) => this.send(data));
    this.term.onBinary((s) => {
      if (!this.exited) invoke('term_input_bytes', { view: this.view, bytes: Array.from(s, (c) => c.charCodeAt(0) & 0xff) }).catch(() => {});
    });
    this.term.onResize(({ cols, rows }) => {
      this.log(`resize ${cols}x${rows} → ${this.term.buffer.active.viewportY}/${this.term.buffer.active.baseY}`);
      if (this.opened) invoke('term_resize', { view: this.view, cols, rows }).catch(() => {});
    });
    // The scrollbar shows while scrolling and while scrolled up, not merely under the mouse
    // (terminal.html: .scrolling / .scrolled-up).
    let wheelTimer = 0;
    this.el.addEventListener(
      'wheel',
      (e) => {
        this.log(`wheel dy=${e.deltaY} @${Math.round(performance.now())}`);
        this.el.classList.add('scrolling');
        clearTimeout(wheelTimer);
        wheelTimer = window.setTimeout(() => this.el.classList.remove('scrolling'), 900);
      },
      { capture: true, passive: true },
    );
    this.el.addEventListener('pointerenter', () => this.log(`pointer enters @${Math.round(performance.now())}`));
    this.term.onScroll((y) => {
      const base = this.term.buffer.active.baseY;
      this.el.classList.toggle('scrolled-up', y < base);
      this.log(`scroll → ${y}/${base} @${Math.round(performance.now())}`);
    });
    this.term.onTitleChange((t) => {
      this.title = t;
      this.hooks.title(this);
    });
    // Layout changes (window, divider drags, tab switches) refit, debounced (ARCH §4).
    new ResizeObserver(() => {
      clearTimeout(this.fitTimer);
      this.fitTimer = window.setTimeout(() => this.refit(), 30);
    }).observe(this.el);

    this.chan.onmessage = (buf) => this.message(buf);
  }

  /** Attach to `pane`, or spawn a shell in `cwd`, or in `cwdOf`'s directory, if given. Call
   * once the element is laid out, so the first size is the real one. */
  async open(pane?: number, cwdOf?: number, cwd?: string) {
    this.refit();
    const r = await invoke<{ pane: number; reattached: boolean }>('term_open', {
      view: this.view,
      pane: pane ?? null,
      cwd: cwd ?? null,
      cwdOf: cwdOf ?? null,
      cols: this.term.cols,
      rows: this.term.rows,
      onEvent: this.chan,
    });
    this.pane = r.pane;
    this.reattached = r.reattached;
    this.opened = true;
    this.markOpen();
    // A size change between the fit above and now hasn't reached the daemon yet.
    invoke('term_resize', { view: this.view, cols: this.term.cols, rows: this.term.rows }).catch(() => {});
  }

  private message(buf: ArrayBuffer) {
    const u8 = new Uint8Array(buf);
    const view = new DataView(buf);
    {
      const b = () => this.term.buffer.active;
      const at = () => `${b().viewportY}/${b().baseY}`;
      const tag = u8[0];
      // Queued after this message's own write (below), so it sees the result; and a frame later.
      queueMicrotask(() =>
        this.term.write('', () => {
          this.log(`tag${tag} ${u8.length - 1}B → ${at()} ${this.term.cols}x${this.term.rows} @${Math.round(performance.now())}`);
          requestAnimationFrame(() => this.log(`  next frame → ${at()}`));
        }),
      );
    }
    switch (u8[0]) {
      case 0: {
        const bytes = u8.subarray(1);
        this.term.write(bytes);
        this.onOutput?.(bytes);
        break;
      }
      case 4:
        // A fresh drawing (after attach, a resize, a full-screen program's exit). It
        // rewrites history and screen from a reset; xterm can be left scrolled up
        // partway through it, so show the end, as the pane does.
        this.term.write(u8.subarray(1), () => {
          this.term.scrollToBottom();
          this.el.classList.remove('scrolled-up');
        });
        break;
      case 2:
        this.exited = true;
        this.hooks.exit(this);
        break;
      case 3:
        this.pane = Number(view.getBigUint64(1, true));
        this.term.reset(); // the daemon replays the pane's ring next
        break;
    }
  }

  private log(line: string) {
    this.trace.push(line);
    if (this.trace.length > 400) this.trace.splice(0, 100);
  }

  send(data: string) {
    if (!this.exited && this.opened) invoke('term_input', { view: this.view, data }).catch((e) => console.error(e));
  }

  /** Fit to the element, unless it has no size (not laid out yet). */
  refit() {
    if (this.el.clientWidth > 0 && this.el.clientHeight > 0) this.fit.fit();
  }

  setFontSize(px: number) {
    this.term.options.fontSize = px;
    this.refit();
  }

  focus() {
    this.term.focus();
  }

  /** Detach (the shell lives on) or, with `kill`, end it. Removes the pane from the page. */
  close(kill: boolean) {
    invoke('term_close', { view: this.view, kill }).catch(() => {});
    this.term.dispose();
    this.el.remove();
  }
}
