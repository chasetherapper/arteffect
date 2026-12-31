// The in-app terminal page (M1). Bundled by scripts/build-terminal.mjs into
// desktop/dist/terminal/. Rust side: desktop/src/terminal.rs. In the workbench (the main
// window) this page is the whole app.
//
// A sidebar (D29: the viewer's library list, ?embed=list) beside one view. The sidebar
// lists, under each repo, its shells and its exhibits (D31), like a browser's vertical
// tabs: each row is one thing, shown alone and full size when clicked, or a split view (a
// row of chips), shown as its split tree of terminals and exhibit panes (D28: an exhibit
// pane is the viewer showing one exhibit, term/exhibit.ts). Dragging one row onto another
// makes a split view; a chip's × or dragging it out takes it back out. A shell or exhibit
// is in one split view at most. Only the view on screen has panes; the rest are saved
// trees, and their shells keep running in the daemon.
//
// The page owns the layout (TTY7-ARCH §3). The split views and what shows are saved in
// localStorage as split trees of daemon pane ids and exhibit ids; on open, shells still
// alive are reattached. Ctrl+Shift+W ends a pane's shell; closing the window only detaches.
import { IN_APP, hasShells, invoke } from './native.js';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Pane, isRemote, DEFAULT_FONT_SIZE, DEFAULT_PREFS, appDark, fontFamily, setAppTheme, setPrefs, type Prefs } from './term/pane.js';
import { binding, boundKeys, defaultKeys, setKeys, type Action } from './term/keys.js';
import { clampRatio, leaf, leaves, mapLeaves, neighbor, parse, remove, splitAt, type Dir, type Node, type Rect, type Saved as SavedLeaf } from './term/layout.js';
import { dedupe, firstWins, keyOf, pair, parseKey, prune, type SplitView } from './term/views.js';
import { runBench } from './term/bench.js';
import { ExhibitPane, remoteOf, setHosts, viewer, type KeyLike } from './term/exhibit.js';

type Leaf = Pane | ExhibitPane;

/** The view on screen. */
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
  /** The SSH host alias of a remote shell (M5); absent for one on this computer. */
  host?: string | null;
  /** The coding agent running in it (terminal.rs agent_json): its mark, drawn in fg on bg. */
  agent?: { slug: string; name: string; bg: string; fg: string; icon: string | null } | null;
  cwd?: string | null;
  /** The git repo its folder is in (the sidebar groups it there). */
  repo?: string | null;
  /** Every process in it while something other than the shell runs (D41): the viewer matches its agent sessions to panes by these. */
  pids?: number[];
  /** What its agent is doing, as the agent's hooks tell the daemon (terminal.rs status_json, D44). */
  status?: AgentState | null;
}

/** A watched SSH host as remote.rs hosts_json reports it (M5, D58-D60). */
interface HostState {
  alias: string;
  slot: number;
  label: string;
  link: { state: 'connecting' | 'connected' | 'reconnecting' | 'disconnected'; n?: number };
  error?: string | null;
  progress?: number | null;
  ask?: { id: number; host: string; path: string; source: string; size: number; sha256: string } | null;
  /** The SSH host key needs the person: an unknown key to trust, or a changed one (refused). */
  hostkey?: HostKeyAsk | null;
  /** Its server is ours and another build than this app would install (D69). */
  update?: { old_sha256: string; old_exe: string; new_sha256: string; source: string; size: number; shells: { pane: number; title: string }[] } | null;
  updating?: boolean;
  /** Its arteffect viewer for remote exhibits (D74-D78), forwarded here; null while not connected. */
  viewer?: {
    state: 'starting' | 'ready' | 'failed';
    url?: string;
    error?: string;
    version?: string;
    /** What the app can do about a failure: install or update arteffect there (D84). */
    fix?: 'install' | 'update' | null;
    /** Ready, but older than this app's arteffect: an update is offered (D85). */
    older?: { why: string; key: string; host: { version: string; commit?: string | null } } | null;
  } | null;
  /** An arteffect install there is running (D84): its phase. */
  installing?: { phase: 'packing' } | { phase: 'uploading'; done: number; total: number } | { phase: 'installing'; line: string } | null;
}
interface HostKeyAsk {
  id: number;
  host: string;
  target: string;
  algorithm: string;
  fingerprint: string;
  changed: boolean;
  old_fingerprint?: string | null;
  known_as?: string | null;
}
/** A host in ~/.ssh/config, for the + menu. */
interface ConfigHost {
  alias: string;
  label: string;
  watched: boolean;
}

interface AgentState {
  state: 'idle' | 'working' | 'waiting' | 'done';
  /** When it went into that state (ms since the epoch, the daemon's clock). */
  since?: number | null;
  message?: string | null;
  /** Turns it has finished. */
  turns?: number;
}

/** The finished turns the person has seen in each pane: a finish is new until its pane is on screen with the window focused. */
const seenTurns = new Map<number, number>();
/** The status the sidebar draws: the state, and whether a finished turn hasn't been seen yet. */
function sideStatus(l: Live, onScreen: boolean) {
  const st = l.status;
  if (!st) return null;
  const turns = st.turns ?? 0;
  // Turns finished before this page first saw the pane count as seen.
  if (!seenTurns.has(l.pane) || (onScreen && document.hasFocus())) seenTurns.set(l.pane, turns);
  return { state: st.state, since: st.since ?? null, message: st.message ?? null, unseen: st.state === 'done' && turns > (seenTurns.get(l.pane) ?? 0) };
}

// Keyed by session dir once known (pane ids are per daemon; a scratch daemon mustn't
// overwrite the real layout).
let layoutKey = 'arteffect.terminal.layout.v1';
// The exhibits' share when the workbench first opens (exhibits left, most of the width).
const FIRST_EXHIBIT_RATIO = 0.65;
const FONT_KEY = 'arteffect.terminal.fontSize';
const SIDEBAR_KEY = 'arteffect.terminal.sidebar';
/** The last terminal settings the viewer sent (settings.json terminal), for the next start. */
const SETTINGS_KEY = 'arteffect.terminal.settings';
const panesEl = document.getElementById('panes')!;
/** The layout's boxes: a slot per pane on screen, and the dividers. */
const treeEl = document.createElement('div');
treeEl.className = 'tree';
/** Every pane's element, on screen or warm, laid over its slot. It never leaves the page: an
 * iframe taken out reloads, and a terminal put back draws from nothing. */
const layerEl = document.createElement('div');
layerEl.className = 'layer';
panesEl.append(treeEl, layerEl);
const sidebar = document.getElementById('sidebar') as HTMLIFrameElement;
/** Settings over the whole window (the viewer's ?embed=settings, D37). */
const settingsFrame = document.getElementById('settings') as HTMLIFrameElement;
const switcherFrame = document.getElementById('switcher') as HTMLIFrameElement;
/** What's new over everything after an update, or from the tray (the viewer's /whats-new). */
const whatsNewFrame = document.getElementById('whatsnew') as HTMLIFrameElement;
/** The viewer's address for an exhibit pane (?embed=1), once known. */
let viewerUrl = '';

declare global {
  interface Window {
    arteffectOpenExhibit?: (id: string) => void;
    arteffectShowPane?: (pane: number) => void;
    arteffectWhatsNew?: () => void;
    showError?: (msg: string) => void;
  }
}
// Called from Rust: open an exhibit (a notification, a second launch); the viewer failed.
window.arteffectOpenExhibit = (id) => openExhibit(id, true);
// From the tray's shells that need you, or coming back after an agent's notification (D49).
window.arteffectShowPane = async (pane) => {
  if (!live.some((l) => l.pane === pane)) await refreshLive();
  if (live.some((l) => l.pane === pane)) showTerminal(pane);
};
// From the tray's What's new.
window.arteffectWhatsNew = () => void openWhatsNew(false);
window.showError = (msg) => {
  for (const p of onScreen()) if (p.kind === 'exhibit') p.fail(`Couldn't start the viewer: ${msg}`);
};
/** settings.json's terminal section (D37), as the viewer last sent it. */
interface TermSettings extends Prefs {
  fontSize: number;
  keys: Record<string, string>;
  /** The shell new panes start (empty: automatic, $SHELL or the login shell) and its args. */
  shell: string;
  shellArgs: string;
}
let settings: TermSettings = { ...DEFAULT_PREFS, fontSize: DEFAULT_FONT_SIZE, keys: {}, shell: '', shellArgs: '-l', ...loadJson(SETTINGS_KEY) };
setPrefs(settings);
setKeys(settings.keys);
/** What the app said of the shell setting: the automatic shell (Settings' placeholder) and
 * whether the picked one is missing. Sent to Settings when it opens. */
let shellInfo: { auto: string; missing: boolean } | null = null;
/** Hands the shell setting to the app, for the shells opened from now on (no restart). */
function syncShell() {
  invoke<{ auto: string; missing: boolean }>('term_set_shell', { program: settings.shell || '', args: settings.shellArgs ?? '' })
    .then((r) => {
      shellInfo = r;
      if (r.missing) console.warn(`terminal.shell: ${settings.shell} isn't a file; new shells start ${r.auto}`);
      tellShell();
    })
    .catch((e) => console.warn('terminal.shell:', e));
}
function tellShell() {
  if (shellInfo && sidebarOrigin) settingsFrame.contentWindow?.postMessage({ arteffectHost: 1, type: 'termShell', ...shellInfo }, sidebarOrigin);
}
syncShell();
/** The viewer's theme (Settings > General), as its sidebar last said; kept for the next launch's
 * first paint. The window's chrome follows it, as the viewer frames in it do. */
const THEME_KEY = 'arteffect.terminal.appTheme';
const asTheme = (t: unknown): Prefs['theme'] => (t === 'light' || t === 'dark' ? t : 'system');
setAppTheme(asTheme(localStorage.getItem(THEME_KEY)));
document.documentElement.dataset.theme = appDark() ? 'dark' : 'light';
/** The size on screen: the settings' size until Ctrl+= or Ctrl+- (kept for the window). */
let fontSize = loadNumber(FONT_KEY) ?? settings.fontSize;
/** Every live shell in the daemon, in the order it lists them (the sidebar's order). */
let live: Live[] = [];
/** The SSH hosts the page watches (M5), and ~/.ssh/config's hosts for the + menu. */
let hosts: HostState[] = [];
let configHosts: ConfigHost[] = [];
const HOSTS_KEY = 'arteffect.terminal.hosts';
/** The terminal pane last focused: where a shell clicked in the sidebar shows. */
let lastTerm: Pane | null = null;

// Measure the grid with the real font, and load all four faces before drawing: a face that
// arrives after a terminal opens leaves the cell size wrong until the next resize, and the
// glyphs drawn meanwhile in a fallback font stay in the renderer's atlas, so a line redrawn
// later (bold, a new colour) changes face. Hack ships with the app, so this is quick.
const faces = ['', 'bold ', 'italic ', 'italic bold '].map((f) => document.fonts.load(`${f}${fontSize}px ${fontFamily()}`));
await Promise.race([Promise.all(faces), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});

const hooks = {
  key: (e: KeyboardEvent, p?: Pane) => {
    const a = binding(e);
    if (!a) return !!p && imageKey(e, p);
    e.preventDefault();
    run(a);
    return true;
  },
  focus: (p: Leaf) => {
    if (p.kind === 'term') lastTerm = p;
    if (L.active === p || !onScreen().includes(p)) return;
    L.active = p;
    markActive();
    save();
    tellSidebar();
  },
  title: (p: Leaf) => {
    if (p.kind === 'exhibit') save();
    tellSidebar();
  },
  exit: (p: Pane) => {
    p.exited = true;
    const host = paneHost(p);
    closePane(p, false);
    // Its host lists its shells again now, so a host left with none drops out soon (D63).
    if (host) void invoke('term_host_connect', { alias: host }).catch(() => {});
  },
  lost: (p: Pane, why: string) => reconnect(p, why),
  takenOver: (p: Pane) => takenOver(p),
};
// Exhibit panes and the sidebar pass on the layout keys pressed in them.
const runKey = (e: KeyLike) => {
  const a = binding(e);
  if (a) run(a);
};
const exhibitHooks = { focus: hooks.focus, title: hooks.title, key: runKey, close: (p: ExhibitPane) => closePane(p, false), ready: () => layout() };

// The view on screen; main() fills it before anything else uses it. Both are null while
// nothing is on screen: the empty state (no shells, no exhibit panes, D88).
const L: Layout = { root: null!, active: null!, zoomed: false, exhibitsHidden: false };
/** The split views, on screen or not. The one on screen is kept in step with L by commit(). */
let splits: SplitView[] = [];
/** The split view on screen, or null when one thing shows alone. */
let cur: number | null = null;
let nextSplit = 1;
/** The panes on screen (none before main() shows the first view). */
const onScreen = (): Leaf[] => (L.root ? leaves(L.root) : []);

// Keys pressed while no terminal has focus.
window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement)?.closest?.('.xterm')) return; // the pane's own handler runs
  hooks.key(e);
});

// --- The sidebar -------------------------------------------------------------------------

let sidebarOrigin = '';
let sidebarTimer = 0;
/** What the sidebar was last told: the 2s poll resends only a change. */
let sidebarSaid = '';
/** Tell the sidebar the shells, the split views and what's on screen. */
function tellSidebar() {
  if (sidebarTimer) return;
  sidebarTimer = window.setTimeout(() => {
    sidebarTimer = 0;
    if (!sidebarOrigin || !sidebar.contentWindow) return;
    commit();
    const items = live.map((l) => {
      const p = terms().find((x) => x.pane === l.pane);
      return { pane: l.pane, title: p?.title || l.title, cwd: l.cwd ?? null, repo: l.repo ?? null, host: l.host ?? null, agent: l.agent ?? null, pids: l.pids ?? [], status: sideStatus(l, !!p) };
    });
    const members = (s: SplitView) =>
      leaves(s.root).map((x, i) => ({ ...(typeof x === 'number' ? { term: x } : { exhibit: x.exhibit }), active: s.id === cur ? onScreen()[i] === L.active : i === s.active }));
    const views = splits.map((s) => ({ id: s.id, members: members(s), current: s.id === cur, dir: s.root.kind === 'split' ? s.root.dir : 'row' }));
    const a = L.active ? toSaved(L.active) : null;
    const alone = cur === null && a !== null ? keyOf(a) : null;
    // The keys for the + menu's items, as bound now (settings can change them).
    const k = boundKeys();
    const keys = Object.fromEntries(['newTab', 'newExhibit', 'githubDashboard', ...Array.from({ length: 9 }, (_, i) => `agent${i + 1}`)].map((n) => [n, k[n] || '']));
    // Machines (M5): the watched hosts with their link, and ~/.ssh/config's for the + menu.
    const machines = hosts.map((h) => ({ alias: h.alias, label: h.label, link: h.link, error: h.error ?? null, viewer: h.link.state === 'connected' ? h.viewer ?? null : null }));
    const msg = { arteffectHost: 1, type: 'terminals', items, splits: views, alone, keys, machines, sshHosts: configHosts };
    const said = JSON.stringify(msg);
    if (said === sidebarSaid) return;
    sidebarSaid = said;
    sidebar.contentWindow.postMessage(msg, sidebarOrigin);
    if (!switcherFrame.hidden) switcherFrame.contentWindow?.postMessage(msg, sidebarOrigin);
  }, 0);
}

// Terminal settings, from whichever viewer saved them or the sidebar as it loads (D37).
window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.arteffectEmbed !== 1 || !sidebarOrigin || e.origin !== sidebarOrigin) return;
  if (m.type === 'termSettings' && m.terminal && typeof m.terminal === 'object') applySettings(m.terminal);
  else if (m.type === 'settings') openSettings(typeof m.page === 'string' ? m.page : null);
  // An agent session to open in a pane: Reconnect from an exhibit, or a visible wake through
  // the sidebar ("In the app", D38). The line is what an external terminal would run.
  else if (m.type === 'launch' && typeof m.command === 'string' && m.command.trim()) {
    const cwd = typeof m.cwd === 'string' && m.cwd ? m.cwd : undefined;
    // On an SSH host the page watches (a repo@host's New exhibit, D89): a shell there, in its folder.
    const host = typeof m.host === 'string' && hosts.some((h) => h.alias === m.host) ? m.host : undefined;
    if (typeof m.host === 'string' && !host) return;
    // A background wake (D42) or a comment agent's shell (on a host, its viewer's, D99): a
    // shell in the sidebar, not on screen.
    if (m.background === true) void spawnHidden(cwd, m.command, host);
    else newTerminal(cwd, m.command, host);
  }
  // An empty exhibit pane's New tab page: Terminal opens a shell (the sidebar and the switcher
  // ask for theirs in their own listeners below).
  else if (m.type === 'newterm' && e.source !== sidebar.contentWindow && e.source !== switcherFrame.contentWindow) newTerminal(typeof m.cwd === 'string' && m.cwd ? m.cwd : undefined);
  // An exhibit's agents menu (D34, D41): Show session and End shell for an agent in one of our panes.
  else if (m.type === 'showpane' && Number.isInteger(m.pane) && live.some((l) => l.pane === m.pane)) void showTerminal(m.pane);
  else if (m.type === 'endpane' && Number.isInteger(m.pane) && live.some((l) => l.pane === m.pane)) void endShell(m.pane);
  else if (e.source === settingsFrame.contentWindow && m.type === 'ready') {
    settingsFrame.contentWindow!.postMessage({ arteffectHost: 1, type: 'termKeys', actions: defaultKeys() }, sidebarOrigin);
    tellShell();
  }
  else if (e.source === settingsFrame.contentWindow && m.type === 'closesettings') closeSettings();
  // The frame's colour scheme must be its page's, or WebKit paints it opaque over the window.
  else if (e.source === settingsFrame.contentWindow && m.type === 'scheme') {
    frameScheme(settingsFrame);
    reveal(settingsFrame);
  }
});

/** Settings and the switcher stay invisible until their page has loaded and given its colour
 * scheme (its first message), so the window never shows an empty or opaque frame first. */
const revealTimers = new Map<HTMLIFrameElement, number>();
function loadOver(frame: HTMLIFrameElement, src: string) {
  frame.classList.add('loading');
  frame.src = src;
  frame.hidden = false;
  clearTimeout(revealTimers.get(frame));
  revealTimers.set(frame, window.setTimeout(() => reveal(frame), 1000));
}
function reveal(frame: HTMLIFrameElement) {
  clearTimeout(revealTimers.get(frame));
  if (!frame.classList.contains('loading')) return;
  frame.classList.remove('loading');
  frame.focus();
}

function openSettings(page: string | null) {
  if (!viewerUrl) return;
  const u = new URL(viewerUrl);
  u.searchParams.set('embed', 'settings');
  if (page) u.searchParams.set('page', page);
  loadOver(settingsFrame, u.toString());
}

function closeSettings() {
  settingsFrame.hidden = true;
  settingsFrame.src = 'about:blank';
  (L.active ?? termNow())?.focus();
}

/** The project switcher (the sidebar's project button, or ⌘K there): the viewer over the whole
 * window, like Settings, with the projects on the left and the shells and exhibits of the
 * one picked on the right. It shows them, or scopes the sidebar to a project. */
/** The switcher's page, loaded ahead and waiting unseen (&standby=1). Opening it is then one
 * message: it shows in the same turn as the key, and what's typed straight after lands in its
 * search box, not in the shell that had the keyboard while a new page loaded. A fresh page after
 * every close, so nothing of the last visit is left in it. */
let switcherStandby = false;
function warmSwitcher() {
  if (!viewerUrl || !switcherFrame.hidden) return;
  switcherStandby = false;
  const u = new URL(viewerUrl);
  u.searchParams.set('embed', 'switcher');
  u.searchParams.set('standby', '1');
  switcherFrame.classList.remove('loading');
  switcherFrame.src = u.toString();
}
function openSwitcher(look = false) {
  if (!viewerUrl) return;
  if (switcherStandby && switcherFrame.hidden && switcherFrame.contentWindow) {
    switcherStandby = false;
    clearTimeout(revealTimers.get(switcherFrame));
    frameScheme(switcherFrame);
    switcherFrame.hidden = false;
    switcherFrame.focus();
    if (sidebarSaid) switcherFrame.contentWindow.postMessage(JSON.parse(sidebarSaid), sidebarOrigin);
    switcherFrame.contentWindow.postMessage({ arteffectHost: 1, type: 'switcher-open', look }, sidebarOrigin);
    return;
  }
  switcherStandby = false;
  const u = new URL(viewerUrl);
  u.searchParams.set('embed', 'switcher');
  // From the disc on the sidebar's project button: open on that project's icon and color.
  if (look) u.searchParams.set('look', '1');
  loadOver(switcherFrame, u.toString());
}
function closeSwitcher() {
  if (switcherFrame.hidden) return;
  switcherFrame.hidden = true;
  warmSwitcher();
  (L.active ?? termNow())?.focus();
}

window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.arteffectEmbed !== 1 || e.origin !== sidebarOrigin || e.source !== switcherFrame.contentWindow) return;
  if (m.type === 'scheme') {
    frameScheme(switcherFrame);
    reveal(switcherFrame);
    return;
  }
  if (m.type === 'ready') {
    // Loaded ahead (warmSwitcher): it waits, unseen, for the next open.
    if (m.standby === true) {
      switcherStandby = !!switcherFrame.hidden;
      return;
    }
    if (sidebarSaid) switcherFrame.contentWindow!.postMessage(JSON.parse(sidebarSaid), sidebarOrigin);
    return;
  }
  // A project to scope the sidebar to: picked, or the one of a shell or exhibit picked.
  const scope = m.type === 'scope' ? m.key : m.scope;
  if (typeof scope === 'string') sidebar.contentWindow?.postMessage({ arteffectHost: 1, type: 'scope', key: scope }, sidebarOrigin);
  if (m.type === 'terminal') void showTerminal(Number(m.pane));
  else if (m.type === 'open' && typeof m.id === 'string') openExhibit(m.id);
  else if (m.type === 'view') showSplit(Number(m.split), Number.isInteger(m.at) ? Number(m.at) : undefined);
  else if (m.type === 'newterm') newTerminal(typeof m.cwd === 'string' && m.cwd ? m.cwd : undefined, undefined, typeof m.host === 'string' && m.host ? m.host : undefined);
  else if (m.type === 'hostconnect' && typeof m.alias === 'string') void watchHost(m.alias);
  else if (m.type === 'hostforget' && typeof m.alias === 'string') void forgetHost(m.alias);
  closeSwitcher();
});

/**
 * What's new (design: exhibits/release-notes). After an update with major changes the window
 * opens on its own, over everything, the first time the new version starts; patch releases skip
 * it (their notes have no major changes, so the viewer's page just asks to be closed). "Only show
 * for major releases" skips it too unless the first or second number went up. Never on a first
 * install. The tray's What's new opens it any time. The notes come from the viewer's
 * releases/<version>.json (src/releases.ts).
 */
const WHATSNEW_SEEN = 'arteffect.whatsnew.seen';
const WHATSNEW_MAJOR = 'arteffect.whatsnew.onlyMajor';
let appVersion = '';

async function whatsNewAfterUpdate() {
  try {
    appVersion = (await invoke<{ current: string }>('update_status')).current;
  } catch {
    return;
  }
  let seen: string | null = null;
  try {
    seen = localStorage.getItem(WHATSNEW_SEEN);
    localStorage.setItem(WHATSNEW_SEEN, appVersion);
  } catch {}
  if (!seen || !newer(appVersion, seen)) return;
  const onlyMajor = localStorage.getItem(WHATSNEW_MAJOR) === '1';
  const [a, b] = [appVersion, seen].map((v) => v.split('.').map(Number));
  if (onlyMajor && a[0] === b[0] && a[1] === b[1]) return;
  void openWhatsNew(true);
}

function newer(a: string, b: string) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
}

async function openWhatsNew(auto: boolean) {
  if (!viewerUrl) return;
  if (!appVersion) appVersion = await invoke<{ current: string }>('update_status').then((s) => s.current, () => '');
  const u = new URL('/whats-new', viewerUrl);
  if (appVersion) u.searchParams.set('v', appVersion);
  if (auto) u.searchParams.set('auto', '1');
  if (localStorage.getItem(WHATSNEW_MAJOR) === '1') u.searchParams.set('onlyMajor', '1');
  frameScheme(whatsNewFrame);
  loadOver(whatsNewFrame, u.toString());
}

function closeWhatsNew() {
  if (whatsNewFrame.hidden) return;
  whatsNewFrame.hidden = true;
  whatsNewFrame.src = 'about:blank';
  (L.active ?? termNow())?.focus();
}

window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.arteffectEmbed !== 1 || e.origin !== sidebarOrigin || e.source !== whatsNewFrame.contentWindow) return;
  if (m.type === 'scheme') {
    frameScheme(whatsNewFrame);
    reveal(whatsNewFrame);
  } else if (m.type === 'closewhatsnew') closeWhatsNew();
  else if (m.type === 'whatsnewpref') {
    try {
      localStorage.setItem(WHATSNEW_MAJOR, m.onlyMajor === true ? '1' : '0');
    } catch {}
  } else if (m.type === 'openurl' && typeof m.url === 'string' && /^https:\/\//.test(m.url)) {
    void invoke('term_open_link', { pane: 0, target: m.url }).catch((err) => console.error('open link failed', err));
  }
});

/** Empty space in the sidebar (and the bar over the panes with it hidden) drags the window,
 * as a browser's tab strip does; a double click zooms it. */
function dragWindow(zoom: boolean) {
  if (!IN_APP) return;
  const w = getCurrentWindow();
  (zoom ? w.toggleMaximize() : w.startDragging()).catch((err) => console.error('window drag', err));
}

window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.arteffectEmbed !== 1 || e.origin !== sidebarOrigin || e.source !== sidebar.contentWindow) return;
  if (m.type === 'ready') {
    sidebarSaid = ''; // a fresh page knows nothing yet
    tellSidebar();
  }
  else if (m.type === 'terminal') void showTerminal(Number(m.pane));
  else if (m.type === 'open' && typeof m.id === 'string') openExhibit(m.id);
  else if (m.type === 'view') showSplit(Number(m.split), Number.isInteger(m.at) ? Number(m.at) : undefined);
  else if (m.type === 'split' && typeof m.a === 'string' && typeof m.b === 'string') join(m.a, m.b);
  else if (m.type === 'unsplit' && typeof m.key === 'string') unsplit(m.key);
  else if (m.type === 'endshell' && typeof m.pane === 'number') void endShell(m.pane);
  else if (m.type === 'newterm') newTerminal(typeof m.cwd === 'string' && m.cwd ? m.cwd : undefined, undefined, typeof m.host === 'string' && m.host ? m.host : undefined);
  else if (m.type === 'hostconnect' && typeof m.alias === 'string') void watchHost(m.alias);
  else if (m.type === 'hostforget' && typeof m.alias === 'string') void forgetHost(m.alias);
  else if (m.type === 'hostfix' && typeof m.alias === 'string') askArteffect(m.alias, m.mode === 'update' ? 'update' : 'install');
  else if (m.type === 'switcher') openSwitcher(m.look === true);
  else if (m.type === 'togglesidebar') toggleSidebar();
  // The sidebar's + › New tab: an exhibit pane with nothing in it shows the New tab page,
  // on the project whose + it came from.
  else if (m.type === 'newtab') showAlone(new ExhibitPane(exhibitHooks, null, typeof m.at === 'string' && m.at ? m.at : null));
  else if (m.type === 'theme') setTheme(m.theme);
  // Settings > Exhibit list > Tabs on top: the sidebar's page is a bar over the panes instead.
  else if (m.type === 'layout') setTabsTop(m.tabs === true);
  // Its menus and dialogs reach past its frame (below the bar; a sidebar's dialog, which centres
  // over the panes): the frame covers the window while one is open.
  else if (m.type === 'barpop') {
    const on = m.open === true && !document.body.classList.contains('no-sidebar');
    // The panes keep the sidebar's room while its frame is lifted out (measured before it is).
    if (on && !document.body.classList.contains('barpop')) document.body.style.setProperty('--sidew', `${document.getElementById('sidecol')?.offsetWidth ?? 252}px`);
    document.body.classList.toggle('barpop', on);
  }
  // The frame's colour scheme must be its page's, or WebKit paints it opaque (seen while it covers the window).
  else if (m.type === 'scheme') frameScheme(sidebar);
  else if (m.type === 'drag') dragWindow(m.zoom === true);
  else if (m.type === 'splitop' && typeof m.op === 'string') void splitOp(Number(m.split), m.op, Number.isInteger(m.at) ? m.at : undefined);
  else if (m.type === 'key') runKey({ key: String(m.key), code: String(m.code), ctrlKey: !!m.ctrlKey, shiftKey: !!m.shiftKey, altKey: !!m.altKey, metaKey: !!m.metaKey });
});

/** Start a shell that runs `command` without showing it; it appears in the sidebar (D42). */
async function spawnHidden(cwd: string | undefined, command: string, host?: string) {
  try {
    await invoke('term_spawn', { cwd: cwd ?? null, command, host: host ?? null, cols: 120, rows: 32 });
  } catch (e) {
    console.error(e);
  }
  await refreshLive();
}

/** Draw every terminal with new settings. A new font size replaces the one Ctrl+= set. */
function applySettings(t: Partial<TermSettings>) {
  const next: TermSettings = { ...settings, ...t, keys: t.keys && typeof t.keys === 'object' ? t.keys : settings.keys };
  const said = JSON.stringify(next);
  if (said === JSON.stringify(settings)) return;
  if (next.fontSize !== settings.fontSize) {
    fontSize = next.fontSize;
    try {
      localStorage.removeItem(FONT_KEY);
    } catch {}
  }
  const shellChanged = next.shell !== settings.shell || next.shellArgs !== settings.shellArgs;
  settings = next;
  if (shellChanged) syncShell();
  try {
    localStorage.setItem(SETTINGS_KEY, said);
  } catch {}
  setPrefs(settings);
  const bad = setKeys(settings.keys);
  if (bad.length) console.warn('terminal.keys: keys not understood:', bad.join('; '));
  restyle();
  tellSidebar();
}

function restyle() {
  document.documentElement.dataset.theme = appDark() ? 'dark' : 'light';
  for (const f of [sidebar, settingsFrame, switcherFrame, whatsNewFrame]) if (f.style.colorScheme) frameScheme(f);
  for (const p of allTerms()) p.configure(fontSize);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', restyle);

/** A viewer frame's colour scheme: the window's, never what the frame last said. A frame's
 * prefers-color-scheme follows its element's color-scheme, so setting it from the page's own
 * report locks it: a sidebar that loaded light stayed light after macOS went dark (and the
 * other way), and said so again on every reload. The window knows the theme (System follows
 * macOS here, where the frame can't see it) and tells every frame on each change. */
function frameScheme(f: HTMLIFrameElement) {
  f.style.colorScheme = appDark() ? 'dark' : 'light';
}

/** The viewer's theme changed (Settings > General > Theme, said by the sidebar). */
function setTheme(t: unknown) {
  const next = asTheme(t);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {}
  setAppTheme(next);
  restyle();
}

/** Ask the tabs-on-top bar to act; false when the sidebar isn't a bar. */
function tellBar(m: Record<string, unknown>) {
  if (!document.body.classList.contains('tabs-top') || !sidebarOrigin || !sidebar.contentWindow) return false;
  sidebar.contentWindow.postMessage({ arteffectHost: 1, ...m }, sidebarOrigin);
  return true;
}

/** The sidebar's page as a bar over the panes (tabs on top) or beside them. The panes refit
 * themselves to their new size (their slots are watched). */
function setTabsTop(on: boolean) {
  if (document.body.classList.contains('tabs-top') === on) return;
  document.body.classList.toggle('tabs-top', on);
  if (!on) document.body.classList.remove('barpop');
  window.dispatchEvent(new Event('resize'));
}

function toggleSidebar(on = document.body.classList.contains('no-sidebar')) {
  document.body.classList.toggle('no-sidebar', !on);
  try {
    localStorage.setItem(SIDEBAR_KEY, on ? '1' : '0');
  } catch {}
}

/**
 * Paste the clipboard into a shell. When it holds an image and no text (a screenshot),
 * send Ctrl+V instead: that is the key agents like Claude Code read an image from the
 * clipboard on, and a text paste of nothing would send them nothing. An agent on an SSH host
 * would look at that host's clipboard, so there the image is copied over and its path pasted.
 */
async function pasteInto(p: Pane) {
  const text = await navigator.clipboard.readText().catch(() => '');
  if (text) return p.term.paste(text);
  const image = await clipboardImage();
  if (!image) return;
  if (isRemote(p.pane)) await pasteImage(p, image);
  else p.send('\x16');
}

async function clipboardImage(): Promise<Blob | null> {
  for (const item of await navigator.clipboard.read().catch(() => [] as ClipboardItem[])) {
    const type = item.types.find((t) => t === 'image/png') ?? item.types.find((t) => t.startsWith('image/'));
    if (type) return item.getType(type);
  }
  return null;
}

/** Paste an image into a remote shell, as the path of a copy on its host. */
async function pasteImage(p: Pane, image: Blob) {
  const ext = /^image\/(\w+)/.exec(image.type)?.[1] ?? 'png';
  await pastePaths(p, [await saveDrop(image, `pasted-image.${ext}`)]);
}

/** Ctrl+V itself, which agents read an image from the clipboard on: at an agent on an SSH
 * host, an image on this computer's clipboard goes over as pasteInto's does. */
function imageKey(e: KeyboardEvent, p: Pane): boolean {
  if (e.code !== 'KeyV' || !e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return false;
  if (!isRemote(p.pane) || !live.find((l) => l.pane === p.pane)?.agent) return false;
  e.preventDefault();
  clipboardImage()
    .catch(() => null)
    .then((image) => (image ? pasteImage(p, image) : p.send('\x16')))
    .catch((err) => console.error('image paste failed', err));
  return true;
}

/** Save bytes that have no file yet to a temp file on this computer; its path. */
const saveDrop = async (b: Blob, name: string) =>
  invoke<string>('term_drop_save', new Uint8Array(await b.arrayBuffer()), { headers: { name: encodeURIComponent(name) } });

/** Paste files' paths into a shell. A remote one can't read this computer's files, so they are
 * copied to its host first and the copies' paths pasted. */
async function pastePaths(p: Pane, paths: string[]) {
  if (!paths.length) return;
  if (isRemote(p.pane)) {
    p.notice(`Copying to ${p.host ?? 'the host'}…`, 180_000);
    try {
      paths = await invoke<string[]>('term_send_files', { pane: p.pane, paths });
      p.notice(`Copied to ${p.host ?? 'the host'}`, 1500);
    } catch (e) {
      p.notice(`Couldn't copy it over: ${e instanceof Error ? e.message : String(e)}`, 8000);
      return;
    }
  }
  p.term.paste(paths.map(shellPath).join(' ') + ' ');
}

/** A path as a shell reads it, escaped the way Terminal.app escapes a dropped file: a
 * backslash before spaces and shell punctuation (agents like Claude Code read these back). */
const shellPath = (path: string) => path.replace(/[^\w\-.,/~+:@%=\u0080-\uffff]/g, '\\$&');

/** Files dropped on the window (a screenshot's thumbnail, a file from Finder) paste their
 * paths into the shell under the pointer, as a terminal does, and the shell under the drag is
 * outlined while it's held over it. On macOS the page takes the drop itself (main.rs turns
 * Tauri's handler off there): the paths come from the drag pasteboard, and a file that has
 * none yet (the thumbnail promises its file) is saved to a temp file whose path is pasted.
 * Elsewhere Tauri's drop event names the paths. */
function acceptDrops() {
  let over: Pane | null = null;
  const at = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y);
    return terms().find((p) => p.el.contains(el)) ?? null;
  };
  const hover = (p: Pane | null) => {
    over?.el.classList.remove('drop-target');
    over = p;
    over?.el.classList.add('drop-target');
  };
  const paste = (p: Pane, paths: string[]) => {
    p.focus();
    pastePaths(p, paths).catch((err) => console.error('drop failed', err));
  };
  if (navigator.userAgent.includes('Mac')) {
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    document.addEventListener('dragover', (e) => {
      if (!files(e)) return;
      e.preventDefault(); // Or there's no drop.
      e.dataTransfer!.dropEffect = 'copy';
      hover(at(e.clientX, e.clientY));
    });
    document.addEventListener('dragleave', (e) => {
      if (!e.relatedTarget) hover(null);
    });
    document.addEventListener('drop', (e) => {
      if (!files(e)) return;
      e.preventDefault(); // Or WebKit opens the file in place of the page.
      hover(null);
      const p = at(e.clientX, e.clientY);
      const dropped = [...e.dataTransfer!.files]; // Gone once the event is over.
      if (!p) return;
      (async () => {
        const paths = await invoke<string[]>('term_drop_paths');
        if (paths.length) return paste(p, paths);
        paste(p, await Promise.all(dropped.map((f) => saveDrop(f, f.name))));
      })().catch((err) => console.error('drop failed', err));
    });
    return;
  }
  // Tauri's positions are physical pixels on Windows, and CSS pixels on Linux.
  const css = navigator.userAgent.includes('Windows') ? devicePixelRatio : 1;
  // The sidebar's frame sees none of it: tell it where the drag is, so a row held under it shows.
  let inSidebar = false;
  const tellSidebarDrag = (x: number, y: number, on: boolean) => {
    const r = sidebar.getBoundingClientRect();
    const over = on && !document.body.classList.contains('no-sidebar') && x >= r.left && x < r.right && y >= r.top && y < r.bottom;
    if (!over && !inSidebar) return;
    inSidebar = over;
    if (sidebarOrigin) sidebar.contentWindow?.postMessage({ arteffectHost: 1, type: 'filedrag', ...(over ? { x: x - r.left, y: y - r.top } : {}) }, sidebarOrigin);
  };
  getCurrentWebview()
    .onDragDropEvent(({ payload: e }) => {
      if (e.type === 'leave') return hover(null), tellSidebarDrag(0, 0, false);
      tellSidebarDrag(e.position.x / css, e.position.y / css, e.type !== 'drop');
      const p = at(e.position.x / css, e.position.y / css);
      if (e.type !== 'drop') return hover(p);
      hover(null);
      if (p) paste(p, e.paths);
    })
    .catch((err) => console.error('file drops unavailable', err));
}

/** The daemon's shells, for the sidebar. Polled: titles and folders change, and shells end on their own. */
/** End a shell, on screen or in a split view that isn't (the sidebar's "End shell"). */
async function endShell(pane: number) {
  const on = allTerms().find((p) => p.pane === pane);
  if (on) return closePane(on, true);
  try {
    await invoke('term_kill', { pane });
  } catch (e) {
    console.error(e);
  }
  await refreshLive();
}

// Coming back to the window: a finish in the pane on screen has now been seen.
window.addEventListener('focus', () => (tellSidebar(), markNeeds()));

async function refreshLive() {
  try {
    const r = await invoke<{ panes: Live[]; hosts?: HostState[] }>('term_panes');
    live = r.panes;
    hosts = r.hosts ?? [];
    onHosts();
    releaseEmptyHosts();
    // Shells that ended leave the split views not on screen (the one on screen hears it itself).
    const alive = new Set(live.map((l) => l.pane));
    splits = splits.flatMap((s) => (s.id === cur ? [s] : prune(s, (x) => typeof x !== 'number' || alive.has(x))));
    dropEndedTaken(alive);
  } catch {}
  markNeeds();
  tellSidebar();
}

// --- Rendering -------------------------------------------------------------------------

const terms = () => onScreen().filter((p): p is Pane => p.kind === 'term');
const exhibits = () => onScreen().filter((p): p is ExhibitPane => p.kind === 'exhibit');
/** The part of the layout on screen: without the exhibit panes while they're hidden. */
const shownTree = () => (L.exhibitsHidden ? mapLeaves(L.root, (p) => (p.kind === 'exhibit' ? null : p)) : L.root) ?? L.root;
const shown = () => (L.root ? leaves(shownTree()) : []);
/** The terminal to act on: the active pane, or the one last used. */
const termNow = () => (L.active?.kind === 'term' ? L.active : lastTerm && terms().includes(lastTerm) ? lastTerm : terms()[0]);

/** Each slot on screen and the pane laid over it. */
const slots = new Map<HTMLElement, Leaf>();
const slotWatch = new ResizeObserver(() => layout());

function render() {
  slots.clear();
  slotWatch.disconnect();
  treeEl.replaceChildren(L.root ? build(L.zoomed ? leaf(L.active) : shownTree()) : emptyState());
  for (const slot of slots.keys()) slotWatch.observe(slot);
  layout();
  markActive();
  tellSidebar();
}

/** Short for a key as menus show it: ⌘T on macOS, Ctrl+Shift+T elsewhere. */
function keyLabel(k: string) {
  const parts = k.toLowerCase().split('+').map((x) => x.trim()).filter(Boolean);
  const key = parts.pop() ?? '';
  const name = key.length === 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1);
  if (!/Mac/.test(navigator.platform)) return [...parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)), name].join('+');
  const sym: Record<string, string> = { ctrl: '⌃', alt: '⌥', option: '⌥', shift: '⇧', cmd: '⌘', meta: '⌘', super: '⌘' };
  return Object.keys(sym).filter((p) => parts.includes(p)).map((p) => sym[p]).join('') + name;
}

/** What the pane area shows with nothing on screen (D88): the last shell ended and no exhibit
 * pane was left. The window and the sidebar stay; only its close button, Cmd+Q or the tray quit. */
function emptyState(): HTMLElement {
  const box = document.createElement('div');
  box.className = 'empty';
  const k = boundKeys().newTab;
  box.innerHTML = '<div class="inner"><p class="title">No shells open</p><button class="new" type="button"><span>New terminal</span><span class="k"></span></button></div>';
  const inner = box.firstElementChild!;
  const nb = box.querySelector<HTMLButtonElement>('.new')!;
  nb.querySelector('.k')!.textContent = k ? keyLabel(k) : '';
  nb.onclick = () => newTerminal();
  if (configHosts.length) {
    const head = document.createElement('p');
    head.className = 'head';
    head.textContent = 'Shell on another machine';
    const list = document.createElement('div');
    list.className = 'hosts';
    for (const h of configHosts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = h.alias;
      b.title = `${h.label} (from ~/.ssh/config)`;
      b.onclick = () => {
        void watchHost(h.alias);
        newTerminal(undefined, undefined, h.alias);
      };
      list.append(b);
    }
    inner.append(head, list);
  }
  return box;
}

/** Nothing left to show: the empty state, the window stays (D88). */
function showEmpty() {
  // A browser with no shells to offer: the New tab page instead.
  if (!hasShells()) return showAlone(new ExhibitPane(exhibitHooks, null));
  L.root = null!;
  L.active = null!;
  L.zoomed = false;
  L.exhibitsHidden = false;
  cur = null;
  render();
  treeEl.querySelector<HTMLButtonElement>('.empty .new')?.focus();
  save();
  void refreshLive();
}

/** Lay each pane on screen over its slot; the rest (warm, or hidden exhibits) stay where
 * they were, invisible, still drawn. */
/** The pane that stays on screen over a new exhibit pane's place while it boots (present()). */
let standIn: { for: ExhibitPane; by: Leaf } | null = null;

/** The new pane is ready (or another view took over): the stand-in has done its part. One that
 * can't come back (an empty pane's New tab page, an exited shell) was only kept for this. */
function releaseStandIn() {
  const s = standIn;
  standIn = null;
  if (s && !keepable(s.by) && !warm.includes(s.by) && !onScreen().includes(s.by)) drop(s.by);
}

function layout() {
  const base = panesEl.getBoundingClientRect();
  const on = new Set<Element>();
  if (standIn?.for.ready) releaseStandIn();
  const hold = standIn;
  for (const [slot, p] of slots) {
    if (p.el.parentElement !== layerEl) layerEl.append(p.el);
    const r = slot.getBoundingClientRect();
    const st = p.el.style;
    st.left = `${r.left - base.left}px`;
    st.top = `${r.top - base.top}px`;
    st.width = `${r.width}px`;
    st.height = `${r.height}px`;
    p.el.classList.remove('off');
    on.add(p.el);
    // Until it's ready the new pane is there but unseen; the one it replaces covers its place.
    const held = hold?.for === p && hold.by.el.isConnected && ![...slots.values()].includes(hold.by);
    p.el.classList.toggle('booting', !!held);
    if (held) {
      const by = hold.by.el.style;
      by.left = st.left;
      by.top = st.top;
      by.width = st.width;
      by.height = st.height;
      hold.by.el.classList.remove('off');
      on.add(hold.by.el);
    }
  }
  for (const el of layerEl.children) if (!on.has(el)) el.classList.add('off');
  ExhibitPane.syncAllVisibility();
}

function build(n: Node<Leaf>): HTMLElement {
  if (n.kind === 'leaf') {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slots.set(slot, n.pane);
    return slot;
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
  markNeeds();
}

/** The needs-you queue's order (D48, as the sidebar draws it): shells waiting on the person,
 * longest first, then unseen finishes. The next one after `from`, so the key walks the queue. */
function needsYouNext(from: number | null): number | null {
  const at = (l: Live) => l.status?.since ?? 0;
  const waiting = live.filter((l) => l.status?.state === 'waiting').sort((a, b) => at(a) - at(b));
  const done = live
    .filter((l) => l.status?.state === 'done' && (l.status.turns ?? 0) > (seenTurns.get(l.pane) ?? l.status.turns ?? 0))
    .sort((a, b) => at(a) - at(b));
  const q = [...waiting, ...done].map((l) => l.pane);
  if (!q.length) return null;
  const i = from === null ? -1 : q.indexOf(from);
  return q[(i + 1) % q.length];
}

/** An amber edge on a shell whose agent waits on the person (D46), unless they're already in it. */
function markNeeds() {
  const waiting = new Set(live.filter((l) => l.status?.state === 'waiting').map((l) => l.pane));
  for (const p of terms()) p.el.classList.toggle('needs', waiting.has(p.pane) && !(p === L.active && document.hasFocus()));
}
window.addEventListener('blur', () => markNeeds());

// --- Views ---------------------------------------------------------------------------

/** Keep the split views in step with the view on screen: it's a split view while it has
 * two or more panes, and its shells and exhibits leave any other split view. */
function commit() {
  if (!L.root) return;
  const root = mapLeaves(L.root, toSaved);
  if (root && root.kind === 'split') {
    const v: SplitView = { id: cur ?? nextSplit++, root, active: Math.max(0, onScreen().indexOf(L.active)), ...(L.exhibitsHidden ? { exhibitsHidden: true } : {}) };
    const i = splits.findIndex((s) => s.id === v.id);
    if (i < 0) splits.push(v);
    else splits[i] = v;
    cur = v.id;
    splits = dedupe(splits, v);
  } else if (cur !== null) {
    splits = splits.filter((s) => s.id !== cur);
    cur = null;
  }
}

// --- Warm panes ---------------------------------------------------------------------------
// tty7 switches instantly because nothing is rebuilt: a pane leaving the screen is kept,
// drawn and attached, and comes back as it was. A new xterm would start empty and wait for
// the daemon's replay; a new iframe would load the exhibit again.

/** Panes off screen, kept ready; the least recently shown first. */
let warm: Leaf[] = [];
/** How many of each stay warm: WebKit allows about 16 WebGL contexts a page. */
const WARM_TERMS = 8;
const WARM_EXHIBITS = 6;

/** Whether a pane off screen can come back: not an exited shell, nor an exhibit pane still asking which. */
const keepable = (p: Leaf) => (p.kind === 'term' ? !p.exited && !!p.pane : !!p.exhibit);

/** Take `p` off screen but keep it, unless it can't come back (an exited shell, an exhibit
 * pane still asking which). The least recent go past the limits. */
function park(p: Leaf) {
  warm = warm.filter((x) => x !== p);
  if (!keepable(p)) return drop(p);
  warm.push(p);
  const n = { term: 0, exhibit: 0 };
  for (const x of [...warm].reverse()) if (++n[x.kind] > (x.kind === 'term' ? WARM_TERMS : WARM_EXHIBITS)) drop(x);
}

/** Close a pane for good (a shell's keeps running unless `kill`). */
function drop(p: Leaf, kill = false) {
  warm = warm.filter((x) => x !== p);
  if (p.kind === 'term') p.close(kill);
  else p.close();
}

/** The pane already showing `s`, on screen or warm (taken out of the warm ones). */
function reuse(s: SavedLeaf): Leaf | null {
  const is = (x: Leaf) => (typeof s === 'number' ? x.kind === 'term' && x.pane === s && !x.exited : x.kind === 'exhibit' && x.exhibit === s.exhibit);
  const p = onScreen().find(is) ?? warm.find(is) ?? null;
  if (p) warm = warm.filter((x) => x !== p);
  return p;
}

/** Every terminal, on screen or warm (settings reach them all). */
const allTerms = () => [...terms(), ...warm.filter((p): p is Pane => p.kind === 'term')];

/** Panes for a saved tree; the shells attach when `open` is called, once laid out. */
function materialize(t: Node<SavedLeaf>): { root: Node<Leaf>; open: () => Promise<unknown> } {
  const opening: [Pane, number][] = [];
  const root = mapLeaves(t, (s): Leaf => {
    const was = reuse(s);
    if (was) return was;
    if (typeof s !== 'number') return new ExhibitPane(exhibitHooks, s.exhibit);
    const p = new Pane(hooks, fontSize);
    p.pane = s; // known already, so a save before it attaches keeps it in the view
    p.title = live.find((l) => l.pane === s)?.title ?? '';
    opening.push([p, s]);
    return p;
  })!;
  return { root, open: () => Promise.all(opening.map(([p, id]) => openPane(p, id))) };
}

/** Put a view on screen: panes not in it go (their shells keep running), and `open` runs
 * once it's laid out. The caller has already committed the view it replaces. */
function present(root: Node<Leaf>, active: Leaf, split: number | null, hidden: boolean, open?: () => unknown) {
  const keep = new Set(leaves(root));
  // One thing shown alone for another: a new exhibit pane boots behind what was there,
  // which stays on screen until it's ready (no blank or "Choose an exhibit" flash).
  const was = onScreen();
  const solo = was.length === 1 && keep.size === 1 && !L.zoomed ? was[0] : null;
  releaseStandIn();
  if (solo && !keep.has(solo) && active.kind === 'exhibit' && !active.ready) standIn = { for: active, by: solo };
  // A stand-in that park() would close (the New tab page, an exited shell) stays until the new
  // pane is ready, like any other: closing it now would show the new pane's blank frame, then
  // its "Loading…", then its empty page.
  for (const p of was) if (!keep.has(p) && !(standIn?.by === p && !keepable(p))) park(p);
  L.root = root;
  L.active = active;
  L.zoomed = false;
  L.exhibitsHidden = hidden && leaves(root).some((p) => p.kind === 'term');
  cur = split;
  if (L.exhibitsHidden && L.active.kind === 'exhibit') L.active = termNow()!;
  if (L.active.kind === 'term') lastTerm = L.active;
  render();
  L.active.focus();
  requestAnimationFrame(() => void Promise.resolve(open?.()).then(() => save()));
  save();
}

/** Show one thing alone, full size. */
function showAlone(p: Leaf, open?: () => unknown) {
  save();
  present(leaf(p), p, null, false, open);
}

/** The `i`th of `list`, by position only: `i` can come from the sidebar's messages, so it's
 * never used as a property name. */
function nth<T>(list: readonly T[], i: number | undefined): T | undefined {
  return list.find((_, j) => j === i);
}

/** Show a split view, focusing its `at`th pane (or the one last active). */
function showSplit(id: number, at?: number) {
  if (cur === id) {
    const p = at === undefined ? L.active : nth(onScreen(), at);
    if (!p) return;
    if ((L.exhibitsHidden && p.kind === 'exhibit') || L.zoomed) {
      L.exhibitsHidden &&= p.kind !== 'exhibit';
      L.zoomed = false;
      render();
    }
    p.focus();
    return;
  }
  save();
  const s = splits.find((x) => x.id === id);
  if (!s) return;
  const { root, open } = materialize(s.root);
  const all = leaves(root);
  present(root, nth(all, at ?? s.active) ?? all[0], id, !!s.exhibitsHidden && (at === undefined || nth(all, at)?.kind === 'term'), open);
}

/** The split view a shell or exhibit is in, and where in it. */
function findSplit(key: string): { id: number; at: number } | null {
  for (const s of splits) {
    const at = leaves(s.root).findIndex((x) => keyOf(x) === key);
    if (at >= 0) return { id: s.id, at };
  }
  return null;
}

const leafKey = (p: Leaf) => {
  const s = toSaved(p);
  return s === null ? null : keyOf(s);
};

/** A pane for a shell or exhibit, and how to attach it once it's laid out. */
function makeLeaf(s: SavedLeaf): { p: Leaf; open?: () => unknown } {
  const was = reuse(s);
  if (was) return { p: was };
  if (typeof s !== 'number') return { p: new ExhibitPane(exhibitHooks, s.exhibit) };
  const p = new Pane(hooks, fontSize);
  p.pane = s;
  p.title = live.find((l) => l.pane === s)?.title ?? '';
  return { p, open: () => openPane(p, s) };
}

/** `a` was dragged onto `b` in the sidebar: show them as a split view (b's, if it has one). */
function join(a: string, b: string) {
  const A = parseKey(a);
  const B = parseKey(b);
  if (!A || !B || a === b) return;
  const pa = onScreen().find((p) => leafKey(p) === a);
  const pb = onScreen().find((p) => leafKey(p) === b);
  if (pa && pb) return pa.focus(); // together already
  const exhibitFirst = typeof A !== 'number' && typeof B === 'number';
  if (pb) {
    // Into the view on screen, beside b; nothing else on screen changes.
    makeRoom(pb);
    const { p, open } = makeLeaf(A);
    L.root = splitAt(L.root, pb, 'row', p, exhibitFirst, exhibitFirst ? FIRST_EXHIBIT_RATIO : 0.5);
    L.active = p;
    L.zoomed = false;
    render();
    p.focus();
    save();
    if (open) requestAnimationFrame(() => void open());
    return;
  }
  if (pa) {
    // a leaves the view on screen for b's.
    park(pa);
    const rest = remove(L.root, pa);
    if (rest) {
      L.root = rest;
      if (L.active === pa) L.active = leaves(rest)[0];
    } else {
      L.root = null!;
      cur = null;
    }
  }
  save();
  const sb = findSplit(b);
  const had = sb ? splits.find((s) => s.id === sb.id)! : null;
  const rest = had ? prune(had, (x) => keyOf(x) !== a)[0] : null;
  let root: Node<SavedLeaf>;
  if (rest && leaves(rest.root).length < 2) {
    // (two at most: b's partner leaves b's view for a)
    const target = leaves(rest.root).find((x) => keyOf(x) === b)!;
    root = splitAt(rest.root, target, 'row', A, exhibitFirst, exhibitFirst ? FIRST_EXHIBIT_RATIO : 0.5);
  } else {
    root = pair(B, A, FIRST_EXHIBIT_RATIO);
  }
  const v: SplitView = { id: had?.id ?? nextSplit++, root, active: leaves(root).findIndex((x) => keyOf(x) === a) };
  splits = dedupe(had ? splits.map((s) => (s === had ? v : s)) : [...splits, v], v);
  cur = null; // the view on screen (if anything's left of it) was committed above
  showSplit(v.id);
}

/** The split view menu (right-click a chip in the sidebar). On screen, it acts on the panes;
 * otherwise on the saved tree, except ending a shell, which shows the split view first. */
async function splitOp(id: number, op: string, at?: number) {
  const s = splits.find((x) => x.id === id);
  if (!s) return;
  const flip = (n: Node<SavedLeaf> | Node<Leaf>) => (n.kind === 'split' ? { ...n, dir: n.dir === 'row' ? ('column' as const) : ('row' as const) } : n);
  const reverse = <P>(n: Node<P>): Node<P> => (n.kind === 'split' ? { ...n, a: n.b, b: n.a, ratio: 1 - n.ratio } : n);
  const saved = nth(leaves(s.root), at);
  if (cur !== id) {
    if (op === 'separate') splits = splits.filter((x) => x !== s);
    else if (op === 'stack') s.root = flip(s.root) as Node<SavedLeaf>;
    else if (op === 'reverse') s.root = reverse(s.root);
    else if (op === 'close' && saved !== undefined && typeof saved !== 'number') splits = splits.flatMap((x) => (x === s ? prune(x, (y) => y !== saved) : [x]));
    else if (op === 'close' && typeof saved === 'number') {
      showSplit(id);
      // Its pane attaches a frame or two later; end the shell once it has.
      const p = terms().find((x) => x.pane === saved);
      if (p) await Promise.race([p.ready, new Promise((r) => setTimeout(r, 3000))]);
      if (p && onScreen().includes(p)) closePane(p, true);
      return;
    }
    save();
    tellSidebar();
    return;
  }
  if (op === 'separate') {
    // Each shows on its own; the one in use stays on screen.
    const keep = L.active;
    for (const p of onScreen()) if (p !== keep) park(p);
    L.root = leaf(keep);
    L.zoomed = false;
    L.exhibitsHidden = false;
  } else if (op === 'close') {
    const p = nth(onScreen(), at);
    if (p) closePane(p, p.kind === 'term');
    return;
  } else if (op === 'stack') {
    L.root = flip(L.root) as Node<Leaf>;
    L.zoomed = false;
  } else if (op === 'reverse') {
    L.root = reverse(L.root);
    L.zoomed = false;
  } else return;
  render();
  L.active.focus();
  save();
}

/** Take a shell or exhibit out of its split view (a chip's ×, or dragged out of its row). */
function unsplit(key: string) {
  const p = onScreen().find((x) => leafKey(x) === key);
  if (p) {
    if (onScreen().length > 1) closePane(p, false);
    return;
  }
  splits = splits.flatMap((s) => prune(s, (x) => keyOf(x) !== key));
  save();
  tellSidebar();
}

// --- Panes -------------------------------------------------------------------------------

async function openPane(p: Pane, pane?: number, cwdOf?: number, cwd?: string, command?: string, host?: string) {
  // Known before it opens, so its host isn't let go as having no shells meanwhile (D63).
  if (host) p.host = host;
  if (host) p.setStrip(`Connecting to ${host}…`);
  try {
    await p.open(pane, cwdOf, cwd, command, host);
    p.setStrip(null);
    if (p.host) rememberHost(p.host);
  } catch (e) {
    // A saved remote shell whose host isn't reachable now: keep it, and keep trying (D60).
    if (pane !== undefined && isRemote(pane) && !/no such pane/i.test(String(e))) {
      p.host = hostOf(pane)?.alias ?? p.host;
      return reconnect(p, String(e));
    }
    if (pane !== undefined) {
      // A saved pane that can't be reattached any more: drop it quietly.
      console.warn('pane %s:', pane, e);
      p.exited = true; // nothing to keep warm
      if (onScreen().includes(p)) closePane(p, false);
      return;
    }
    p.setStrip(null);
    p.term.write(`\x1b[31mCouldn't open a terminal session:\x1b[0m\r\n${String(e).replace(/\n/g, '\r\n')}\r\n`);
    return;
  }
  save();
  void refreshLive();
}

/** Put `p` beside the active pane: after it (right, below) or `before` it (left, above). */
/** A view holds two panes at most. With two on screen, the one not in use makes room for a
 * new one: it leaves the view (a shell keeps running, on its own in the sidebar). */
function makeRoom(keep: Leaf) {
  const out = leaves(L.root).length >= 2 ? leaves(L.root).find((x) => x !== keep) : undefined;
  if (!out) return;
  park(out);
  L.root = remove(L.root, out) ?? L.root;
  if (L.active === out) L.active = keep;
  L.exhibitsHidden = false;
}

function place(p: Leaf, dir: Dir, before: boolean, ratio = 0.5) {
  if (!L.root) return showAlone(p); // nothing on screen to go beside (D88)
  makeRoom(L.active);
  L.root = splitAt(L.root, L.active, dir, p, before, ratio);
  L.active = p;
  L.zoomed = false;
  render();
  p.focus();
  save();
}

function split(dir: Dir, before = false) {
  // A browser with no shells: the new pane beside is a New tab page.
  if (!hasShells()) return void splitExhibit(dir, before);
  const from = termNow()?.pane || undefined;
  const p = new Pane(hooks, fontSize);
  place(p, dir, before);
  requestAnimationFrame(() => void openPane(p, undefined, from));
}

/** Ctrl+Shift+T, or a repo's + in the sidebar: a new shell, alone, in `cwd` or where the
 * terminal in use is. */
function newTerminal(cwd?: string, command?: string, host?: string) {
  // A browser with no shells: a new tab is the New tab page, as a browser's is.
  if (!hasShells()) return showAlone(new ExhibitPane(exhibitHooks, null));
  const from = cwd || host ? undefined : termNow()?.pane || undefined;
  const p = new Pane(hooks, fontSize);
  showAlone(p, () => openPane(p, undefined, from, cwd, command, host));
}

/** Show a shell (from the sidebar, or moving through them by key): focus it if it's on
 * screen, else show its split view, else show it alone. */
function showTerminal(id: number) {
  const on = terms().find((p) => p.pane === id);
  if (on) {
    if (L.zoomed && L.active !== on) {
      L.zoomed = false;
      render();
    }
    on.focus();
    return;
  }
  const s = findSplit(`t${id}`);
  if (s) return showSplit(s.id, s.at);
  const { p, open } = makeLeaf(id);
  showAlone(p, open);
}

/** Move through the shells, in the daemon's order. */
function cycleTerminal(delta: number | null, index?: number) {
  if (!live.length) return;
  const at = termNow();
  const i = at ? live.findIndex((l) => l.pane === at.pane) : -1;
  const to = delta === null ? (index === 8 ? live.length - 1 : index!) : (i + delta + live.length) % live.length;
  if (live[to]) showTerminal(live[to].pane);
}

/** Ctrl+Shift+E, like tty7's side panel: hide this view's exhibit panes, or bring them back
 * where they were; with none, open one on the left (making a split view). */
function toggleExhibits() {
  const all = onScreen();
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

/** Show an exhibit: focus it if it's on screen, else show its split view. Otherwise a click
 * in the sidebar shows it alone, and a `notify` (a notification, a second launch, the
 * command line) shows it in the exhibit pane on screen if there is one, beside the work. */
function openExhibit(id: string, notify = false) {
  const on = exhibits().find((p) => p.exhibit === id);
  if (on) {
    unhide();
    if (L.zoomed && L.active !== on) {
      L.zoomed = false;
      render();
    }
    on.focus();
    return;
  }
  const s = findSplit(`e${id}`);
  if (s) return showSplit(s.id, s.at);
  const p = notify ? (L.active?.kind === 'exhibit' ? L.active : exhibits()[0]) : undefined;
  if (p) {
    unhide();
    p.show(id);
    p.focus();
    save();
    tellSidebar();
    return;
  }
  showAlone(reuse({ exhibit: id }) ?? new ExhibitPane(exhibitHooks, id));
}

/** Take `p` off screen; `kill` ends its shell (on purpose), otherwise it exited, is gone, or
 * just leaves this view (its shell keeps running, alone in the sidebar). Nothing here ever
 * closes the window (D88). */
function closePane(p: Leaf, kill: boolean) {
  if (!onScreen().includes(p)) {
    // A warm one (its shell ended, or was ended from the sidebar).
    drop(p, kill);
    void refreshLive();
    return;
  }
  const rest = remove(L.root, p);
  if (kill) drop(p, true);
  else park(p);
  const exited = p.kind === 'term' && p.exited;
  if (!rest) {
    // The only pane: show another shell (one on the same machine first, D63), else the
    // exhibit pane last shown, else the empty state. The window stays either way (D88).
    const host = p.kind === 'term' ? paneHost(p) : null;
    const others = live.filter((l) => l.pane !== (p.kind === 'term' ? p.pane : -1));
    const other = others.find((l) => (l.host ?? null) === host) ?? others[0];
    L.root = null!;
    L.active = null!;
    cur = null;
    // A shell that's gone leaves its split views now, not at the next poll.
    if (p.kind === 'term' && (exited || kill)) splits = splits.flatMap((s) => prune(s, (x) => x !== p.pane));
    if (other) {
      showTerminal(other.pane);
      if (exited) guardAfterExit(p as Pane);
      return;
    }
    const ex = [...warm].reverse().find((x): x is ExhibitPane => x.kind === 'exhibit' && x !== p && !!x.exhibit);
    if (ex?.exhibit) return openExhibit(ex.exhibit);
    const view = splits[0];
    if (view) return showSplit(view.id);
    return showEmpty();
  }
  L.root = rest;
  if (L.active === p) L.active = leaves(rest)[0];
  L.zoomed = false;
  // Hidden exhibit panes come back when no shell is left beside them.
  if (L.exhibitsHidden && (!exhibits().length || !terms().length)) L.exhibitsHidden = false;
  render();
  L.active.focus();
  if (exited) guardAfterExit(p as Pane);
  save();
  void refreshLive();
}

/** The SSH host a shell is on (M5), or null for one on this computer. */
const paneHost = (p: Pane) => p.host ?? (isRemote(p.pane) ? (hostOf(p.pane)?.alias ?? null) : null);

/** `gone` exited and the shell now active took its place: the Ctrl+D that ended `gone`, pressed
 * again or still on its way, mustn't end this one too (the user's remote shell ended, and their
 * next Ctrl+D ended the local shell put in its place, the last one, which closed the app). */
function guardAfterExit(gone: Pane) {
  const now = L.active;
  if (now?.kind !== 'term' || now === gone) return;
  const was = paneHost(gone);
  const is = paneHost(now);
  const here = is ? `a shell on ${is}` : 'a shell on this computer';
  now.guardEof(was && was !== is ? `The shell on ${was} ended. This is ${here}.` : 'That shell ended. This is another one.');
}

function rects(): Map<Leaf, Rect> {
  return new Map(shown().map((p) => [p, p.el.getBoundingClientRect()]));
}

function run(a: Action) {
  // Nothing on screen (D88): what acts on a pane has nothing to act on; a split or an
  // exhibit pane beside it starts alone instead.
  if (!L.active) {
    if (a.do === 'split') return newTerminal();
    if (a.do === 'exhibit' || a.do === 'toggleExhibits') return showAlone(new ExhibitPane(exhibitHooks, null));
    if (['closePane', 'focus', 'cyclePane', 'maximize', 'copy', 'paste', 'find', 'prompt', 'findAgain'].includes(a.do)) return;
  }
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
    case 'needsYou': {
      const next = needsYouNext(L.active?.kind === 'term' ? L.active.pane : null);
      if (next !== null) showTerminal(next);
      return;
    }
    // With tabs on top, these move through the bar's tabs as they show there (shells, split
    // views and exhibits of the project in view), not through every shell the daemon has.
    case 'tab':
      if (tellBar({ type: 'bartab', delta: a.delta })) return;
      return cycleTerminal(a.delta);
    case 'tabAt':
      if (tellBar({ type: 'bartab', index: a.index })) return;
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
        pasteInto(p).catch((e) => console.error('paste failed', e));
      }
      return;
    case 'find':
      if (L.active.kind === 'term') L.active.openFind();
      return;
    case 'prompt':
      if (L.active.kind === 'term') L.active.jumpPrompt(a.way);
      return;
    case 'findAgain':
      if (L.active.kind === 'term') L.active.findAgain(a.way);
      return;
    case 'newExhibit':
    case 'newAgent':
      // The sidebar has the dialog and the agents; show it so the dialog is seen.
      if (a.do === 'newExhibit') toggleSidebar(true);
      sidebar.contentWindow?.postMessage({ arteffectHost: 1, type: a.do === 'newExhibit' ? 'newexhibit' : 'newagent', index: a.do === 'newAgent' ? a.index : 0 }, sidebarOrigin);
      return;
    case 'github':
      sidebar.contentWindow?.postMessage({ arteffectHost: 1, type: 'github' }, sidebarOrigin);
      return;
    case 'diagnose':
      invoke<string>('term_diagnose', { report: { at: new Date().toISOString(), size: [innerWidth, innerHeight], dpr: devicePixelRatio, panes: edges() } })
        .then((path) => termNow()?.term.write(`\r\n\x1b[2m[diagnostics written to ${path}]\x1b[0m\r\n`))
        .catch((e) => console.error(e));
      return;
    case 'font':
      fontSize = a.delta === null ? settings.fontSize : Math.min(40, Math.max(8, fontSize + a.delta));
      try {
        if (a.delta === null) localStorage.removeItem(FONT_KEY);
        else localStorage.setItem(FONT_KEY, String(fontSize));
      } catch {}
      for (const p of allTerms()) p.setFontSize(fontSize);
      return;
  }
}

// --- Saving and restoring ----------------------------------------------------------------

interface SavedSplit {
  root: unknown;
  active?: number;
  exhibitsHidden?: boolean;
}
/** v2 (D31): the split views, and what's on screen (a split view's index, or one thing). */
interface Saved {
  v?: 2;
  splits?: SavedSplit[];
  current?: number | { split: number } | { alone: unknown };
  /** v1 (D29 and before): one layout, saved as the current tab of a list of tabs. */
  tabs?: SavedSplit[];
}

/** What a leaf saves as: its daemon pane id (none until open), or its exhibit. */
function toSaved(p: Leaf): SavedLeaf | null {
  return p.kind === 'term' ? p.pane || null : { exhibit: p.exhibit };
}

function save() {
  commit();
  const ix = cur === null ? -1 : splits.findIndex((s) => s.id === cur);
  const out: Saved = {
    v: 2,
    splits: splits.map(({ root, active, exhibitsHidden }) => ({ root, active, ...(exhibitsHidden ? { exhibitsHidden } : {}) })),
    // Nothing on screen (the empty state): no current, so the next start shows a shell.
    ...(ix >= 0 ? { current: { split: ix } } : L.active ? { current: { alone: toSaved(L.active) } } : {}),
  };
  try {
    localStorage.setItem(layoutKey, JSON.stringify(out));
  } catch {}
}

function loadSaved(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(layoutKey) ?? 'null');
    if (s && typeof s === 'object') return s;
  } catch {}
  return null;
}

/** The split views and what was on screen, from what was saved: shells that ended drop out,
 * and a shell or exhibit in two split views stays in the first. */
function restore(saved: Saved | null): { split: number } | { alone: SavedLeaf } | null {
  const alive = new Set(live.map((l) => l.pane));
  const keep = (x: SavedLeaf) => typeof x !== 'number' || alive.has(x);
  const views = saved?.v === 2 ? (saved.splits ?? []) : saved?.tabs ? [saved.tabs[typeof saved.current === 'number' ? saved.current : 0] ?? saved.tabs[0]] : [];
  const ids: (number | null)[] = [];
  for (const s of views) {
    const t = s && parse(s.root);
    const r = t && mapLeaves(t, (x) => (keep(x) ? x : null));
    if (!r || r.kind !== 'split') {
      ids.push(null);
      // A v1 layout of one pane is what was on screen.
      if (r && saved?.v !== 2) return { alone: r.pane };
      continue;
    }
    const v: SplitView = { id: nextSplit++, root: r, active: Math.max(0, Math.min(Number(s.active) || 0, leaves(r).length - 1)), ...(s.exhibitsHidden ? { exhibitsHidden: true } : {}) };
    splits.push(v);
    ids.push(v.id);
  }
  splits = firstWins(splits);
  const c = saved?.current;
  if (saved?.v === 2 && c && typeof c === 'object') {
    if ('split' in c) {
      const id = ids[c.split];
      if (id != null && splits.some((s) => s.id === id)) return { split: id };
    } else if ('alone' in c) {
      const a = c.alone;
      if (typeof a === 'number' && alive.has(a)) return { alone: a };
      if (a && typeof a === 'object' && typeof (a as { exhibit?: unknown }).exhibit === 'string') return { alone: { exhibit: (a as { exhibit: string }).exhibit } };
    }
  }
  if (saved?.v !== 2 && ids[0] != null) return { split: ids[0] };
  return null;
}

function loadJson(key: string): object {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function loadNumber(key: string): number | null {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

// --- Remote hosts (M5) -----------------------------------------------------------------

/** The watched host a remote pane id belongs to (its slot, above bit 40). */
const hostOf = (pane: number) => hosts.find((h) => h.slot === Math.floor(pane / 2 ** 40));
const hostConnected = (pane: number) => hostOf(pane)?.link.state === 'connected';

function savedHosts(): string[] {
  const v = loadJson(HOSTS_KEY) as unknown;
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function rememberHost(alias: string) {
  const list = savedHosts();
  if (list.includes(alias)) return;
  try {
    localStorage.setItem(HOSTS_KEY, JSON.stringify([...list, alias]));
  } catch {}
}

/** Start watching a host (+ menu › Shell on…, or Retry): connect, installing after the consent. */
async function watchHost(alias: string) {
  rememberHost(alias);
  try {
    await invoke('term_host_connect', { alias });
  } catch (e) {
    console.error(e);
  }
  await refreshLive();
}

async function forgetHost(alias: string) {
  try {
    localStorage.setItem(HOSTS_KEY, JSON.stringify((savedHosts()).filter((a) => a !== alias)));
  } catch {}
  await invoke('term_host_forget', { alias }).catch(() => {});
  await refreshLive();
}

async function refreshConfigHosts() {
  try {
    const r = await invoke<{ config: ConfigHost[] }>('term_hosts');
    configHosts = r.config;
    tellSidebar();
  } catch {}
}

/** Hosts that have had shells while watched, and those watched again at start (saved). */
const hadShells = new Set<string>();
const releasing = new Set<string>();

/** A host whose last shell is gone (exited, ended, or not there at start) leaves the sidebar,
 * and nothing keeps a link to it any more (D63). One being connected for its first shell
 * stays: that shell counts from the moment it's asked for (openPane). Its server stays
 * installed over there. */
function releaseEmptyHosts() {
  for (const h of hosts) {
    if (h.link.state !== 'connected' || releasing.has(h.alias)) continue;
    // A remote exhibit on screen holds its host too (D78): it shows through that host's link.
    const n = live.filter((l) => l.host === h.alias).length + allTerms().filter((p) => !p.exited && paneHost(p) === h.alias).length + exhibits().filter((p) => remoteOf(p.exhibit)?.alias === h.alias).length;
    if (n) {
      hadShells.add(h.alias);
      continue;
    }
    if (!hadShells.has(h.alias)) continue;
    hadShells.delete(h.alias);
    releasing.add(h.alias);
    void forgetHost(h.alias).finally(() => releasing.delete(h.alias));
  }
}

/** Remote shells whose link dropped, and their next attempt. */
const lostPanes = new Map<Pane, { n: number; timer: number }>();
/** Attempts before a lost shell reads as disconnected (then only Retry, or its host coming back). */
const RECONNECTS = 5;

/** A remote shell lost its link (or couldn't attach at start): try again with backoff,
 * showing "reconnecting n" over it, then "disconnected" with a Retry button (D60). */
function reconnect(p: Pane, why: string) {
  const was = lostPanes.get(p);
  if (was) clearTimeout(was.timer);
  const n = (was?.n ?? 0) + 1;
  const name = p.host ?? hostOf(p.pane)?.alias ?? (IN_APP ? 'the host' : 'this computer');
  if (n > RECONNECTS) {
    lostPanes.set(p, { n, timer: 0 });
    p.setStrip(`Disconnected from ${name}${why ? `: ${why}` : ''}`, true, { label: 'Retry', run: () => retryHost(p) });
    return;
  }
  p.setStrip(`Reconnecting to ${name}… (${n})`);
  const timer = window.setTimeout(async () => {
    try {
      await p.reopen();
      lostPanes.delete(p);
      p.setStrip(null);
    } catch (e) {
      // The host answered, and the shell is gone (it ended while we were away): close it.
      if (/no such pane/i.test(String(e))) {
        lostPanes.delete(p);
        p.exited = true;
        return closePane(p, false);
      }
      reconnect(p, String(e));
    }
  }, Math.min(1000 * 2 ** (n - 1), 8000));
  lostPanes.set(p, { n, timer });
}

/** Shells another client took over (D97): they keep their strip until taken back. */
const takenPanes = new Set<Pane>();

/** Another window of this app, or another computer on the same daemon, attached to this
 * shell: say so, and offer it back. Never taken back by itself (that would fight the other
 * client for it, every reconnect). */
function takenOver(p: Pane) {
  const was = lostPanes.get(p);
  if (was) clearTimeout(was.timer);
  lostPanes.delete(p);
  takenPanes.add(p);
  const host = p.host ?? (isRemote(p.pane) ? hostOf(p.pane)?.alias : undefined);
  p.setStrip(`Taken over: this shell${host ? ` on ${host}` : ''} is open in another window or on another computer`, false, { label: 'Take back', run: () => void takeBack(p) });
}

async function takeBack(p: Pane) {
  p.setStrip('Taking it back…');
  try {
    await p.reopen();
    takenPanes.delete(p);
    p.setStrip(null);
    p.focus();
  } catch (e) {
    takenPanes.delete(p);
    if (/no such pane/i.test(String(e))) {
      p.exited = true;
      return closePane(p, false);
    }
    if (isRemote(p.pane)) return reconnect(p, String(e));
    takenPanes.add(p);
    p.setStrip(`Couldn't take it back: ${String(e)}`, true, { label: 'Take back', run: () => void takeBack(p) });
  }
}

/** A shell taken over that ended over there: its view goes too (a host that is down can't
 * say, so a remote one waits for its host). */
function dropEndedTaken(alive: Set<number>) {
  for (const p of [...takenPanes]) {
    if (!allTerms().includes(p) || p.exited) {
      takenPanes.delete(p);
      continue;
    }
    if (alive.has(p.pane) || (isRemote(p.pane) && !hostConnected(p.pane))) continue;
    takenPanes.delete(p);
    p.exited = true;
    closePane(p, false);
  }
}

function retryHost(p: Pane) {
  const alias = p.host ?? hostOf(p.pane)?.alias;
  lostPanes.set(p, { n: 0, timer: 0 });
  if (alias) void watchHost(alias);
  reconnect(p, '');
}

/** The hosts' states arrived: ask about installs, and pick lost shells back up as their
 * host comes back. */
function onHosts() {
  // Remote exhibit panes follow their host's link and viewer (D78).
  setHosts(hosts, (alias) => void watchHost(alias), (alias, mode) => askArteffect(alias, mode));
  for (const h of hosts) if (h.hostkey) askHostKey(h.hostkey);
  for (const h of hosts) if (h.ask) askInstall(h.ask);
  for (const h of hosts) if (h.update) askUpdate(h.alias, h.update);
  for (const h of hosts) if (h.link.state === 'connected' && h.viewer?.state === 'ready' && h.viewer.older) offerArteffectUpdate(h.alias, h.viewer.older);
  arteffectProgress?.();
  for (const [p, st] of lostPanes) {
    if (!allTerms().includes(p)) {
      clearTimeout(st.timer);
      lostPanes.delete(p);
      continue;
    }
    // Given up, and the host is reachable again: try once more now.
    if (st.n > RECONNECTS && hostConnected(p.pane)) {
      lostPanes.set(p, { n: 0, timer: 0 });
      reconnect(p, '');
    }
  }
  // A shell whose host poller has news: a live link clears no strip by itself (the pane's
  // own reopen does), but a host that is down says so on its shells that haven't noticed yet.
  for (const p of allTerms()) {
    if (!isRemote(p.pane) || lostPanes.has(p) || takenPanes.has(p)) continue;
    const h = hostOf(p.pane);
    if (h && h.link.state === 'disconnected') p.setStrip(`${h.alias} is unreachable${h.error ? `: ${h.error}` : ''}`, true, { label: 'Retry', run: () => void watchHost(h.alias) });
    else if (h && h.link.state === 'reconnecting') p.setStrip(`Reconnecting to ${h.alias}… (${h.link.n ?? 1})`);
    else p.setStrip(null);
  }
}

/** Text for innerHTML: every character HTML gives meaning to, in text or a quoted attribute. */
function escapeHtml(v: unknown): string {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** An SSH host's key isn't in ~/.ssh/known_hosts (or is under another algorithm): show its
 * fingerprint and ask, as ssh does on a first connect; trusting adds it to known_hosts. A key
 * that changed is refused, as OpenSSH refuses it: the dialog only explains, and how to
 * clear the old key if the change is expected. One dialog per question (or changed key). */
const keyAsked = new Set<string>();
function askHostKey(a: HostKeyAsk) {
  const once = a.changed ? `changed ${a.host} ${a.fingerprint}` : `ask ${a.id}`;
  if (keyAsked.has(once)) return;
  keyAsked.add(once);
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  const box = el('div', undefined, 'consent');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  const inner = el('div', undefined, 'box');
  const dl = el('dl');
  const row = (k: string, v: string) => dl.append(el('dt', k), el('dd', v));
  row('Host', a.target);
  row('Key type', a.algorithm);
  if (a.changed) {
    inner.append(
      el('h2', `${a.host}'s host key has changed`),
      el('p', `The key ${a.target} sent isn't the one in ~/.ssh/known_hosts. That happens when the server was reinstalled or its keys were rotated, but it can also mean someone is intercepting the connection, so arteffect won't connect.`),
    );
    row('Key on file', a.old_fingerprint ?? '');
    row('Key now', a.fingerprint);
    inner.append(dl, el('p', 'If you expected the change, remove the old key in a terminal, then retry the host:'));
    inner.append(el('pre', `ssh-keygen -R ${/^[\w.:-]+$/.test(a.target) ? a.target : `'${a.target.replace(/'/g, `'\\''`)}'`}`, 'cmd'));
  } else {
    inner.append(
      el('h2', `Trust ${a.host}'s host key?`),
      el('p', a.known_as ? `${a.target} is in ~/.ssh/known_hosts with a ${a.known_as} key, but sent a ${a.algorithm} key this time. Check that this fingerprint is the server's before you trust it.` : `This is the first connection to ${a.target}. Check that this fingerprint is the server's before you trust it. Trusting adds the key to ~/.ssh/known_hosts.`),
    );
    row('Fingerprint', a.fingerprint);
    inner.append(dl);
  }
  const buttons = el('div', undefined, 'row');
  const no = el('button', a.changed ? 'Close' : 'Cancel', 'no');
  no.type = 'button';
  buttons.append(no);
  let go: HTMLButtonElement | null = null;
  if (!a.changed) {
    go = el('button', 'Trust and connect', 'go');
    go.type = 'button';
    buttons.append(go);
  }
  inner.append(buttons);
  box.append(inner);
  const done = (accept: boolean) => {
    box.remove();
    void invoke('term_host_key_answer', { id: a.id, accept }).catch(() => {});
    (L.active ?? termNow())?.focus();
  };
  no.onclick = () => done(false);
  if (go) go.onclick = () => done(true);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') done(false);
  });
  document.body.append(box);
  no.focus();
}

/** Install consent (D59): what goes where, from where, and its sha256, before anything is
 * written on the host. One dialog per question. */
const asked = new Set<number>();
function askInstall(a: NonNullable<HostState['ask']>) {
  if (asked.has(a.id)) return;
  asked.add(a.id);
  const box = document.createElement('div');
  box.className = 'consent';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
  const row = (k: string, v: string) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`;
  box.innerHTML =
    `<div class="box"><h2>Install arteffect's session server on ${escapeHtml(a.host)}?</h2>` +
    `<p>Remote shells run in arteffect's own server on that machine. It goes in its own folder, apart from anything else there (tty7's server included), and nothing else is changed.</p>` +
    `<dl>${row('Host', a.host)}${row('Installs to', a.path)}${row('From', a.source)}${row('Size', mb(a.size))}${row('SHA-256', a.sha256)}</dl>` +
    `<div class="row"><button type="button" class="no">Cancel</button><button type="button" class="go">Install</button></div></div>`;
  const done = (approve: boolean) => {
    box.remove();
    void invoke('term_install_answer', { id: a.id, approve }).catch(() => {});
    (L.active ?? termNow())?.focus();
  };
  box.querySelector<HTMLButtonElement>('.go')!.onclick = () => done(true);
  box.querySelector<HTMLButtonElement>('.no')!.onclick = () => done(false);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') done(false);
  });
  document.body.append(box);
  box.querySelector<HTMLButtonElement>('.no')!.focus();
}

/** Server update (D69): the host runs an older build of our server than this app would put
 * there. Asked once per new build ("Not now" is remembered for that build); updating restarts
 * the server there, so the dialog names every shell that ends. */
const UPDATES_KEY = 'arteffect.terminal.serverUpdates.notNow';
let updateOpen = false;
function askUpdate(alias: string, u: NonNullable<HostState['update']>) {
  const key = `${alias} ${u.new_sha256}`;
  let notNow: string[] = [];
  try {
    notNow = JSON.parse(localStorage.getItem(UPDATES_KEY) ?? '[]');
  } catch {}
  if (updateOpen || notNow.includes(key) || document.querySelector('.consent')) return;
  updateOpen = true;
  const esc = escapeHtml;
  const box = document.createElement('div');
  box.className = 'consent';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
  const row = (k: string, v: string) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`;
  const n = u.shells.length;
  const shells = n
    ? `<p><b>Updating restarts it, and ${n === 1 ? 'the shell' : `the ${n} shells`} it runs on ${esc(alias)} will end:</b></p><ul class="ending">${u.shells.map((s) => `<li>${esc(s.title || `shell ${s.pane % 2 ** 40}`)}</li>`).join('')}</ul>`
    : `<p>No shells run there now, so nothing ends.</p>`;
  box.innerHTML =
    `<div class="box"><h2>Update arteffect's session server on ${esc(alias)}?</h2>` +
    `<p>${esc(alias)} runs another build of arteffect's server than this app would install. It keeps that one until you update it.</p>` +
    `<dl>${row('Running', u.old_exe)}${row('SHA-256', u.old_sha256)}${row('New build', u.source)}${row('Size', mb(u.size))}${row('SHA-256', u.new_sha256)}</dl>` +
    shells +
    `<p class="err" hidden></p>` +
    `<div class="row"><button type="button" class="no">Not now</button><button type="button" class="go">${n ? 'Update and end shells' : 'Update'}</button></div></div>`;
  const close = () => {
    box.remove();
    updateOpen = false;
    (L.active ?? termNow())?.focus();
  };
  const go = box.querySelector<HTMLButtonElement>('.go')!;
  const no = box.querySelector<HTMLButtonElement>('.no')!;
  no.onclick = () => {
    try {
      localStorage.setItem(UPDATES_KEY, JSON.stringify([...notNow.filter((k) => !k.startsWith(`${alias} `)), key]));
    } catch {}
    close();
  };
  go.onclick = async () => {
    go.disabled = no.disabled = true;
    go.textContent = 'Updating…';
    // A shell of that host on screen: open a new one there once it's back, so the person stays put.
    const here = L.active?.kind === 'term' && paneHost(L.active) === alias;
    try {
      await invoke('term_host_update', { alias });
      close();
      await watchHost(alias);
      if (here) newTerminal(undefined, undefined, alias);
    } catch (e) {
      const err = box.querySelector<HTMLParagraphElement>('.err')!;
      err.hidden = false;
      err.textContent = `The update failed: ${String(e)}`;
      go.remove();
      no.disabled = false;
      no.textContent = 'Close';
      no.onclick = close;
    }
  };
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !no.disabled) no.click();
  });
  document.body.append(box);
  no.focus();
}

/** arteffect itself on a host, for remote exhibits (D83-D86): the same consent as the server
 * install (D59). The dialog opens at once and fills in when the app has packed its own arteffect
 * and asked the host which Node installs it has: what goes where (tarball, size, sha256), which
 * Node and npm (the one the agents in the app's shells there run under first, with why), the
 * exact npm command, and `arteffect setup` there only if ticked (off by default). */
let arteffectProgress: (() => void) | null = null;
const ARTEFFECT_KEY = 'arteffect.terminal.arteffectUpdates.notNow';
const UP_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
const TO_ICON = '<svg class="to" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
type Older = NonNullable<NonNullable<HostState['viewer']>['older']>;
/** One short confirm: what changes (the host's build, then this app's) and one button. What goes
 * where (tarball, sha256, paths), which Node and npm, and the exact command stay one click away
 * under Details. `older` is set when the app offers the update by itself (D85): its Cancel is
 * "Not now", remembered per host and this app's build. */
function askArteffect(alias: string, mode: 'install' | 'update', older?: Older) {
  if (document.querySelector('.consent')) return;
  const esc = escapeHtml;
  const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
  const row = (k: string, v: string) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`;
  const short = (b?: { version: string; commit?: string | null } | null) => (b ? (b.commit ? b.commit.slice(0, 7) : b.version) : '');
  const verb = mode === 'update' ? 'Update' : 'Install';
  // older.why reads "build a910de3 there, 95db07d here" or "arteffect 0.1.0 there, 0.2.0 here".
  const m = older && /^(build|arteffect) (\S+) there, (\S+) here$/.exec(older.why);
  const vs = (there: string, here: string) =>
    `<div><small>On ${esc(alias)}</small><code>${esc(there)}</code></div>${TO_ICON}<div class="new"><small>This app</small><code>${esc(here)}</code></div>`;
  const lead =
    mode === 'update'
      ? `${esc(alias)} has an older arteffect than this app. Its exhibits keep working while it updates.`
      : `Exhibits on ${esc(alias)} need arteffect there. This app installs its own copy.`;
  const box = document.createElement('div');
  box.className = 'consent arteffect';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.innerHTML =
    `<div class="box"><div class="hd"><span class="mk">${UP_ICON}</span><div><h2>${verb} arteffect on ${esc(alias)}?</h2><p>${lead}</p></div></div>` +
    `<div class="vs"${m ? '' : ' hidden'}>${m ? vs(m[2], m[3]) : ''}</div>` +
    `<label class="setup"><input type="checkbox" name="setup"><span>Also connect the agents on ${esc(alias)} to arteffect</span></label>` +
    `<p class="status">Getting ready…</p><p class="err" hidden></p>` +
    `<div class="row"><details class="more"><summary>Details</summary></details><button type="button" class="no">${older ? 'Not now' : 'Cancel'}</button><button type="button" class="go" disabled>${verb}</button></div>` +
    `<div class="more-body" hidden></div></div>`;
  const status = box.querySelector<HTMLParagraphElement>('.status')!;
  const err = box.querySelector<HTMLParagraphElement>('.err')!;
  const go = box.querySelector<HTMLButtonElement>('.go')!;
  const no = box.querySelector<HTMLButtonElement>('.no')!;
  const more = box.querySelector<HTMLDetailsElement>('.more')!;
  const body = box.querySelector<HTMLDivElement>('.more-body')!;
  const setup = box.querySelector<HTMLLabelElement>('.setup')!;
  more.ontoggle = () => (body.hidden = !more.open);
  let busy = false;
  const close = () => {
    box.remove();
    arteffectProgress = null;
    (L.active ?? termNow())?.focus();
  };
  const fail = (e: unknown) => {
    err.hidden = false;
    err.textContent = String(e);
    status.hidden = true;
    busy = false;
    no.disabled = false;
    no.textContent = 'Close';
  };
  no.onclick = () => {
    if (busy) return;
    if (older && no.textContent === 'Not now')
      try {
        localStorage.setItem(`${ARTEFFECT_KEY}.${alias}`, older.key);
      } catch {}
    close();
  };
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !busy) no.click();
    // Return is Update, unless a control of its own has focus (Details, the boxes, a button).
    else if (e.key === 'Enter' && !(e.target as Element).closest('button, summary, input') && !go.disabled && go.isConnected) go.click();
  });
  document.body.append(box);
  // The box takes focus, not a button: no focus ring on open, and Return still updates.
  const panel = box.querySelector<HTMLDivElement>('.box')!;
  panel.tabIndex = -1;
  panel.focus();
  type NodeRow = { node: string; version: string; npm: string | null; prefix: string | null; reasons: string[]; problem: string | null; command: string; arteffect: { bin: string; build: { version: string; commit?: string | null } } | null };
  type Plan = {
    local: { version: string; commit?: string | null; checkout: boolean; root: string; npm?: { note: string; same: boolean; latest?: string | null } | null } | null;
    localError?: string | null;
    packed: { file: string; name: string; size: number; sha256: string };
    copyTo: string;
    nodes: NodeRow[];
    pick: number | null;
    viewer: { bin: string; node: string; build?: { version: string; commit?: string | null } | null } | null;
    scratch?: string | null;
  };
  invoke<Plan>('term_arteffect_plan', { alias })
    .then((plan) => {
      if (!box.isConnected) return;
      const l = plan.local;
      if (!m && l && plan.viewer?.build) {
        const v = box.querySelector<HTMLDivElement>('.vs')!;
        v.innerHTML = vs(short(plan.viewer.build), short(l));
        v.hidden = false;
      }
      const build = l ? `${l.version}${l.commit ? ` (${l.commit.slice(0, 7)}${l.checkout ? ', a source build' : ''})` : ''}` : 'unknown';
      const now = plan.viewer ? `${plan.viewer.bin}${plan.viewer.build ? ` (${plan.viewer.build.version}${plan.viewer.build.commit ? ` ${plan.viewer.build.commit.slice(0, 7)}` : ''})` : ''}` : 'none found';
      const nodes = plan.nodes
        .map((n, i) => {
          const why = n.reasons.join('; ');
          const has = n.arteffect ? ` · has arteffect ${n.arteffect.build.version}` : '';
          return `<label class="node${n.problem ? ' off' : ''}"><input type="radio" name="node" value="${i}"${n.problem ? ' disabled' : ''}${i === plan.pick ? ' checked' : ''}><span><code>${esc(n.node)}</code> Node ${esc(n.version || '?')}${esc(has)}<br><small>${esc(n.problem ? `Can't use: ${n.problem}` : why)}</small></span></label>`;
        })
        .join('');
      body.innerHTML =
        `<dl>${row('Package', `${plan.packed.name} (${mb(plan.packed.size)})`)}${row('SHA-256', plan.packed.sha256)}${row('This app\'s arteffect', build)}${row('From', plan.packed.file)}${row('Copies to', plan.copyTo)}${row(`Runs now on ${alias}`, now)}</dl>` +
        (l?.npm ? `<p>${esc(l.npm.note)}</p>` : '') +
        (plan.scratch ? `<p><b>Scratch home ${esc(plan.scratch)}:</b> installs go into its .npm-global, not a real Node.</p>` : '') +
        (plan.nodes.length ? `<h3>Node and npm on ${esc(alias)}</h3><div class="nodes">${nodes}</div>` : '') +
        `<h3>Runs there</h3><pre class="cmd"></pre>` +
        `<p>npm fetches arteffect's dependencies from the npm registry there; nothing is compiled. Connecting the agents runs <code>arteffect setup --yes</code> there, which writes their MCP server and hook configs in your home.</p>`;
      if (!plan.nodes.length) {
        fail(`${alias} has no Node with npm. arteffect needs Node 22 or newer: install one there (e.g. nvm install 22), then try again.`);
        return;
      }
      const cmd = body.querySelector<HTMLPreElement>('.cmd')!;
      const chosen = () => {
        const r = body.querySelector<HTMLInputElement>('input[name=node]:checked');
        return r ? plan.nodes[Number(r.value)] : null;
      };
      const show = () => {
        const n = chosen();
        cmd.textContent = n ? n.command : '(pick a Node)';
        go.disabled = !n;
        status.hidden = !!n;
        status.textContent = n ? '' : 'Pick a Node under Details.';
      };
      body.querySelectorAll<HTMLInputElement>('input[name=node]').forEach((r) => (r.onchange = show));
      show();
      go.onclick = async () => {
        const n = chosen();
        if (!n) return;
        busy = true;
        go.disabled = no.disabled = true;
        (setup.querySelector('input') as HTMLInputElement).disabled = true;
        go.textContent = `${verb === 'Update' ? 'Updating' : 'Installing'}…`;
        err.hidden = true;
        status.hidden = false;
        status.textContent = 'Starting…';
        arteffectProgress = () => {
          const p = hosts.find((h) => h.alias === alias)?.installing;
          if (!p) return;
          status.textContent = p.phase === 'uploading' ? `Copying to ${alias}: ${mb(p.done)} of ${mb(p.total)}` : p.phase === 'installing' ? `Installing with npm…` : 'Packing…';
        };
        try {
          await invoke<{ bin: string; version: string; setup?: string | null }>('term_arteffect_install', { alias, node: n.node, setup: !!setup.querySelector<HTMLInputElement>('input')?.checked });
          arteffectProgress = null;
          status.textContent = `Done. ${alias} is on this app's arteffect now.`;
          try {
            localStorage.removeItem(`${ARTEFFECT_KEY}.${alias}`);
          } catch {}
          busy = false;
          go.remove();
          no.disabled = false;
          no.textContent = 'Close';
          void watchHost(alias);
          setTimeout(() => box.isConnected && close(), 2500);
        } catch (e) {
          go.textContent = verb;
          go.disabled = false;
          (setup.querySelector('input') as HTMLInputElement).disabled = false;
          fail(`The ${verb.toLowerCase()} didn't finish: ${String(e)}`);
        }
      };
    })
    .catch((e) => box.isConnected && fail(`Couldn't get ready: ${String(e)}`));
}

/** The host's arteffect runs but is older than this app's (D85): offered, never automatic, like a
 * server update (D69). "Not now" is remembered per host and this app's build. */
function offerArteffectUpdate(alias: string, older: Older) {
  try {
    if (localStorage.getItem(`${ARTEFFECT_KEY}.${alias}`) === older.key) return;
  } catch {}
  askArteffect(alias, 'update', older);
}

async function main() {
  if (!IN_APP) {
    // Phones: the single-page viewer has a layout for small screens; this window doesn't.
    if (matchMedia('(max-width: 700px)').matches) return location.replace('/?view=classic' + location.hash);
    document.title = 'arteffect';
  }
  // In a browser (no app): exhibits only. The page and the viewer frames hide what needs a shell.
  document.body.classList.toggle('browser', !IN_APP);
  if (IN_APP) acceptDrops();
  // macOS: the window has no title bar (main.rs); its buttons sit over the sidebar's top row.
  document.body.classList.toggle('overlay', IN_APP && navigator.userAgent.includes('Mac'));
  // Ways back to a hidden sidebar: the bar over the panes on macOS, a strip at their left edge
  // elsewhere; each names the key.
  const k = boundKeys().sidebar;
  for (const id of ['showside', 'sideedge']) {
    const b = document.getElementById(id)!;
    b.onclick = () => {
      toggleSidebar(true);
      (L.active ?? termNow())?.focus();
    };
    b.title = k ? `Show the sidebar (${keyLabel(k)})` : 'Show the sidebar';
  }
  try {
    const r = await invoke<{ dir: string; panes: Live[] }>('term_panes');
    live = r.panes;
    layoutKey = `arteffect.terminal.layout.v1:${r.dir}`;
  } catch (e) {
    console.error(e); // No daemon: the new shell below shows the error in its pane.
  }
  const first = restore(loadSaved());
  const v = await viewer();
  if (first && 'split' in first) showSplit(first.split);
  else if (first && typeof first.alone === 'number') showTerminal(first.alone);
  else if (first && first.alone && typeof first.alone !== 'number' && first.alone.exhibit) openExhibit(first.alone.exhibit);
  else if (live[0]) showTerminal(live[0].pane);
  // In a browser, a link to an exhibit (just below) is the first thing shown.
  else if (IN_APP) newTerminal();
  // A browser starts on the New tab page rather than leaving a new shell behind every visit.
  else if (!v.open) showAlone(new ExhibitPane(exhibitHooks, null));
  if (v.open) openExhibit(v.open, true);
  if (v.url) {
    viewerUrl = v.url;
    const url = v.url.replace('embed=1', 'embed=list');
    sidebarOrigin = new URL(url).origin;
    sidebar.src = url;
    let hidden = false;
    try {
      hidden = localStorage.getItem(SIDEBAR_KEY) === '0';
    } catch {}
    toggleSidebar(!hidden);
    void whatsNewAfterUpdate();
    // Once the window has settled: the switcher's page, ready for its first open.
    setTimeout(warmSwitcher, 1200);
  } else {
    document.body.classList.add('no-sidebar', 'no-viewer');
  }
  if (hasShells()) setInterval(() => void refreshLive(), 2000);
  if (!IN_APP) return;
  // The SSH hosts watched last time, and ~/.ssh/config's hosts for the + menu (M5).
  for (const alias of savedHosts()) {
    // Watched again for its shells: if none are left over there, it goes (D63).
    hadShells.add(alias);
    void invoke('term_host_connect', { alias }).catch(() => {});
  }
  void refreshConfigHosts();
  setInterval(() => void refreshConfigHosts(), 30000);
  const bench = await invoke<{ file: string; rounds: number; split: boolean; hold: number } | null>('term_bench_config');
  await new Promise((r) => requestAnimationFrame(r));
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
