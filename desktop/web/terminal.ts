// The in-app terminal page (M1): tabs of split panes. Bundled by scripts/build-terminal.mjs
// into desktop/dist/terminal/. Rust side: desktop/src/terminal.rs.
//
// A pane is a terminal or an exhibit (D28: an exhibit pane is the viewer showing one
// exhibit, term/exhibit.ts), split and arranged the same way. In the workbench (the main
// window with --terminal) this page is the whole app.
//
// The page owns the layout (TTY7-ARCH §3). It's saved in localStorage as split trees of
// daemon pane ids and exhibit ids; on open, panes still alive are reattached where they were,
// and live panes the layout doesn't know get a tab each, so no shell is ever unreachable.
// Ctrl+Shift+W ends a pane's shell; closing the window only detaches.
import { invoke } from '@tauri-apps/api/core';
import { Pane, DEFAULT_FONT_SIZE } from './term/pane.js';
import { binding, type Action } from './term/keys.js';
import { clampRatio, leaf, leaves, mapLeaves, neighbor, parse, remove, splitAt, type Dir, type Node, type Rect, type Saved as SavedLeaf } from './term/layout.js';
import { runBench } from './term/bench.js';
import { ExhibitPane, viewer, type KeyLike } from './term/exhibit.js';

type Leaf = Pane | ExhibitPane;

interface Tab {
  root: Node<Leaf>;
  active: Leaf;
  zoomed: boolean;
  /** Ctrl+Shift+E hid this tab's exhibit panes; they come back where they were. */
  exhibitsHidden: boolean;
  body: HTMLDivElement;
  button: HTMLDivElement;
}

// Keyed by session dir once known (pane ids are per daemon; a scratch daemon mustn't
// overwrite the real layout).
let layoutKey = 'arteffect.terminal.layout.v1';
// The exhibits' share when the workbench first opens (exhibits left, most of the width).
const FIRST_EXHIBIT_RATIO = 0.65;
const FONT_KEY = 'arteffect.terminal.fontSize';
const tabBar = document.getElementById('tabs')!;
const newTabButton = document.getElementById('new-tab')!;
const addMenu = document.getElementById('add-menu')!;
const panesEl = document.getElementById('panes')!;

const tabs: Tab[] = [];
declare global {
  interface Window {
    arteffectOpenExhibit?: (id: string) => void;
    showError?: (msg: string) => void;
  }
}
// Called from Rust: open an exhibit (a notification, a second launch); the viewer failed.
window.arteffectOpenExhibit = (id) => openExhibit(id);
window.showError = (msg) => {
  for (const p of allLeaves()) if (p.kind === 'exhibit') p.fail(`Couldn't start the viewer: ${msg}`);
};
let current: Tab | null = null;
let fontSize = loadNumber(FONT_KEY) ?? DEFAULT_FONT_SIZE;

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
    const t = tabOf(p);
    if (!t || t.active === p) return;
    t.active = p;
    markActive(t);
    save();
  },
  title: (p: Leaf) => {
    const t = tabOf(p);
    if (t) label(t);
    if (p.kind === 'exhibit') save();
  },
  exit: (p: Pane) => closePane(p, false),
};
// Exhibit panes pass on the layout keys pressed in them.
const exhibitHooks = {
  focus: hooks.focus,
  title: hooks.title,
  key: (e: KeyLike) => {
    const a = binding(e);
    if (a) run(a);
  },
};

// Keys pressed while no terminal has focus (after clicking the tab bar, say).
window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement)?.closest?.('.xterm')) return; // the pane's own handler runs
  hooks.key(e);
});
newTabButton.addEventListener('click', (e) => {
  e.stopPropagation();
  addMenu.style.left = `${Math.min(newTabButton.getBoundingClientRect().left, innerWidth - 240)}px`;
  addMenu.hidden = !addMenu.hidden;
});
addMenu.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-add]');
  if (!b) return;
  addMenu.hidden = true;
  const [what, where] = b.dataset.add!.split(':');
  if (what === 'tab') return newTab();
  if (what === 'exhibit-tab') return newExhibitTab();
  if (what === 'swap') return swap();
  if (what === 'toggle') return toggleExhibits();
  const dir: Dir = where === 'right' || where === 'left' ? 'row' : 'column';
  const before = where === 'left' || where === 'up';
  if (what === 'term') split(dir, before);
  else splitExhibit(dir, before);
});
document.addEventListener('click', () => (addMenu.hidden = true));

function tabOf(p: Leaf): Tab | undefined {
  return tabs.find((t) => leaves(t.root).includes(p));
}
const allLeaves = () => tabs.flatMap((t) => leaves(t.root));
/** The part of a tab on screen: without its exhibit panes while they're hidden. */
const shownTree = (t: Tab) => (t.exhibitsHidden ? mapLeaves(t.root, (p) => (p.kind === 'exhibit' ? null : p)) : t.root) ?? t.root;
const shown = (t: Tab) => leaves(shownTree(t));
/** The terminal a tab last had active (for copy, paste, the cwd of a new shell). */
const termOf = (t: Tab | null) => (t ? (t.active.kind === 'term' ? t.active : leaves(t.root).find((p): p is Pane => p.kind === 'term')) : undefined);

// --- Rendering -------------------------------------------------------------------------

function render(t: Tab) {
  const tree = t.zoomed ? leaf(t.active) : shownTree(t);
  t.body.replaceChildren(build(t, tree));
  markActive(t);
}

function build(t: Tab, n: Node<Leaf>): HTMLElement {
  if (n.kind === 'leaf') {
    n.pane.el.style.flex = '';
    return n.pane.el;
  }
  const box = document.createElement('div');
  box.className = `split ${n.dir}`;
  const a = build(t, n.a);
  const b = build(t, n.b);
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
      t.active.focus();
    };
    divider.addEventListener('pointermove', move);
    divider.addEventListener('pointerup', up);
  });
  box.append(a, divider, b);
  return box;
}

function markActive(t: Tab) {
  const many = shown(t).length > 1;
  for (const p of shown(t)) p.el.classList.toggle('active', many && p === t.active && !t.zoomed);
  label(t);
}

function label(t: Tab) {
  const n = shown(t).length;
  const a = t.active;
  const text = a.title || (a.kind === 'term' ? 'shell' : 'exhibit');
  t.button.querySelector('.title')!.textContent = n > 1 ? `${text} (${n})` : text;
  const what = a.kind === 'term' ? `pane ${a.pane || '…'} · ${a.renderer}` : `exhibit ${a.exhibit ?? '(choosing)'}`;
  t.button.title = `${text} · ${what}${t.zoomed ? ' · maximized' : ''}`;
}

function show(t: Tab) {
  current = t;
  for (const x of tabs) {
    x.body.classList.toggle('current', x === t);
    x.button.classList.toggle('current', x === t);
  }
  t.active.focus();
  save();
}

// --- Tabs and panes ----------------------------------------------------------------------

function makeTab(root: Node<Leaf>, active: Leaf): Tab {
  const body = document.createElement('div');
  body.className = 'tab-body';
  const button = document.createElement('div');
  button.className = 'tab';
  button.draggable = true;
  button.innerHTML = '<span class="title"></span><button class="close" title="Close tab (ends its shells)">×</button>';
  const t: Tab = { root, active, zoomed: false, exhibitsHidden: false, body, button };
  button.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault(); // no autoscroll on middle click
  });
  button.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.close')) closeTab(t);
    else show(t);
  });
  button.addEventListener('auxclick', (e) => {
    if (e.button === 1) closeTab(t);
  });
  // Reorder by dragging tabs.
  button.addEventListener('dragstart', (e) => e.dataTransfer?.setData('text/x-arteffect-tab', String(tabs.indexOf(t))));
  button.addEventListener('dragover', (e) => e.preventDefault());
  button.addEventListener('drop', (e) => {
    e.preventDefault();
    const from = Number(e.dataTransfer?.getData('text/x-arteffect-tab'));
    const to = tabs.indexOf(t);
    if (!Number.isInteger(from) || from === to || !tabs[from]) return;
    const [moved] = tabs.splice(from, 1);
    tabs.splice(to, 0, moved);
    tabBar.replaceChildren(...tabs.map((x) => x.button), newTabButton);
    save();
  });
  tabs.push(t);
  tabBar.insertBefore(button, newTabButton);
  panesEl.append(body);
  render(t);
  return t;
}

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
  const t = tabOf(p);
  if (t) label(t);
  save();
}

function newTab() {
  const from = termOf(current)?.pane || undefined;
  const p = new Pane(hooks, fontSize);
  const t = makeTab(leaf(p), p);
  show(t);
  // Open after layout so the first size is the real one.
  requestAnimationFrame(() => void openPane(p, undefined, from));
  return t;
}

function newExhibitTab(id: string | null = null) {
  const p = new ExhibitPane(exhibitHooks, id);
  show(makeTab(leaf(p), p));
  return p;
}

/** Put `p` beside the active pane of the current tab (or in a new tab when there's none). */
function place(p: Leaf, dir: Dir, before: boolean, ratio = 0.5) {
  const t = current;
  if (!t) {
    show(makeTab(leaf(p), p));
    return;
  }
  t.root = splitAt(t.root, t.active, dir, p, before, ratio);
  t.active = p;
  t.zoomed = false;
  render(t);
  p.focus();
  save();
}

/** Swap the tab's two halves (exhibits left ⇄ right of the terminals), sizes going with them. */
function swap() {
  const t = current;
  if (!t || t.root.kind === 'leaf') return;
  t.root = { ...t.root, a: t.root.b, b: t.root.a, ratio: 1 - t.root.ratio };
  t.zoomed = false;
  render(t);
  t.active.focus();
  save();
}

function split(dir: Dir, before = false) {
  const from = termOf(current)?.pane || undefined;
  const p = new Pane(hooks, fontSize);
  place(p, dir, before);
  requestAnimationFrame(() => void openPane(p, undefined, from));
}

/** Ctrl+Shift+E, like tty7's side panel: hide this tab's exhibit panes, or bring them back
 * where they were; with none, open one on the left. */
function toggleExhibits() {
  const t = current;
  if (!t) return;
  const all = leaves(t.root);
  const ex = all.filter((p): p is ExhibitPane => p.kind === 'exhibit');
  if (!ex.length) return void splitExhibit('row', true, null, FIRST_EXHIBIT_RATIO);
  if (!t.exhibitsHidden && ex.length === all.length) return; // nothing would be left to show
  t.exhibitsHidden = !t.exhibitsHidden;
  t.zoomed = false;
  if (t.exhibitsHidden && t.active.kind === 'exhibit') t.active = termOf(t)!;
  if (!t.exhibitsHidden) t.active = ex[0];
  render(t);
  t.active.focus();
  save();
}

/** Show a tab's hidden exhibit panes again (before adding or opening one). */
function unhide(t: Tab | null) {
  if (!t?.exhibitsHidden) return;
  t.exhibitsHidden = false;
  render(t);
}

function splitExhibit(dir: Dir, before = false, id: string | null = null, ratio = 0.5) {
  unhide(current);
  const p = new ExhibitPane(exhibitHooks, id);
  place(p, dir, before, ratio);
  return p;
}

/** From Rust (a notification, a second launch): show it in the exhibit pane of the current
 * tab, or another tab's, or a new one left of the terminals. */
function openExhibit(id: string) {
  const inTab = (t: Tab) => (t.active.kind === 'exhibit' ? t.active : leaves(t.root).find((p): p is ExhibitPane => p.kind === 'exhibit'));
  const t = (current && inTab(current) ? current : tabs.find(inTab)) ?? null;
  const p = t && inTab(t);
  if (t && p) {
    if (t !== current) show(t);
    unhide(t);
    if (t.zoomed && t.active !== p) {
      t.zoomed = false;
      render(t);
    }
    p.show(id);
    p.focus();
    return;
  }
  splitExhibit('row', true, id, FIRST_EXHIBIT_RATIO);
}

/** Remove a pane; `kill` ends its shell (on purpose), otherwise it exited or is gone. */
function closePane(p: Leaf, kill: boolean) {
  const t = tabOf(p);
  if (p.kind === 'term') p.close(kill);
  else p.close();
  if (!t) return;
  const rest = remove(t.root, p);
  if (!rest) return dropTab(t);
  t.root = rest;
  if (t.active === p) t.active = leaves(rest)[0];
  t.zoomed = false;
  render(t);
  if (t === current) t.active.focus();
  save();
}

function closeTab(t: Tab) {
  for (const p of leaves(t.root)) {
    if (p.kind === 'term') p.close(true);
    else p.close();
  }
  dropTab(t);
}

function dropTab(t: Tab) {
  const i = tabs.indexOf(t);
  if (i < 0) return;
  tabs.splice(i, 1);
  t.button.remove();
  t.body.remove();
  if (!tabs.length) {
    current = null;
    save();
    void invoke('term_close_window');
    return;
  }
  if (t === current) show(tabs[Math.min(i, tabs.length - 1)]);
  else save();
}

function rects(t: Tab): Map<Leaf, Rect> {
  return new Map(shown(t).map((p) => [p, p.el.getBoundingClientRect()]));
}

function run(a: Action) {
  const t = current;
  switch (a.do) {
    case 'newTab':
      return newTab();
    case 'closePane':
      return t && closePane(t.active, true);
    case 'split':
      return split(a.dir);
    case 'exhibit':
      return void splitExhibit(a.dir, a.before);
    case 'toggleExhibits':
      return toggleExhibits();
    case 'newExhibitTab':
      return void newExhibitTab();
    case 'tab':
      if (t && tabs.length > 1) show(tabs[(tabs.indexOf(t) + a.delta + tabs.length) % tabs.length]);
      return;
    case 'tabAt': {
      // tty7: the 9th slot is always the last tab.
      const to = a.index === 8 ? tabs[tabs.length - 1] : tabs[a.index];
      if (to) show(to);
      return;
    }
    case 'focus': {
      if (!t || t.zoomed) return;
      neighbor(rects(t), t.active, a.way)?.focus();
      return;
    }
    case 'cyclePane': {
      if (!t || t.zoomed) return;
      const all = shown(t);
      all[(all.indexOf(t.active) + a.delta + all.length) % all.length].focus();
      return;
    }
    case 'maximize':
      if (!t || shown(t).length < 2) return;
      t.zoomed = !t.zoomed;
      render(t);
      t.active.focus();
      return;
    case 'copy': {
      const text = t?.active.kind === 'term' ? t.active.term.getSelection() : '';
      if (text) navigator.clipboard.writeText(text).catch((e) => console.error('copy failed', e));
      return;
    }
    case 'paste':
      if (t?.active.kind === 'term') {
        const p = t.active;
        navigator.clipboard.readText().then((text) => p.term.paste(text)).catch((e) => console.error('paste failed', e));
      }
      return;
    case 'diagnose':
      invoke<string>('term_diagnose', { report: { at: new Date().toISOString(), size: [innerWidth, innerHeight], dpr: devicePixelRatio, panes: edges() } })
        .then((path) => termOf(t)?.term.write(`\r\n\x1b[2m[diagnostics written to ${path}]\x1b[0m\r\n`))
        .catch((e) => console.error(e));
      return;
    case 'font':
      fontSize = a.delta === null ? DEFAULT_FONT_SIZE : Math.min(40, Math.max(8, fontSize + a.delta));
      try {
        localStorage.setItem(FONT_KEY, String(fontSize));
      } catch {}
      for (const p of allLeaves()) if (p.kind === 'term') p.setFontSize(fontSize);
      return;
  }
}

// --- Saving and restoring ----------------------------------------------------------------

interface Saved {
  tabs: { root: unknown; active?: number; exhibitsHidden?: boolean }[];
  current?: number;
}

/** What a leaf saves as: its daemon pane id (none until open), or its exhibit. */
const toSaved = (p: Leaf): SavedLeaf | null => (p.kind === 'term' ? p.pane || null : { exhibit: p.exhibit });

function save() {
  // Panes not open yet have no id; leave them out rather than save a hole.
  const out: Saved = {
    tabs: tabs.flatMap((t) => {
      const root = mapLeaves(t.root, toSaved);
      // `active`: its index among the leaves (a terminal's id isn't known yet when restoring).
      return root ? [{ root, active: leaves(t.root).indexOf(t.active), ...(t.exhibitsHidden ? { exhibitsHidden: true } : {}) }] : [];
    }),
    current: current ? tabs.indexOf(current) : 0,
  };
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
  let live: { pane: number; title: string }[] = [];
  try {
    const r = await invoke<{ dir: string; panes: typeof live }>('term_panes');
    live = r.panes;
    layoutKey = `arteffect.terminal.layout.v1:${r.dir}`;
  } catch (e) {
    console.error(e); // No daemon: the new tab below shows the error in its pane.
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
  const kept: Tab[] = [];
  for (const s of saved?.tabs ?? []) {
    const tree = parse(s.root);
    const root = tree && mapLeaves(tree, restore);
    if (!root) continue;
    const all = leaves(root);
    const t = makeTab(root, all[s.active ?? 0] ?? all[0]);
    if (s.exhibitsHidden && all.some((p) => p.kind === 'term')) {
      t.exhibitsHidden = true;
      if (t.active.kind === 'exhibit') t.active = termOf(t)!;
      render(t);
    }
    kept.push(t);
  }
  // Live panes the layout doesn't know: a tab each.
  for (const l of live) {
    const p = restore(l.pane);
    if (p) makeTab(leaf(p), p);
  }
  const v = await viewer();
  if (!tabs.length) {
    newTab();
    // The workbench's first run: exhibits on the left, most of the width.
    if (v.workbench && !saved) splitExhibit('row', true, null, FIRST_EXHIBIT_RATIO);
  } else {
    show(kept[saved?.current ?? 0] ?? tabs[0]);
    // Every tab body is laid out (hidden ones by visibility), so each pane opens at its real size.
    await new Promise((r) => requestAnimationFrame(r));
    await Promise.all([...opening].map(([p, id]) => openPane(p, id)));
  }
  if (v.open) openExhibit(v.open);
  const bench = await invoke<{ file: string; rounds: number; split: boolean; hold: number } | null>('term_bench_config');
  const p = termOf(current);
  if (bench && current && p) {
    if (bench.split) {
      await p.ready;
      await new Promise((r) => setTimeout(r, 800));
      split('row');
      await termOf(current)!.ready;
      await new Promise((r) => setTimeout(r, 1500 + bench.hold)); // hold: time for a screenshot
    } else if (bench.hold) {
      await new Promise((r) => setTimeout(r, bench.hold));
    }
    await p.ready;
    const layout = () => ({
      tabs: tabs.map((t) => mapLeaves(t.root, (x) => (x.kind === 'term' ? `${x.pane}${x.reattached ? '' : ' (new)'}${x.exited ? ' (exited)' : ''}` : `exhibit ${x.exhibit} "${x.title}" ${Math.round(x.el.getBoundingClientRect().width)}px`))),
      ...(bench.split ? { edges: edges() } : {}),
    });
    runBench(p, bench, layout).catch((e) => invoke('term_bench_report', { report: { error: String(e) } }));
  }
}

/** Per pane: whether it shows its end, and the scrollbars xterm drew and whether they show
 * (smoke tests of the chrome). */
function edges() {
  return leaves(current!.root).filter((p): p is Pane => p.kind === 'term').map((p) => ({
    pane: p.pane,
    atBottom: p.term.buffer.active.viewportY === p.term.buffer.active.baseY,
    viewportY: p.term.buffer.active.viewportY,
    baseY: p.term.buffer.active.baseY,
    focused: p === current!.active,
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
