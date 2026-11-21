// The in-app terminal page (M1). Bundled by scripts/build-terminal.mjs into
// desktop/dist/terminal/. Rust side: desktop/src/terminal.rs. In the workbench (the main
// window with --terminal) this page is the whole app.
//
// One layout of split panes, each a terminal or an exhibit (D28: an exhibit pane is the
// viewer showing one exhibit, term/exhibit.ts), beside a sidebar (D29: the viewer's library
// list, ?embed=list) that lists every shell and every exhibit. There are no tabs: clicking a
// shell in the sidebar shows it in the terminal pane last used, and the shell that was there
// keeps running and stays listed; clicking an exhibit shows it in the exhibit pane.
//
// The page owns the layout (TTY7-ARCH §3). It's saved in localStorage as a split tree of
// daemon pane ids and exhibit ids; on open, shells still alive are reattached where they
// were. Ctrl+Shift+W ends a pane's shell; closing the window only detaches.
import { invoke } from '@tauri-apps/api/core';
import { Pane, DEFAULT_FONT_SIZE } from './term/pane.js';
import { binding, type Action } from './term/keys.js';
import { clampRatio, leaf, leaves, mapLeaves, neighbor, parse, remove, replace, splitAt, type Dir, type Node, type Rect, type Saved as SavedLeaf } from './term/layout.js';
import { runBench } from './term/bench.js';
import { ExhibitPane, viewer, type KeyLike } from './term/exhibit.js';

type Leaf = Pane | ExhibitPane;

interface Layout {
  root: Node<Leaf>;
  active: Leaf;
  zoomed: boolean;
  /** Ctrl+Shift+E hid the exhibit panes; they come back where they were. */
  exhibitsHidden: boolean;
}

interface Live {
  pane: number;
  title: string;
  cwd?: string | null;
}

// Keyed by session dir once known (pane ids are per daemon; a scratch daemon mustn't
// overwrite the real layout).
let layoutKey = 'arteffect.terminal.layout.v1';
// The exhibits' share when the workbench first opens (exhibits left, most of the width).
const FIRST_EXHIBIT_RATIO = 0.65;
const FONT_KEY = 'arteffect.terminal.fontSize';
const SIDEBAR_KEY = 'arteffect.terminal.sidebar';
const addMenu = document.getElementById('add-menu')!;
const panesEl = document.getElementById('panes')!;
const sidebar = document.getElementById('sidebar') as HTMLIFrameElement;

declare global {
  interface Window {
    arteffectOpenExhibit?: (id: string) => void;
    showError?: (msg: string) => void;
  }
}
// Called from Rust: open an exhibit (a notification, a second launch); the viewer failed.
window.arteffectOpenExhibit = (id) => openExhibit(id);
window.showError = (msg) => {
  for (const p of leaves(L.root)) if (p.kind === 'exhibit') p.fail(`Couldn't start the viewer: ${msg}`);
};
let fontSize = loadNumber(FONT_KEY) ?? DEFAULT_FONT_SIZE;
/** Every live shell in the daemon, in the order it lists them (the sidebar's order). */
let live: Live[] = [];
/** The terminal pane last focused: where a shell clicked in the sidebar shows. */
let lastTerm: Pane | null = null;

// Measure the grid with the real font: if it arrives after a terminal opens, the cell size
// is wrong until the next resize. Local fonts load fast; don't wait long for a missing one.
await Promise.race([document.fonts.load(`${fontSize}px Hack`), new Promise((r) => setTimeout(r, 500))]).catch(() => {});

const hooks = {
  key: (e: KeyboardEvent) => {
    const a = binding(e);
    if (!a) return false;
    e.preventDefault();
    run(a);
    return true;
  },
  focus: (p: Leaf) => {
    if (p.kind === 'term') lastTerm = p;
    if (L.active === p || !leaves(L.root).includes(p)) return;
    L.active = p;
    markActive();
    save();
    tellSidebar();
  },
  title: (p: Leaf) => {
    if (p.kind === 'exhibit') save();
    tellSidebar();
  },
  exit: (p: Pane) => closePane(p, false),
};
// Exhibit panes and the sidebar pass on the layout keys pressed in them.
const runKey = (e: KeyLike) => {
  const a = binding(e);
  if (a) run(a);
};
const exhibitHooks = { focus: hooks.focus, title: hooks.title, key: runKey, close: (p: ExhibitPane) => closePane(p, false) };

// The layout; main() fills it before anything else uses it.
const L: Layout = { root: null!, active: null!, zoomed: false, exhibitsHidden: false };

// Keys pressed while no terminal has focus.
window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement)?.closest?.('.xterm')) return; // the pane's own handler runs
  hooks.key(e);
});

// --- The + menu --------------------------------------------------------------------------

function openMenu(x: number, y: number) {
  addMenu.hidden = false;
  addMenu.style.left = `${Math.max(4, Math.min(x, innerWidth - addMenu.offsetWidth - 4))}px`;
  addMenu.style.top = `${Math.max(4, Math.min(y, innerHeight - addMenu.offsetHeight - 4))}px`;
}
addMenu.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-add]');
  if (!b) return;
  addMenu.hidden = true;
  const [what, where] = b.dataset.add!.split(':');
  if (what === 'new') return newTerminal();
  if (what === 'swap') return swap();
  if (what === 'toggle') return toggleExhibits();
  if (what === 'sidebar') return toggleSidebar();
  if (what === 'close') return closePane(L.active, true);
  const dir: Dir = where === 'right' || where === 'left' ? 'row' : 'column';
  const before = where === 'left' || where === 'up';
  if (what === 'term') split(dir, before);
  else splitExhibit(dir, before);
});
document.addEventListener('click', () => (addMenu.hidden = true));
window.addEventListener('blur', () => (addMenu.hidden = true));

// --- The sidebar -------------------------------------------------------------------------

let sidebarOrigin = '';
let sidebarTimer = 0;
/** Tell the sidebar what shells there are, which show and which is active, and the exhibit shown. */
function tellSidebar() {
  clearTimeout(sidebarTimer);
  sidebarTimer = window.setTimeout(() => {
    if (!sidebarOrigin || !sidebar.contentWindow) return;
    const shown = new Map(terms().map((p) => [p.pane, p]));
    const items = live.map((l) => {
      const p = shown.get(l.pane);
      return { pane: l.pane, title: p?.title || l.title, cwd: l.cwd ?? null, shown: !!p, active: !!p && p === L.active };
    });
    const ex = L.active.kind === 'exhibit' ? L.active : exhibits()[0];
    sidebar.contentWindow.postMessage({ arteffectHost: 1, type: 'terminals', items, exhibit: ex && !L.exhibitsHidden ? ex.exhibit : null }, sidebarOrigin);
  }, 30);
}

window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.arteffectEmbed !== 1 || e.origin !== sidebarOrigin || e.source !== sidebar.contentWindow) return;
  if (m.type === 'ready') tellSidebar();
  else if (m.type === 'terminal') void showTerminal(Number(m.pane));
  else if (m.type === 'open' && typeof m.id === 'string') openExhibit(m.id);
  else if (m.type === 'menu') openMenu(Number(m.x) || 0, Number(m.y) || 0);
  else if (m.type === 'key') runKey({ key: String(m.key), code: String(m.code), ctrlKey: !!m.ctrlKey, shiftKey: !!m.shiftKey, altKey: !!m.altKey, metaKey: !!m.metaKey });
});

function toggleSidebar(on = document.body.classList.contains('no-sidebar')) {
  document.body.classList.toggle('no-sidebar', !on);
  try {
    localStorage.setItem(SIDEBAR_KEY, on ? '1' : '0');
  } catch {}
}

/** The daemon's shells, for the sidebar. Polled: titles change and shells end on their own. */
async function refreshLive() {
  try {
    const r = await invoke<{ panes: Live[] }>('term_panes');
    live = r.panes;
  } catch {}
  tellSidebar();
}

// --- Rendering -------------------------------------------------------------------------

const terms = () => leaves(L.root).filter((p): p is Pane => p.kind === 'term');
const exhibits = () => leaves(L.root).filter((p): p is ExhibitPane => p.kind === 'exhibit');
/** The part of the layout on screen: without the exhibit panes while they're hidden. */
const shownTree = () => (L.exhibitsHidden ? mapLeaves(L.root, (p) => (p.kind === 'exhibit' ? null : p)) : L.root) ?? L.root;
const shown = () => leaves(shownTree());
/** The terminal to act on: the active pane, or the one last used. */
const termNow = () => (L.active.kind === 'term' ? L.active : lastTerm && terms().includes(lastTerm) ? lastTerm : terms()[0]);

function render() {
  panesEl.replaceChildren(build(L.zoomed ? leaf(L.active) : shownTree()));
  markActive();
  tellSidebar();
}

function build(n: Node<Leaf>): HTMLElement {
  if (n.kind === 'leaf') {
    n.pane.el.style.flex = '';
    return n.pane.el;
  }
  const box = document.createElement('div');
  box.className = `split ${n.dir}`;
  const a = build(n.a);
  const b = build(n.b);
  const size = () => {
    a.style.flex = `${n.ratio} 1 0`;
    b.style.flex = `${1 - n.ratio} 1 0`;
  };
  size();
  const divider = document.createElement('div');
  divider.className = 'divider';
  divider.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    divider.setPointerCapture(e.pointerId);
    document.body.classList.add('dragging'); // exhibit frames mustn't swallow the moves
    const move = (m: PointerEvent) => {
      const r = box.getBoundingClientRect();
      n.ratio = clampRatio(n.dir === 'row' ? (m.clientX - r.left) / r.width : (m.clientY - r.top) / r.height);
      size();
    };
    const up = () => {
      divider.removeEventListener('pointermove', move);
      divider.removeEventListener('pointerup', up);
      document.body.classList.remove('dragging');
      save();
      L.active.focus();
    };
    divider.addEventListener('pointermove', move);
    divider.addEventListener('pointerup', up);
  });
  box.append(a, divider, b);
  return box;
}

function markActive() {
  const all = shown();
  for (const p of all) p.el.classList.toggle('active', all.length > 1 && p === L.active && !L.zoomed);
}

// --- Panes -------------------------------------------------------------------------------

async function openPane(p: Pane, pane?: number, cwdOf?: number) {
  try {
    await p.open(pane, cwdOf);
  } catch (e) {
    if (pane !== undefined) {
      // A saved pane that can't be reattached any more: drop it quietly.
      console.warn(`pane ${pane}:`, e);
      closePane(p, false);
      return;
    }
    p.term.write(`\x1b[31mCouldn't open a terminal session:\x1b[0m\r\n${String(e).replace(/\n/g, '\r\n')}\r\n`);
    return;
  }
  save();
  void refreshLive();
}

/** Put `p` beside the active pane: after it (right, below) or `before` it (left, above). */
function place(p: Leaf, dir: Dir, before: boolean, ratio = 0.5) {
  L.root = splitAt(L.root, L.active, dir, p, before, ratio);
  L.active = p;
  L.zoomed = false;
  render();
  p.focus();
  save();
}

/** Show `p` where `old` was; `old`'s shell keeps running (it stays in the sidebar). */
function swapIn(old: Leaf, p: Leaf) {
  L.root = replace(L.root, old, p);
  if (L.active === old) L.active = p;
  if (old.kind === 'term') old.close(false);
  else old.close();
  L.zoomed = false;
  render();
  p.focus();
}

/** Swap the layout's two halves (exhibits left ⇄ right of the terminals), sizes going with them. */
function swap() {
  if (L.root.kind === 'leaf') return;
  L.root = { ...L.root, a: L.root.b, b: L.root.a, ratio: 1 - L.root.ratio };
  L.zoomed = false;
  render();
  L.active.focus();
  save();
}

function split(dir: Dir, before = false) {
  const from = termNow()?.pane || undefined;
  const p = new Pane(hooks, fontSize);
  place(p, dir, before);
  requestAnimationFrame(() => void openPane(p, undefined, from));
}

/** Ctrl+Shift+T: a new shell in the terminal pane (the old one keeps running), or beside. */
function newTerminal() {
  const at = termNow();
  const p = new Pane(hooks, fontSize);
  if (at) swapIn(at, p);
  else place(p, 'row', false, FIRST_EXHIBIT_RATIO);
  requestAnimationFrame(() => void openPane(p, undefined, at?.pane || undefined));
}

/** Show a shell (from the sidebar, or moving through them by key): focus it if it's on
 * screen, otherwise put it in the terminal pane last used, or beside the exhibits. */
async function showTerminal(id: number) {
  const on = terms().find((p) => p.pane === id);
  if (on) {
    if (L.zoomed && L.active !== on) {
      L.zoomed = false;
      render();
    }
    on.focus();
    return;
  }
  const p = new Pane(hooks, fontSize);
  p.pane = id;
  p.title = live.find((l) => l.pane === id)?.title ?? '';
  const at = termNow();
  if (at) swapIn(at, p);
  else place(p, 'row', false, FIRST_EXHIBIT_RATIO);
  await new Promise((r) => requestAnimationFrame(r));
  await openPane(p, id);
  save();
}

/** Move the active terminal pane through the shells, in the sidebar's order. */
function cycleTerminal(delta: number | null, index?: number) {
  if (!live.length) return;
  const at = termNow();
  const i = at ? live.findIndex((l) => l.pane === at.pane) : -1;
  const to = delta === null ? (index === 8 ? live.length - 1 : index!) : (i + delta + live.length) % live.length;
  if (live[to]) void showTerminal(live[to].pane);
}

/** Ctrl+Shift+E, like tty7's side panel: hide the exhibit panes, or bring them back where
 * they were; with none, open one on the left. */
function toggleExhibits() {
  const all = leaves(L.root);
  const ex = exhibits();
  if (!ex.length) return void splitExhibit('row', true, null, FIRST_EXHIBIT_RATIO);
  if (!L.exhibitsHidden && ex.length === all.length) return; // nothing would be left to show
  L.exhibitsHidden = !L.exhibitsHidden;
  L.zoomed = false;
  if (L.exhibitsHidden && L.active.kind === 'exhibit') L.active = termNow()!;
  if (!L.exhibitsHidden) L.active = ex[0];
  render();
  L.active.focus();
  save();
}

/** Show the hidden exhibit panes again (before adding or opening one). */
function unhide() {
  if (!L.exhibitsHidden) return;
  L.exhibitsHidden = false;
  render();
}

function splitExhibit(dir: Dir, before = false, id: string | null = null, ratio = 0.5) {
  unhide();
  const p = new ExhibitPane(exhibitHooks, id);
  place(p, dir, before, ratio);
  return p;
}

/** Show an exhibit (the sidebar, a notification, a second launch): in the active exhibit
 * pane, or the first one, or a new one left of the terminals. */
function openExhibit(id: string) {
  const p = L.active.kind === 'exhibit' ? L.active : exhibits()[0];
  if (!p) return void splitExhibit('row', true, id, FIRST_EXHIBIT_RATIO);
  unhide();
  if (L.zoomed && L.active !== p) {
    L.zoomed = false;
    render();
  }
  p.show(id);
  p.focus();
  save();
  tellSidebar();
}

/** Remove a pane; `kill` ends its shell (on purpose), otherwise it exited or is gone. */
function closePane(p: Leaf, kill: boolean) {
  const rest = remove(L.root, p);
  if (!rest) {
    // The last pane: show another running shell in its place, or close the window.
    const other = live.find((l) => l.pane !== (p.kind === 'term' ? p.pane : -1));
    if (p.kind === 'term') p.close(kill);
    else p.close();
    if (other) {
      const q = new Pane(hooks, fontSize);
      L.root = leaf(q);
      L.active = q;
      render();
      void openPane(q, other.pane);
      return;
    }
    save();
    void invoke('term_close_window');
    return;
  }
  if (p.kind === 'term') p.close(kill);
  else p.close();
  L.root = rest;
  if (L.active === p) L.active = leaves(rest)[0];
  L.zoomed = false;
  if (L.exhibitsHidden && !exhibits().length) L.exhibitsHidden = false;
  render();
  L.active.focus();
  save();
  void refreshLive();
}

function rects(): Map<Leaf, Rect> {
  return new Map(shown().map((p) => [p, p.el.getBoundingClientRect()]));
}

function run(a: Action) {
  switch (a.do) {
    case 'newTab':
      return newTerminal();
    case 'closePane':
      return closePane(L.active, true);
    case 'split':
      return split(a.dir);
    case 'exhibit':
      return void splitExhibit(a.dir, a.before);
    case 'toggleExhibits':
      return toggleExhibits();
    case 'sidebar':
      return toggleSidebar();
    case 'tab':
      return cycleTerminal(a.delta);
    case 'tabAt':
      return cycleTerminal(null, a.index);
    case 'focus':
      if (!L.zoomed) neighbor(rects(), L.active, a.way)?.focus();
      return;
    case 'cyclePane': {
      if (L.zoomed) return;
      const all = shown();
      all[(all.indexOf(L.active) + a.delta + all.length) % all.length].focus();
      return;
    }
    case 'maximize':
      if (shown().length < 2) return;
      L.zoomed = !L.zoomed;
      render();
      L.active.focus();
      return;
    case 'copy': {
      const text = L.active.kind === 'term' ? L.active.term.getSelection() : '';
      if (text) navigator.clipboard.writeText(text).catch((e) => console.error('copy failed', e));
      return;
    }
    case 'paste':
      if (L.active.kind === 'term') {
        const p = L.active;
        navigator.clipboard.readText().then((text) => p.term.paste(text)).catch((e) => console.error('paste failed', e));
      }
      return;
    case 'diagnose':
      invoke<string>('term_diagnose', { report: { at: new Date().toISOString(), size: [innerWidth, innerHeight], dpr: devicePixelRatio, panes: edges() } })
        .then((path) => termNow()?.term.write(`\r\n\x1b[2m[diagnostics written to ${path}]\x1b[0m\r\n`))
        .catch((e) => console.error(e));
      return;
    case 'font':
      fontSize = a.delta === null ? DEFAULT_FONT_SIZE : Math.min(40, Math.max(8, fontSize + a.delta));
      try {
        localStorage.setItem(FONT_KEY, String(fontSize));
      } catch {}
      for (const p of terms()) p.setFontSize(fontSize);
      return;
  }
}

// --- Saving and restoring ----------------------------------------------------------------

// The saved shape still has a list of tabs (from before D29); only one is written now.
interface Saved {
  tabs: { root: unknown; active?: number; exhibitsHidden?: boolean }[];
  current?: number;
}

/** What a leaf saves as: its daemon pane id (none until open), or its exhibit. */
const toSaved = (p: Leaf): SavedLeaf | null => (p.kind === 'term' ? p.pane || null : { exhibit: p.exhibit });

function save() {
  // Panes not open yet have no id; leave them out rather than save a hole.
  const root = mapLeaves(L.root, toSaved);
  // `active`: its index among the leaves (a terminal's id isn't known yet when restoring).
  const out: Saved = { tabs: root ? [{ root, active: leaves(L.root).indexOf(L.active), ...(L.exhibitsHidden ? { exhibitsHidden: true } : {}) }] : [], current: 0 };
  try {
    localStorage.setItem(layoutKey, JSON.stringify(out));
  } catch {}
}

function loadSaved(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(layoutKey) ?? 'null');
    if (s && Array.isArray(s.tabs)) return s;
  } catch {}
  return null;
}

function loadNumber(key: string): number | null {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

async function main() {
  try {
    const r = await invoke<{ dir: string; panes: Live[] }>('term_panes');
    live = r.panes;
    layoutKey = `arteffect.terminal.layout.v1:${r.dir}`;
  } catch (e) {
    console.error(e); // No daemon: the new shell below shows the error in its pane.
  }
  const titles = new Map(live.map((l) => [l.pane, l.title]));
  const used = new Set<number>();
  const opening = new Map<Pane, number>();
  const restore = (s: SavedLeaf): Leaf | null => {
    if (typeof s !== 'number') return new ExhibitPane(exhibitHooks, s.exhibit);
    if (!titles.has(s) || used.has(s)) return null;
    used.add(s);
    const p = new Pane(hooks, fontSize);
    p.title = titles.get(s) ?? '';
    p.pane = s; // known already, so a save before it attaches keeps it in the layout
    opening.set(p, s);
    return p;
  };
  const saved = loadSaved();
  // A layout saved with tabs (before D29) comes back as its current tab; the other tabs'
  // shells are still running and listed in the sidebar.
  const s = saved?.tabs[saved.current ?? 0] ?? saved?.tabs[0];
  const tree = s && parse(s.root);
  const root = tree && mapLeaves(tree, restore);
  const v = await viewer();
  if (root) {
    const all = leaves(root);
    L.root = root;
    L.active = all[s.active ?? 0] ?? all[0];
    if (s.exhibitsHidden && all.some((p) => p.kind === 'term')) {
      L.exhibitsHidden = true;
      if (L.active.kind === 'exhibit') L.active = termNow()!;
    }
    render();
    L.active.focus();
    // Laid out first, so each pane opens at its real size.
    await new Promise((r) => requestAnimationFrame(r));
    await Promise.all([...opening].map(([p, id]) => openPane(p, id)));
  } else {
    // Nothing saved (or nothing of it left): a running shell if there is one, else a new one.
    const p = new Pane(hooks, fontSize);
    L.root = leaf(p);
    L.active = p;
    render();
    p.focus();
    if (v.workbench) splitExhibit('row', true, null, FIRST_EXHIBIT_RATIO);
    requestAnimationFrame(() => void openPane(p, live[0]?.pane));
  }
  if (v.open) openExhibit(v.open);
  if (v.url) {
    const url = v.url.replace('embed=1', 'embed=list');
    sidebarOrigin = new URL(url).origin;
    sidebar.src = url;
    let hidden = false;
    try {
      hidden = localStorage.getItem(SIDEBAR_KEY) === '0';
    } catch {}
    toggleSidebar(!hidden);
  } else {
    document.body.classList.add('no-sidebar');
  }
  setInterval(() => void refreshLive(), 2000);
  const bench = await invoke<{ file: string; rounds: number; split: boolean; hold: number } | null>('term_bench_config');
  const p = termNow();
  if (bench && p) {
    if (bench.split) {
      await p.ready;
      await new Promise((r) => setTimeout(r, 800));
      split('row');
      await termNow()!.ready;
      await new Promise((r) => setTimeout(r, 1500 + bench.hold)); // hold: time for a screenshot
    } else if (bench.hold) {
      await new Promise((r) => setTimeout(r, bench.hold));
    }
    await p.ready;
    const layout = () => ({
      layout: mapLeaves(L.root, (x) => (x.kind === 'term' ? `${x.pane}${x.reattached ? '' : ' (new)'}${x.exited ? ' (exited)' : ''}` : `exhibit ${x.exhibit} "${x.title}" ${Math.round(x.el.getBoundingClientRect().width)}px`)),
      live: live.map((l) => l.pane),
      sidebar: { src: sidebar.src, width: Math.round(sidebar.getBoundingClientRect().width) },
      ...(bench.split ? { edges: edges() } : {}),
    });
    runBench(p, bench, layout).catch((e) => invoke('term_bench_report', { report: { error: String(e) } }));
  }
}

/** Per pane: whether it shows its end, and the scrollbars xterm drew and whether they show
 * (smoke tests of the chrome). */
function edges() {
  return terms().map((p) => ({
    pane: p.pane,
    atBottom: p.term.buffer.active.viewportY === p.term.buffer.active.baseY,
    viewportY: p.term.buffer.active.viewportY,
    baseY: p.term.buffer.active.baseY,
    focused: p === L.active,
    paneClass: p.el.className,
    hovered: p.el.matches(':hover'),
    trace: [...p.trace, `report @${Math.round(performance.now())}`],
    bars: [...p.el.querySelectorAll<HTMLElement>('.scrollbar, .xterm-viewport')].map((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const slider = el.querySelector<HTMLElement>('.slider');
      return { el: `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`, nativeBar: el.offsetWidth - el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight, opacity: cs.opacity, display: cs.display, visibility: cs.visibility, x: [r.left, r.right], h: r.height, slider: slider && { h: slider.getBoundingClientRect().height, bg: getComputedStyle(slider).backgroundColor }, overflowY: cs.overflowY };
    }),
  }));
}

main();
