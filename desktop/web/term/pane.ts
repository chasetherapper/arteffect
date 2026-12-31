// One terminal pane on the page: an xterm.js Terminal bound to a pane in the session
// daemon through a numbered *view* (desktop/src/terminal.rs documents the channel tags).
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { SearchAddon, type ISearchOptions } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import type { IBufferLine, IDecoration, ILink, IMarker } from '@xterm/xterm';
import { caseSensitive, pathCandidates } from './links.js';
import { IN_APP, invoke, newChannel } from '../native.js';

export interface PaneHooks {
  /** A key went down in this pane. Return true when it was a binding (xterm then ignores it). */
  key(e: KeyboardEvent, p: Pane): boolean;
  focus(p: Pane): void;
  title(p: Pane): void;
  exit(p: Pane): void;
  /** A remote pane's link to its host dropped without the shell exiting (tag 5, D60). */
  lost?(p: Pane, why: string): void;
  /** Another client attached to this shell and has it now (tag 6, D97). */
  takenOver?(p: Pane): void;
}

/** A remote shell's page id carries its host's slot above bit 40 (desktop/src/remote.rs). */
export const isRemote = (pane: number) => pane >= 2 ** 40;

// Font: what tty7 draws on the user's screen (measured: 9px columns, 21px rows), Hack at
// 15px with rows of 1.4 × the font size. xterm multiplies the font's own line height
// (Hack ≈ 1.16em), so 1.17 lands on the same rows. The Nerd Font symbols are Doom's icons.
export const FONT_FAMILY = 'Hack, "Symbols Nerd Font Mono", "Maple Mono NF CN", "DejaVu Sans Mono", "Noto Sans CJK SC", "Noto Color Emoji", Menlo, monospace';
export const DEFAULT_FONT_SIZE = 15;

/** The terminal settings a pane draws with (settings.json terminal, D37; the font size is
 * the page's, as Ctrl+= changes it). */
export interface Prefs {
  /** Tried before the default fonts; empty for those alone. */
  fontFamily: string;
  lineHeight: number;
  theme: 'system' | 'light' | 'dark';
  cursorStyle: 'block' | 'bar' | 'underline';
  cursorBlink: boolean;
  copyOnSelect: boolean;
  /** settings.json's own colours, per theme (#rrggbb); the app's where it has none. */
  colors?: { light?: { background?: string; foreground?: string }; dark?: { background?: string; foreground?: string } };
}
export const DEFAULT_PREFS: Prefs = { fontFamily: '', lineHeight: 1.17, theme: 'system', cursorStyle: 'block', cursorBlink: true, copyOnSelect: true, colors: { light: {}, dark: {} } };
let prefs: Prefs = DEFAULT_PREFS;
const systemDark = matchMedia('(prefers-color-scheme: dark)');

/** Every pane draws with these from now on; call configure() on the open ones. */
export function setPrefs(p: Prefs) {
  prefs = p;
}
/** The app's theme (the viewer's Settings > General > Theme, as its sidebar says it): the
 * window's chrome follows it, and so do terminals whose colours are System. */
let appTheme: Prefs['theme'] = 'system';
export function setAppTheme(t: Prefs['theme']) {
  appTheme = t;
}
export const appDark = () => appTheme === 'dark' || (appTheme === 'system' && systemDark.matches);
export const isDark = () => prefs.theme === 'dark' || (prefs.theme === 'system' && appDark());
export const fontFamily = () => (prefs.fontFamily ? `${prefs.fontFamily}, ${FONT_FAMILY}` : FONT_FAMILY);

/** By default a terminal wears the app's own background (the viewer's Mist --bg, light and
 * dark), so it sits on the window as an exhibit does; settings.json's colors can change it. */
const APP_COLORS = {
  light: { background: '#edf0f4', foreground: '#1f1f1e', selection: '#c9cdf5' },
  dark: { background: '#121419', foreground: '#ececea', selection: '#3b3f6b' },
};
const theme = () => {
  const scheme = isDark() ? 'dark' : 'light';
  const own = prefs.colors?.[scheme] ?? {};
  const background = own.background || APP_COLORS[scheme].background;
  const foreground = own.foreground || APP_COLORS[scheme].foreground;
  return { background, foreground, cursor: foreground, cursorAccent: background, selectionBackground: APP_COLORS[scheme].selection, ...(scheme === 'light' ? LIGHT_ANSI : {}) };
};

/** xterm's stock 16 colours are made for a dark background: yellow, bright green and white
 * all but vanish on the light one. These come from the app's own light tokens (accent indigo,
 * live green, warn amber, muted grays), each at 4.5:1 or more on #edf0f4. */
const LIGHT_ANSI = {
  black: '#1f1f1e', red: '#c0392f', green: '#1b7a42', yellow: '#9a5b06', blue: '#4f5bd5', magenta: '#9a3fb0', cyan: '#0f7584', white: '#5e6772',
  brightBlack: '#646d79', brightRed: '#c4362b', brightGreen: '#17783f', brightYellow: '#985700', brightBlue: '#4752d4', brightMagenta: '#9536ae', brightCyan: '#0b7280', brightWhite: '#3b424c',
};

/** Programs often pick their colours for one kind of terminal: Claude Code's dark theme, say,
 * draws pale yellow and white text, which can't be read on the light background. xterm lifts
 * any text, 24-bit colours too, until it meets this contrast against what's behind it (WCAG AA,
 * as VS Code's terminal does). */
const MIN_CONTRAST = 4.5;

// Search matches (#RRGGBB only): every match, and the one the find bar is on.
const matches = (): ISearchOptions['decorations'] =>
  isDark()
    ? { matchBackground: '#4d3f12', activeMatchBackground: '#a3730a', matchOverviewRuler: '#a3730a', activeMatchColorOverviewRuler: '#f0b429' }
    : { matchBackground: '#fbe7a1', activeMatchBackground: '#f0b429', matchOverviewRuler: '#d69e2e', activeMatchColorOverviewRuler: '#b7791f' };

const mac = /Mac/.test(navigator.platform);
/** Links open on Ctrl+click (⌘-click on macOS), as in tty7; a plain click selects. */
const MOD = mac ? '⌘' : 'Ctrl';
const armed = (e: MouseEvent) => (mac ? e.metaKey : e.ctrlKey);
/** Linux has a primary selection: what's selected pastes with a middle click (D35). */
const PRIMARY = /Linux/.test(navigator.platform);

/** A buffer line as text, and the cell column each character starts at (wide characters
 * take two cells but one character). */
function lineText(line: IBufferLine, cols: number): { text: string; col: number[] } {
  let text = '';
  const col: number[] = [];
  for (let x = 0; x < cols; x++) {
    const cell = line.getCell(x);
    if (!cell || cell.getWidth() === 0) continue;
    const ch = cell.getChars() || ' ';
    for (let i = 0; i < ch.length; i++) col.push(x);
    text += ch;
  }
  col.push(cols);
  return { text, col };
}

let nextView = 1;

export class Pane {
  readonly kind = 'term';
  readonly view = nextView++;
  /** The daemon's pane id, once open. */
  pane = 0;
  title = '';
  exited = false;
  reattached = false;
  /** The SSH host alias of a remote shell (M5), else null. */
  host: string | null = null;
  /** Closed on purpose: messages still in flight are ignored. */
  private closed = false;
  private strip: { el: HTMLDivElement; msg: HTMLSpanElement; btn: HTMLButtonElement } | null = null;
  /** The link strip shows: the pane is faded, its cursor still and hidden, and it takes no
   * input until its link is back (D62). */
  private down = false;
  /** After an exit put this shell on screen in place of another one: until then, a lone
   * Ctrl+D is held back and a notice says why (D63). */
  private eofGuard = 0;
  private note: { el: HTMLDivElement; timer: number } | null = null;
  renderer = 'dom';
  readonly el: HTMLDivElement;
  /** The terminal's box: painted in its colours, so its margin matches when they differ from the window's. */
  private readonly xhost: HTMLDivElement;
  readonly term: Terminal;
  private readonly fit = new FitAddon();
  private readonly search = new SearchAddon({ highlightLimit: 2000 });
  private find: { el: HTMLDivElement; input: HTMLInputElement; count: HTMLSpanElement } | null = null;
  private hint: HTMLDivElement | null = null;
  /** Each prompt the shell drew (OSC 133 A, tty7's shell integration; D36), oldest first,
   * and the exit code of the command run at it once it finished (D). */
  private prompts: { marker: IMarker; exit?: number; mark?: IDecoration }[] = [];
  /** The page side of the daemon's event stream. A new link needs a new one: each Rust-side
   * Channel numbers its messages from 0, and the page's Channel waits for the next number
   * after the old stream, so reusing it shows nothing after a reattach. */
  private chan = this.newChannel();
  private fitTimer = 0;
  private sizeWatch: ResizeObserver;
  private opened = false;
  private markOpen!: () => void;
  /** Resolves once the pane is attached and taking input. */
  readonly ready = new Promise<void>((r) => (this.markOpen = r));
  /** The last few hundred events (messages, scrolls, resizes, wheel, pointer) with where
   * the view was after each, for the bench's probe and Ctrl+Shift+F12 diagnostics. */
  trace: string[] = [];
  /** Every output chunk also goes here (bench mode watches for markers). */
  onOutput: ((bytes: Uint8Array) => void) | null = null;
  /** Sees every chunk of output as it arrives (bench mode), or stops with null. */
  watchOutput(fn: ((bytes: Uint8Array) => void) | null) {
    this.onOutput = fn;
  }

  constructor(private readonly hooks: PaneHooks, fontSize: number) {
    this.el = document.createElement('div');
    this.el.className = 'pane';
    const host = document.createElement('div');
    host.className = 'xterm-host';
    this.xhost = host;
    host.style.background = theme().background;
    this.el.append(host);
    this.term = new Terminal({
      allowProposedApi: true,
      cursorBlink: prefs.cursorBlink,
      cursorStyle: prefs.cursorStyle,
      fontFamily: fontFamily(),
      fontSize,
      lineHeight: prefs.lineHeight,
      scrollback: 10000,
      theme: theme(),
      minimumContrastRatio: MIN_CONTRAST,
      // OSC 8 hyperlinks (ls --hyperlink, gcc, delta): open as the plain ones do.
      linkHandler: {
        activate: (e, text) => this.openLink(e, text),
        hover: (e, text) => this.showHint(e, text),
        leave: () => this.hideHint(),
        allowNonHttpProtocols: true,
      },
    });
    this.term.loadAddon(this.fit);
    this.term.loadAddon(this.search);
    this.term.loadAddon(
      new WebLinksAddon((e, uri) => this.openLink(e, uri), {
        hover: (e, text) => this.showHint(e, text),
        leave: () => this.hideHint(),
      }),
    );
    this.term.registerLinkProvider({ provideLinks: (y, done) => void this.pathLinks(y).then(done, () => done(undefined)) });
    if (PRIMARY) this.primarySelection();
    this.term.parser.registerOscHandler(133, (data) => this.promptMark(data));
    this.search.onDidChangeResults(({ resultIndex, resultCount }) => {
      if (!this.find) return;
      this.find.count.textContent = !resultCount ? 'No results' : resultIndex < 0 ? `${resultCount}+` : `${resultIndex + 1} of ${resultCount}`;
    });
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

    this.term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true;
      if (this.hooks.key(e, this)) return false;
      // Shift+Return sends ESC Return, which Claude Code and other agents read as a newline in
      // their input (what their /terminal-setup binds); xterm would send a plain Return.
      if (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing) {
        e.preventDefault(); // No keypress, so xterm doesn't send its Return as well.
        this.send('\x1b\r');
        return false;
      }
      return true;
    });
    this.term.textarea?.addEventListener('focus', () => this.hooks.focus(this));
    this.term.onData((data) => this.send(data));
    this.term.onBinary((s) => {
      if (!this.exited && !this.down) invoke('term_input_bytes', { view: this.view, bytes: Array.from(s, (c) => c.charCodeAt(0) & 0xff) }).catch(() => {});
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
    // Shrinking refits at once: waiting would leave the last row or column cut off for as
    // long as the drag goes on. Growing waits for the drag to pause.
    this.sizeWatch = new ResizeObserver(() => {
      clearTimeout(this.fitTimer);
      const d = this.proposed();
      if (d && (d.rows < this.term.rows || d.cols < this.term.cols)) this.refit();
      else this.fitTimer = window.setTimeout(() => this.refit(), 30);
    });
    this.sizeWatch.observe(this.el);

  }

  private newChannel() {
    return newChannel((buf) => this.message(buf));
  }

  /** Attach to `pane`, or spawn a shell in `cwd`, or in `cwdOf`'s directory, if given;
   * with `command`, the shell runs that line first (an agent session, D38). Call once the
   * element is laid out, so the first size is the real one. */
  async open(pane?: number, cwdOf?: number, cwd?: string, command?: string, host?: string) {
    this.refit();
    const r = await invoke<{ pane: number; reattached: boolean; host: string | null }>('term_open', {
      view: this.view,
      pane: pane ?? null,
      cwd: cwd ?? null,
      cwdOf: cwdOf ?? null,
      command: command ?? null,
      host: host ?? null,
      cols: this.term.cols,
      rows: this.term.rows,
      onEvent: this.chan,
    });
    this.pane = r.pane;
    this.reattached = r.reattached;
    this.host = r.host ?? null;
    this.opened = true;
    this.markOpen();
    // A size change between the fit above and now hasn't reached the daemon yet.
    invoke('term_resize', { view: this.view, cols: this.term.cols, rows: this.term.rows }).catch(() => {});
  }

  /** Attach again to the same shell over a new link (a remote pane after its link dropped). */
  async reopen() {
    this.chan = this.newChannel();
    await this.open(this.pane);
  }

  /** Show the link strip over the pane (connecting / reconnecting n / disconnected), with an
   * optional button; null hides it. */
  setStrip(text: string | null, down = false, button?: { label: string; run: () => void }) {
    this.setDown(text !== null);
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

  /** While the link is down (connecting, reconnecting, disconnected): fade the terminal, stop
   * its cursor blinking and hide it, and take no keys; all of it back when the link is. */
  private setDown(down: boolean) {
    if (this.down === down) return;
    this.down = down;
    this.el.classList.toggle('linkdown', down);
    const o = this.term.options;
    o.cursorBlink = !down && prefs.cursorBlink;
    o.cursorInactiveStyle = down ? 'none' : 'outline';
    o.disableStdin = down;
    // Out of the terminal, so its cursor draws as inactive (none). Layout keys still work:
    // the page's own key handler takes them when no terminal has focus.
    if (down && this.el.contains(document.activeElement)) {
      this.refocus = true;
      this.term.blur();
    } else if (!down && this.refocus) {
      this.refocus = false;
      if (!document.activeElement || document.activeElement === document.body) this.term.focus();
    }
  }
  private refocus = false;

  /** A short notice over the pane's bottom edge, gone after `ms`. */
  notice(text: string, ms = 4000) {
    if (!this.note) {
      const el = document.createElement('div');
      el.className = 'notice';
      el.setAttribute('role', 'status');
      this.el.append(el);
      this.note = { el, timer: 0 };
    }
    const n = this.note;
    clearTimeout(n.timer);
    n.el.textContent = text;
    n.el.hidden = false;
    n.timer = window.setTimeout(() => (n.el.hidden = true), ms);
  }

  /** This shell came on screen because the one in its place exited (`why` says which): hold
   * back a lone Ctrl+D for `ms`, the key that ended the other one, so a second press (or one
   * still on its way) doesn't end this one too (D63). */
  guardEof(why: string, ms = 5000) {
    this.eofGuard = performance.now() + ms;
    this.notice(why, ms);
  }

  private message(buf: ArrayBuffer) {
    if (this.closed) return;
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
      case 5:
        // The link ended without an exit: for a remote shell, its host went away (D60); in a
        // browser, the page's link to this computer's shells dropped.
        if (!this.exited && (isRemote(this.pane) || !IN_APP)) {
          this.opened = false;
          this.hooks.lost?.(this, new TextDecoder().decode(u8.subarray(1)));
        }
        break;
      case 6:
        // Another window of this app, or another computer on the same daemon, attached to
        // this shell and took it over; this view no longer drives it (D97).
        if (!this.exited) {
          this.opened = false;
          this.hooks.takenOver?.(this);
        }
        break;
      case 7: {
        // A program copied text (OSC 52), maybe on another machine: it goes on this one's
        // clipboard. A browser allows that only while its page has focus, some only on a click.
        const text = new TextDecoder().decode(u8.subarray(1));
        invoke('term_clipboard_set', { text })
          .catch(() => navigator.clipboard.writeText(text))
          .catch(() => this.notice("A program here copied text, but the browser didn't allow it onto the clipboard."));
        break;
      }
    }
  }

  /** Selecting text puts it on the primary selection; a middle click pastes the primary
   * selection, unless the program asked for the mouse (then Shift+middle-click does). */
  private primarySelection() {
    let timer = 0;
    this.term.onSelectionChange(() => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const text = this.term.getSelection();
        if (text && prefs.copyOnSelect) invoke('term_primary_set', { text }).catch(() => {});
      }, 120);
    });
    const ours = (e: MouseEvent) => e.button === 1 && (this.term.modes.mouseTrackingMode === 'none' || e.shiftKey);
    // Capture, so xterm doesn't also report the press. The webview's own middle-click paste
    // (into xterm's hidden textarea) never runs: it would also reach a program that asked for
    // the mouse, after its mouse report.
    for (const type of ['mousedown', 'mouseup', 'auxclick'] as const)
      this.el.addEventListener(
        type,
        (e) => {
          if (e.button !== 1) return;
          e.preventDefault();
          if (!ours(e)) return;
          e.stopPropagation();
          if (type !== 'mouseup') return;
          this.focus();
          invoke<string>('term_primary_get')
            .then((text) => text && this.term.paste(text))
            .catch((err) => console.error('primary paste failed', err));
        },
        { capture: true },
      );
  }

  // --- Prompts (shell integration) --------------------------------------------------------
  // The daemon's shells say where each prompt starts and how each command ended (OSC 133;
  // the mirror keeps them through redraws, mirror.rs). A finished command gets a mark in the
  // gutter by its prompt, red when it failed; Ctrl+Shift+↑/↓ (⌘↑/↓) jump between prompts.

  private promptMark(data: string): boolean {
    this.prompts = this.prompts.filter((p) => !p.marker.isDisposed);
    if (data === 'A' || data.startsWith('A;')) {
      const marker = this.term.registerMarker(0);
      if (marker) this.prompts.push({ marker });
    } else if (data.startsWith('D')) {
      const code = Number(data.split(';')[1]);
      const p = this.prompts.at(-1);
      if (p && p.exit === undefined && Number.isInteger(code)) {
        p.exit = code;
        p.mark = this.term.registerDecoration({ marker: p.marker, width: 1 });
        p.mark?.onRender((el) => {
          el.classList.add('cmd-mark');
          el.classList.toggle('failed', code !== 0);
        });
      }
    }
    return true;
  }

  /** Scroll to the prompt before (-1) or after (1) the top of the view. */
  jumpPrompt(way: 1 | -1) {
    const top = this.term.buffer.active.viewportY;
    const lines = this.prompts.filter((p) => !p.marker.isDisposed).map((p) => p.marker.line);
    const to = way < 0 ? lines.filter((l) => l < top).at(-1) : lines.find((l) => l > top);
    if (to === undefined) {
      if (way > 0) this.term.scrollToBottom();
      return;
    }
    this.term.scrollToLine(to);
  }

  // --- Links and paths -------------------------------------------------------------------

  /** Paths on buffer line `y` (1-based) that exist, resolved against this shell's folder. */
  private async pathLinks(y: number): Promise<ILink[] | undefined> {
    const line = this.term.buffer.active.getLine(y - 1);
    if (!line || !this.pane) return undefined;
    const { text, col } = lineText(line, this.term.cols);
    const found = pathCandidates(text);
    if (!found.length) return undefined;
    const real = await invoke<(string | null)[]>('term_links', { pane: this.pane, paths: found.map((c) => c.text) });
    const links = found
      .filter((_, i) => real[i])
      .map<ILink>((c) => ({
        text: c.text,
        range: { start: { x: col[c.start] + 1, y }, end: { x: col[c.end - 1] + 1, y } },
        activate: (e) => this.openLink(e, c.text),
        hover: (e) => this.showHint(e, c.text),
        leave: () => this.hideHint(),
        decorations: { underline: true, pointerCursor: true },
      }));
    return links.length ? links : undefined;
  }

  private openLink(e: MouseEvent, target: string) {
    if (!armed(e)) return;
    this.hideHint();
    invoke('term_open_link', { pane: this.pane, target }).catch((err) => console.error('open link failed', err));
  }

  /** "Ctrl+click to open", by the pointer (xterm-hover keeps xterm's mouse handling off it). */
  private showHint(e: MouseEvent, text: string) {
    if (!this.term.element) return;
    if (!this.hint) {
      this.hint = document.createElement('div');
      this.hint.className = 'xterm-hover link-hint';
      this.term.element.append(this.hint);
    }
    this.hint.textContent = `${MOD}+click to open ${text.length > 60 ? text.slice(0, 57) + '…' : text}`;
    this.hint.hidden = false;
    // Below the pointer, or above it where that would run off the pane (a link on the last rows).
    const box = this.term.element.getBoundingClientRect();
    const w = this.hint.offsetWidth, h = this.hint.offsetHeight;
    const x = e.clientX - box.left, y = e.clientY - box.top;
    this.hint.style.left = `${Math.max(0, Math.min(x, box.width - w))}px`;
    this.hint.style.top = `${y + 18 + h <= box.height ? y + 18 : Math.max(0, y - 10 - h)}px`;
  }

  private hideHint() {
    if (this.hint) this.hint.hidden = true;
  }

  // --- Find in scrollback ------------------------------------------------------------------
  // Ctrl+Shift+F (⌘F) opens a bar over the pane. Typing finds the newest match; Enter goes to
  // older ones, Shift+Enter to newer (F3 and Shift+F3 too). Esc closes it.

  openFind() {
    if (!this.find) {
      const el = document.createElement('div');
      el.className = 'find';
      el.innerHTML =
        '<input type="text" placeholder="Find" spellcheck="false" aria-label="Find in terminal">' +
        '<span class="count"></span>' +
        '<button type="button" data-way="older" title="Older (Enter)" aria-label="Older match">↑</button>' +
        '<button type="button" data-way="newer" title="Newer (Shift+Enter)" aria-label="Newer match">↓</button>' +
        '<button type="button" data-way="close" title="Close (Esc)" aria-label="Close">×</button>';
      const input = el.querySelector('input')!;
      const count = el.querySelector<HTMLSpanElement>('.count')!;
      input.addEventListener('input', () => this.findStep(-1, true));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') this.closeFind();
        else if (e.key === 'Enter' || e.key === 'F3') this.findStep(e.shiftKey ? 1 : -1);
        else if (mac && e.metaKey && e.code === 'KeyG') this.findStep(e.shiftKey ? 1 : -1);
        else return;
        e.preventDefault();
        e.stopPropagation();
      });
      el.addEventListener('click', (e) => {
        const way = (e.target as HTMLElement).closest('button')?.dataset.way;
        if (way === 'close') this.closeFind();
        else if (way) this.findStep(way === 'older' ? -1 : 1);
      });
      this.el.append(el);
      this.find = { el, input, count };
    }
    const { el, input } = this.find;
    el.hidden = false;
    const sel = this.term.getSelection();
    if (sel && !sel.includes('\n') && sel.length < 200) input.value = sel;
    input.focus();
    input.select();
    if (input.value) this.findStep(-1, true);
  }

  /** F3 / Shift+F3 from the terminal: the next match if there's a query, else open the bar. */
  findAgain(way: 1 | -1) {
    if (this.find && this.find.input.value) {
      this.find.el.hidden = false;
      this.find.input.focus(); // so Esc closes it
      this.findStep(way);
    } else this.openFind();
  }

  /** Find the query older (-1) or newer (1) than the current match. Typing (`typed`) keeps
   * the match it's on if it still fits, else finds the newest. */
  private findStep(way: 1 | -1, typed = false) {
    if (!this.find) return;
    const q = this.find.input.value;
    if (!q) {
      this.search.clearDecorations();
      this.term.clearSelection();
      this.find.count.textContent = '';
      return;
    }
    const opts: ISearchOptions = { caseSensitive: caseSensitive(q), incremental: typed, decorations: matches() };
    const found = way < 0 ? this.search.findPrevious(q, opts) : this.search.findNext(q, opts);
    if (!found) this.find.count.textContent = 'No results';
  }

  closeFind() {
    if (!this.find || this.find.el.hidden) return false;
    this.find.el.hidden = true;
    this.search.clearDecorations();
    this.term.clearSelection();
    this.focus();
    return true;
  }

  private log(line: string) {
    this.trace.push(line);
    if (this.trace.length > 400) this.trace.splice(0, 100);
  }

  send(data: string) {
    if (this.down) return;
    // Typing anything else first lifts the guard (not escape sequences: xterm sends focus
    // and query replies on its own).
    if (this.eofGuard && !data.startsWith('\x1b')) {
      const held = data === '\x04' && performance.now() < this.eofGuard;
      this.eofGuard = 0;
      if (held) {
        this.notice('Ctrl+D held back: this is another shell. Press it again to end this one.');
        return;
      }
    }
    if (!this.exited && this.opened) invoke('term_input', { view: this.view, data }).catch((e) => console.error(e));
  }

  /** The grid that fits in the host's content box. FitAddon measures the host's border box,
   * which counts the host's padding as room, so a row showed cut off for the last 4px before
   * it was dropped. */
  private proposed(): { cols: number; rows: number } | undefined {
    const host = this.term.element?.parentElement;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cell = (this.term as any)._core?._renderService?.dimensions?.css?.cell;
    if (!host || !cell?.width || !cell?.height) return this.fit.proposeDimensions();
    const s = getComputedStyle(host);
    const x = getComputedStyle(this.term.element!);
    const px = (v: string) => parseFloat(v) || 0;
    const r = host.getBoundingClientRect();
    const bar = this.term.options.scrollback === 0 ? 0 : this.term.options.overviewRuler?.width || 14;
    const h = r.height - px(s.paddingTop) - px(s.paddingBottom) - px(x.paddingTop) - px(x.paddingBottom);
    const w = r.width - px(s.paddingLeft) - px(s.paddingRight) - px(x.paddingLeft) - px(x.paddingRight) - bar;
    return { cols: Math.max(2, Math.floor(w / cell.width)), rows: Math.max(1, Math.floor(h / cell.height)) };
  }

  /** Fit to the element, unless it has no size (not laid out yet). */
  refit() {
    if (!(this.el.clientWidth > 0 && this.el.clientHeight > 0)) return;
    const d = this.proposed();
    if (!d || (d.cols === this.term.cols && d.rows === this.term.rows)) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (this.term as any)._core?._renderService?.clear();
    this.term.resize(d.cols, d.rows);
  }

  setFontSize(px: number) {
    this.term.options.fontSize = px;
    this.refit();
  }

  /** Draw with the current settings (setPrefs) and `fontSize`. */
  configure(fontSize: number) {
    const o = this.term.options;
    o.fontFamily = fontFamily();
    o.fontSize = fontSize;
    o.lineHeight = prefs.lineHeight;
    o.cursorStyle = prefs.cursorStyle;
    o.cursorBlink = prefs.cursorBlink && !this.down;
    o.theme = theme();
    this.xhost.style.background = o.theme.background ?? '';
    this.refit();
  }

  focus() {
    this.term.focus();
  }

  /** Detach (the shell lives on) or, with `kill`, end it. Removes the pane from the page. */
  close(kill: boolean) {
    this.closed = true;
    invoke('term_close', { view: this.view, kill }).catch(() => {});
    // Its element leaving the page fires the observer once more, on a disposed terminal.
    this.sizeWatch.disconnect();
    clearTimeout(this.fitTimer);
    this.term.dispose();
    this.el.remove();
  }
}
