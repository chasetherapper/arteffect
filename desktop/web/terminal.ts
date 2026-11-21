// The in-app terminal page (M1): tabs of split panes. Bundled by scripts/build-terminal.mjs
// into desktop/dist/terminal/. Rust side: desktop/src/terminal.rs.
//
// The page owns the layout (TTY7-ARCH §3). It's saved in localStorage as split trees of
// daemon pane ids; on open, panes still alive are reattached where they were, and live
// panes the layout doesn't know get a tab each, so no shell is ever unreachable.
// Ctrl+Shift+W ends a pane's shell; closing the window only detaches.
import { invoke } from '@tauri-apps/api/core';
import { Pane, DEFAULT_FONT_SIZE } from './term/pane.js';
import { binding, type Action } from './term/keys.js';
import { clampRatio, leaf, leaves, mapLeaves, neighbor, parse, remove, splitAt, type Node, type Rect } from './term/layout.js';
import { runBench } from './term/bench.js';
import { Dock } from './term/dock.js';

interface Tab {
  root: Node<Pane>;
  active: Pane;
  zoomed: boolean;
  body: HTMLDivElement;
  button: HTMLDivElement;
}

// Keyed by session dir once known (pane ids are per daemon; a scratch daemon mustn't
// overwrite the real layout).
let layoutKey = 'arteffect.terminal.layout.v1';
const FONT_KEY = 'arteffect.terminal.fontSize';
const tabBar = document.getElementById('tabs')!;
const newTabButton = document.getElementById('new-tab')!;
const panesEl = document.getElementById('panes')!;

const tabs: Tab[] = [];
// The exhibit dock (workbench only). Panes refit themselves on layout changes.
const dock = new Dock(() => {});
declare global {
  interface Window {
    arteffectOpenExhibit?: (id: string) => void;
    showError?: (msg: string) => void;
  }
}
// Called from Rust: open an exhibit (a notification, a second launch); the viewer failed.
window.arteffectOpenExhibit = (id) => dock.openExhibit(id);
window.showError = (msg) => dock.message(`Couldn't start the viewer: ${msg}`, true);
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
  focus: (p: Pane) => {
    const t = tabOf(p);
    if (!t || t.active === p) return;
    t.active = p;
    markActive(t);
    save();
  },
  title: (p: Pane) => {
    const t = tabOf(p);
    if (t) label(t);
  },
  exit: (p: Pane) => closePane(p, false),
};

// Keys pressed while no terminal has focus (after clicking the tab bar, say).
window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement)?.closest?.('.xterm')) return; // the pane's own handler runs
  hooks.key(e);
});
newTabButton.addEventListener('click', () => newTab());

function tabOf(p: Pane): Tab | undefined {
  return tabs.find((t) => leaves(t.root).includes(p));
}

// --- Rendering -------------------------------------------------------------------------

function render(t: Tab) {
  const tree = t.zoomed ? leaf(t.active) : t.root;
  t.body.replaceChildren(build(t, tree));
  markActive(t);
}

function build(t: Tab, n: Node<Pane>): HTMLElement {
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
    const move = (m: PointerEvent) => {
      const r = box.getBoundingClientRect();
      n.ratio = clampRatio(n.dir === 'row' ? (m.clientX - r.left) / r.width : (m.clientY - r.top) / r.height);
      size();
    };
    const up = () => {
      divider.removeEventListener('pointermove', move);
      divider.removeEventListener('pointerup', up);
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
  const many = leaves(t.root).length > 1;
  for (const p of leaves(t.root)) p.el.classList.toggle('active', many && p === t.active && !t.zoomed);
  label(t);
}

function label(t: Tab) {
  const n = leaves(t.root).length;
  const text = t.active.title || 'shell';
  t.button.querySelector('.title')!.textContent = n > 1 ? `${text} (${n})` : text;
  t.button.title = `${text} · pane ${t.active.pane || '…'} · ${t.active.renderer}${t.zoomed ? ' · maximized' : ''}`;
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

function makeTab(root: Node<Pane>, active: Pane): Tab {
  const body = document.createElement('div');
  body.className = 'tab-body';
  const button = document.createElement('div');
  button.className = 'tab';
  button.draggable = true;
  button.innerHTML = '<span class="title"></span><button class="close" title="Close tab (ends its shells)">×</button>';
  const t: Tab = { root, active, zoomed: false, body, button };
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
  const from = current?.active.pane || undefined;
  const p = new Pane(hooks, fontSize);
  const t = makeTab(leaf(p), p);
  show(t);
  // Open after layout so the first size is the real one.
  requestAnimationFrame(() => void openPane(p, undefined, from));
}

function split(dir: 'row' | 'column') {
  const t = current;
  if (!t) return;
  const from = t.active;
  const p = new Pane(hooks, fontSize);
  t.root = splitAt(t.root, from, dir, p);
  t.active = p;
  t.zoomed = false;
  render(t);
  p.focus();
  requestAnimationFrame(() => void openPane(p, undefined, from.pane || undefined));
}

/** Remove a pane; `kill` ends its shell (on purpose), otherwise it exited or is gone. */
function closePane(p: Pane, kill: boolean) {
  const t = tabOf(p);
  p.close(kill);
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
  for (const p of leaves(t.root)) p.close(true);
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

function rects(t: Tab): Map<Pane, Rect> {
  return new Map(leaves(t.root).map((p) => [p, p.el.getBoundingClientRect()]));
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
      const all = leaves(t.root);
      all[(all.indexOf(t.active) + a.delta + all.length) % all.length].focus();
      return;
    }
    case 'maximize':
      if (!t || leaves(t.root).length < 2) return;
      t.zoomed = !t.zoomed;
      render(t);
      t.active.focus();
      return;
    case 'copy': {
      const text = t?.active.term.getSelection();
      if (text) navigator.clipboard.writeText(text).catch((e) => console.error('copy failed', e));
      return;
    }
    case 'paste':
      if (t) navigator.clipboard.readText().then((text) => t.active.term.paste(text)).catch((e) => console.error('paste failed', e));
      return;
    case 'dock':
      void dock.enabled.then((on) => {
        if (!on) return;
        dock.toggle();
        if (!dock.open) current?.active.focus();
      });
      return;
    case 'diagnose':
      invoke<string>('term_diagnose', { report: { at: new Date().toISOString(), size: [innerWidth, innerHeight], dpr: devicePixelRatio, panes: edges() } })
        .then((path) => t?.active.term.write(`\r\n\x1b[2m[diagnostics written to ${path}]\x1b[0m\r\n`))
        .catch((e) => console.error(e));
      return;
    case 'font':
      fontSize = a.delta === null ? DEFAULT_FONT_SIZE : Math.min(40, Math.max(8, fontSize + a.delta));
      try {
        localStorage.setItem(FONT_KEY, String(fontSize));
      } catch {}
      for (const x of tabs) for (const p of leaves(x.root)) p.setFontSize(fontSize);
      return;
  }
}

// --- Saving and restoring ----------------------------------------------------------------

interface Saved {
  tabs: { root: unknown; active?: number }[];
  current?: number;
}

function save() {
  // Panes not open yet have no id; leave them out rather than save a hole.
  const out: Saved = {
    tabs: tabs.flatMap((t) => {
      const root = mapLeaves(t.root, (p) => p.pane || null);
      return root ? [{ root, active: t.active.pane }] : [];
    }),
    current: current ? tabs.indexOf(current) : 0,
  };
  try {
    localStorage.setItem(layoutKey, JSON.stringify(out));
  } catch {}
}

function loadSaved(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(layoutKey) ?? 'null');
    if (s && Array.isArray(s.tabs)) return s;
  } catch {}
  return { tabs: [] };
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
  const restore = (id: number) => {
    if (!titles.has(id) || used.has(id)) return null;
    used.add(id);
    const p = new Pane(hooks, fontSize);
    p.title = titles.get(id) ?? '';
    p.pane = id; // known already, so a save before it attaches keeps it in the layout
    opening.set(p, id);
    return p;
  };
  const saved = loadSaved();
  const kept: Tab[] = [];
  for (const s of saved.tabs) {
    const tree = parse(s.root);
    const root = tree && mapLeaves(tree, restore);
    if (!root) continue;
    const all = leaves(root);
    kept.push(makeTab(root, all.find((p) => opening.get(p) === s.active) ?? all[0]));
  }
  // Live panes the layout doesn't know: a tab each.
  for (const l of live) {
    const p = restore(l.pane);
    if (p) makeTab(leaf(p), p);
  }
  if (!tabs.length) {
    newTab();
  } else {
    show(kept[saved.current ?? 0] ?? tabs[0]);
    // Every tab body is laid out (hidden ones by visibility), so each pane opens at its real size.
    await new Promise((r) => requestAnimationFrame(r));
    await Promise.all([...opening].map(([p, id]) => openPane(p, id)));
  }
  const bench = await invoke<{ file: string; rounds: number; split: boolean; hold: number } | null>('term_bench_config');
  if (bench && current) {
    if (bench.split) {
      await current.active.ready;
      await new Promise((r) => setTimeout(r, 800));
      split('row');
      await current.active.ready;
      await new Promise((r) => setTimeout(r, 1500 + bench.hold)); // hold: time for a screenshot
    }
    const p = current.active;
    await p.ready;
    const layout = () => ({
      tabs: tabs.map((t) => mapLeaves(t.root, (x) => `${x.pane}${x.reattached ? '' : ' (new)'}${x.exited ? ' (exited)' : ''}`)),
      ...(bench.split ? { edges: edges() } : {}),
      dock: dock.describe(),
    });
    runBench(p, bench, layout).catch((e) => invoke('term_bench_report', { report: { error: String(e) } }));
  }
}

/** Per pane: whether it shows its end, and the scrollbars xterm drew and whether they show
 * (smoke tests of the chrome). */
function edges() {
  return leaves(current!.root).map((p) => ({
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
