/**
 * The New tab page of the workbench's tabs on top (design: exhibits/new-tab-page, direction A).
 *
 * The bar's + menu's first item (New tab) opens a New tab: a prompt to make an exhibit (the New exhibit
 * composer from create.ts), a row of starts (Terminal, each agent, Live app), and the project's
 * exhibits as cards to open in the tab or beside the tab you came from. With All projects it lists
 * the projects first, and picking one drills the page into it.
 *
 * The page is drawn by the bar's own frame: while it shows, the frame covers the window (barpop,
 * as a menu does) and the page fills it below the bar. The app keeps showing whatever was on
 * screen underneath, so the New tab needs nothing from the app: choosing anything on it asks the
 * app the same way the bar does, and the New tab goes.
 *
 * Runs inside the viewer's page script with its globals (state, prefs, NX, toHost, BAR, bar,
 * paintBar, nxComposerHtml...). A String.raw template: never a dollar sign followed by a brace.
 */

export const NTP_CSS = /* css */ `
  #ntp { display: none; }
  body.tbar.ntpon #ntp { position: fixed; left: 0; right: 0; top: 44px; bottom: 0; z-index: 5; display: block; overflow: auto; background: var(--bg); box-shadow: inset 0 0.5px 0 var(--hair); scrollbar-width: thin; }
  body.tbar.ntpon .toast { z-index: 60; }
  /* In the sidebar layout an exhibit pane with nothing in it is a New tab page too: it fills the
     pane, over the pane's own top bar (no "Choose an exhibit" tab). */
  body.embed.ntpon #ntp { position: fixed; inset: 0; z-index: 5; display: block; overflow: auto; background: var(--bg); scrollbar-width: thin; }
  body.embed.ntpon #top { visibility: hidden; }
  body.embed.ntpon .toast { z-index: 60; }
  .nt-close { all: unset; position: absolute; top: 10px; right: 10px; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 7px; color: var(--faint); transition: background-color 180ms var(--fade), color 180ms var(--fade); }
  .nt-close:hover { background: var(--row-hover); color: var(--fg); transition-duration: 70ms; }
  .nt-close:focus-visible { box-shadow: 0 0 0 1.5px var(--accent); }
  #ntp .nt-col { width: min(880px, calc(100% - 64px)); margin: 0 auto; padding: 68px 0 72px; }
  #ntp .nt-swap { animation: nt-in 300ms var(--move); }
  @keyframes nt-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  .nt-crumb { display: flex; align-items: center; justify-content: center; gap: 2px; height: 28px; margin-bottom: 10px; color: var(--muted); font-size: 13px; }
  .nt-crumb button { all: unset; display: inline-flex; align-items: center; gap: 7px; height: 26px; padding: 0 8px 0 6px; border-radius: 7px; transition: background-color 180ms var(--fade), color 180ms var(--fade); }
  .nt-crumb button:hover { background: var(--row-hover); color: var(--fg); transition-duration: 70ms; }
  .nt-crumb button:focus-visible { box-shadow: 0 0 0 1.5px var(--accent); }
  .nt-crumb .here { color: var(--fg); font-weight: 600; cursor: default; }
  .nt-crumb .here:hover { background: none; }
  .nt-crumb .sl { color: var(--faint); opacity: .7; padding: 0 2px; }
  .nt-av { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 50%; background: var(--row-hover); color: var(--soft); font-size: 10px; font-weight: 600; text-transform: uppercase; }
  .nt-av svg { width: 11px; height: 11px; }
  #ntp h1 { margin: 0 0 22px; text-align: center; font-size: 27px; font-weight: 600; letter-spacing: -0.022em; color: var(--fg); }
  #ntp h1 .q { color: var(--muted); font-weight: 500; }
  /* The New exhibit composer, as one card: the prompt, then its pills with the send button. */
  #ntp #nxroot { width: min(640px, 100%); box-sizing: border-box; margin: 0 auto; padding: 14px 12px 10px 16px; border-radius: 16px; background: var(--panel); box-shadow: var(--isle); transition: box-shadow 200ms var(--fade); }
  #ntp #nxroot:focus-within { box-shadow: var(--isle), 0 0 0 3.5px color-mix(in srgb, var(--accent) 18%, transparent); }
  #ntp .nx-comp, #ntp .nx-comp:focus-within { padding: 0; border-radius: 0; background: none; box-shadow: none; }
  #ntp .nx-send { position: absolute; right: -2px; top: calc(100% + 6px); }
  #ntp .nx-opts { margin: 6px 74px 0 -6px; }
  #ntp .nx-att { border-radius: 50%; }
  #ntp .nx-ta textarea, #ntp .nx-hl { font-size: 15px; }
  #ntp .nx-go { border-radius: 50%; }
  .nt-acts { display: flex; justify-content: center; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
  .nt-act { all: unset; display: inline-flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px 0 10px; border-radius: 9px; color: var(--soft); font-size: 12.5px; box-shadow: inset 0 0 0 1px var(--line); transition: background-color 180ms var(--fade), color 180ms var(--fade), box-shadow 180ms var(--fade); }
  .nt-act:hover { background: var(--panel); color: var(--fg); box-shadow: var(--lift); transition-duration: 70ms; }
  .nt-act:focus-visible { box-shadow: inset 0 0 0 1px var(--line), 0 0 0 2px var(--bg), 0 0 0 3.5px var(--accent); }
  .nt-act[aria-pressed="true"] { background: var(--panel); color: var(--fg); box-shadow: inset 0 0 0 1.5px var(--accent); }
  .nt-act .ti { display: flex; color: var(--muted); }
  .nt-act .ti svg { width: 16px; height: 16px; }
  .nt-act .lg { display: inline-flex; width: 16px; height: 16px; border-radius: 4px; overflow: hidden; }
  .nt-act .lg img, .nt-act .lg svg { width: 16px; height: 16px; }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .nt-act .lg img[src*="opencode"] { filter: invert(1); } }
  :root[data-theme="dark"] .nt-act .lg img[src*="opencode"] { filter: invert(1); }
  .nt-acts .vs { width: 1px; height: 16px; align-self: center; margin: 0 4px; background: var(--sep); }
  .nt-sec { margin-top: 60px; }
  .nt-sh { display: flex; align-items: center; gap: 8px; height: 30px; margin: 0 2px 10px; }
  .nt-sh h3 { margin: 0; font-size: 13px; font-weight: 600; letter-spacing: -0.003em; color: var(--fg); }
  .nt-seg { margin-left: auto; display: flex; gap: 1px; padding: 2px; border-radius: 8px; background: var(--row-hover); }
  .nt-seg button { all: unset; height: 24px; padding: 0 10px; border-radius: 6px; font-size: 12px; color: var(--muted); transition: background-color 180ms var(--fade), color 180ms var(--fade); }
  .nt-seg button:hover { color: var(--fg); }
  .nt-seg button[aria-pressed="true"] { background: var(--panel); color: var(--fg); box-shadow: var(--lift); }
  .nt-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px 12px; }
  @media (max-width: 900px) { .nt-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  @media (max-width: 680px) { .nt-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .nt-card { position: relative; padding: 6px; border-radius: 13px; cursor: default; transition: background-color 180ms var(--fade), box-shadow 180ms var(--fade); }
  .nt-card:hover, .nt-card:focus-within { background: var(--panel); box-shadow: var(--lift); transition-duration: 70ms; }
  .nt-card > a { position: absolute; inset: 0; border-radius: inherit; }
  .nt-card > a:focus-visible { outline: none; box-shadow: 0 0 0 1.5px var(--accent); }
  .nt-th { position: relative; aspect-ratio: 16 / 10.5; border-radius: 8px; overflow: hidden; background: var(--panel); pointer-events: none; }
  .nt-th::before { content: ""; position: absolute; inset: 0; z-index: 1; border-radius: inherit; box-shadow: inset 0 0 0 1px var(--line); }
  .nt-cn { display: flex; align-items: center; gap: 7px; padding: 9px 4px 1px; font-weight: 500; letter-spacing: -0.003em; color: var(--fg); pointer-events: none; }
  .nt-cn .n { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nt-cm { display: flex; align-items: center; gap: 6px; padding: 2px 4px 3px; color: var(--faint); font-size: 12px; white-space: nowrap; pointer-events: none; }
  .nt-cm .n { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .nt-cm .intab { margin-left: auto; display: inline-flex; align-items: center; gap: 5px; color: var(--muted); }
  .nt-cm .intab i { width: 5px; height: 5px; border-radius: 50%; background: var(--live); }
  .nt-cacts { position: absolute; z-index: 2; right: 12px; top: 12px; display: flex; gap: 4px; opacity: 0; transform: translateY(-2px); transition: opacity 140ms var(--fade), transform 200ms var(--move); }
  .nt-card:hover .nt-cacts, .nt-card:focus-within .nt-cacts { opacity: 1; transform: none; }
  .nt-cb { all: unset; display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 8px; border-radius: 7px; background: var(--panel); color: var(--fg); font-size: 12px; font-weight: 500; box-shadow: var(--lift); }
  .nt-cb:hover, .nt-cb:focus-visible { background: var(--accent); color: var(--on-accent); }
  .nt-cb svg { width: 12px; height: 12px; }
  /* Thumbnails: each kind drawn small, in a colour of its own. */
  .nt-tp { position: absolute; inset: 9% 10%; display: flex; flex-direction: column; gap: 7%; }
  .nt-tp .h { height: 11%; width: 52%; border-radius: 3px; background: var(--fg); opacity: .78; }
  .nt-tp .s { height: 6%; width: 70%; border-radius: 3px; background: var(--faint); opacity: .35; }
  .nt-tp .r { flex: 1; display: grid; grid-template-columns: repeat(3, 1fr); gap: 6%; }
  .nt-tp .r i { border-radius: 4px; background: var(--bg); box-shadow: inset 0 0 0 1px var(--line); }
  .nt-tp .r i:nth-child(2) { background: color-mix(in srgb, var(--nt-c) 16%, var(--panel)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--nt-c) 45%, transparent); }
  .nt-tb { position: absolute; inset: 0; background-color: var(--bg); background-image: radial-gradient(circle, color-mix(in srgb, var(--fg) 14%, transparent) 0.8px, transparent 1px); background-size: 9px 9px; }
  .nt-tb i { position: absolute; border-radius: 3px; background: var(--panel); box-shadow: 0 0 0 0.5px var(--sep), 0 1px 3px rgb(0 0 0 / 8%); }
  .nt-tb i::before { content: ""; position: absolute; left: 12%; right: 30%; top: 14%; height: 9%; border-radius: 2px; background: color-mix(in srgb, var(--nt-c) 65%, transparent); }
  .nt-tb i::after { content: ""; position: absolute; left: 12%; right: 12%; top: 34%; height: 6%; border-radius: 2px; background: var(--line); box-shadow: 0 9px 0 var(--line); }
  .nt-td { position: absolute; inset: 0; background: #1b1d29; padding: 11% 12%; display: flex; flex-direction: column; justify-content: flex-end; gap: 6%; }
  .nt-td .k { height: 6%; width: 26%; border-radius: 2px; background: var(--nt-c); }
  .nt-td .l { height: 11%; width: 74%; border-radius: 3px; background: #f2f2f0; opacity: .92; }
  .nt-td .l + .l { width: 52%; }
  .nt-tpic { position: absolute; inset: 0; background: radial-gradient(120% 90% at 18% 110%, color-mix(in srgb, var(--nt-c) 85%, #000) 0 30%, transparent 31%), radial-gradient(70% 70% at 78% 26%, color-mix(in srgb, var(--nt-c) 30%, #fff) 0 22%, transparent 23%), linear-gradient(160deg, color-mix(in srgb, var(--nt-c) 22%, #fff), color-mix(in srgb, var(--nt-c) 55%, #fff)); }
  .nt-t3 { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: radial-gradient(70% 80% at 50% 45%, color-mix(in srgb, var(--nt-c) 12%, var(--panel)), var(--bg)); color: var(--nt-c); }
  .nt-t3 svg { width: 42%; height: auto; }
  .nt-tdata { position: absolute; inset: 12% 10%; display: grid; grid-template-rows: repeat(5, 1fr); gap: 5%; }
  .nt-tdata i { border-radius: 2px; background: var(--line); }
  .nt-tdata i:first-child { background: color-mix(in srgb, var(--nt-c) 55%, transparent); }
  .nt-shot { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: top center; background: var(--panel); opacity: 0; transition: opacity 220ms var(--fade); }
  .nt-shot.on { opacity: 1; transition: none; }
  .nt-shot.in { opacity: 1; }
  /* Projects, with All projects */
  .nt-pgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
  .nt-pc { all: unset; position: relative; display: flex; flex-direction: column; gap: 12px; padding: 14px 14px 12px; border-radius: 13px; box-shadow: inset 0 0 0 1px var(--line); transition: background-color 180ms var(--fade), box-shadow 180ms var(--fade); }
  .nt-pc:hover, .nt-pc:focus-visible { background: var(--panel); box-shadow: var(--lift); transition-duration: 70ms; }
  .nt-pc .t { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .nt-pc .nt-av { width: 26px; height: 26px; font-size: 12px; }
  .nt-pc .nm { font-weight: 600; letter-spacing: -0.006em; color: var(--fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nt-pc .t > span:nth-child(2) { min-width: 0; }
  .nt-pc .go { margin-left: auto; display: flex; color: var(--faint); opacity: 0; transform: translateX(-3px); transition: opacity 140ms var(--fade), transform 200ms var(--move); }
  .nt-pc:hover .go { opacity: 1; transform: none; }
  .nt-pc .st { display: flex; align-items: center; gap: 6px; color: var(--muted); font-size: 12px; }
  .nt-pc .st .w { color: var(--warn); }
  .nt-pc .st .sd { position: static; width: 6px; height: 6px; border-radius: 50%; }
  .nt-pc .st .sd.working { background: var(--accent); }
  .nt-pc .st .sd.needs { background: var(--warn); }
  .nt-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 44px 16px 48px; border-radius: 14px; box-shadow: inset 0 0 0 1px var(--line); color: var(--muted); text-align: center; }
  .nt-empty b { color: var(--fg); font-weight: 600; }
  .nt-ideas { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 12px; }
  .nt-idea { all: unset; height: 28px; padding: 0 11px; border-radius: 14px; background: var(--row-hover); color: var(--soft); font-size: 12.5px; line-height: 28px; }
  .nt-idea:hover, .nt-idea:focus-visible { background: var(--press); color: var(--fg); }
  /* The live board row inside the composer (Kind: Live board) */
  .nt-live { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 8px 0 2px -2px; padding-top: 8px; border-top: 1px solid var(--line); font-size: 12px; color: var(--muted); }
  .nt-live .rt { all: unset; height: 24px; padding: 0 8px; border-radius: 7px; background: var(--row-hover); color: var(--soft); font: 12px/24px ui-monospace, "SF Mono", Menlo, monospace; }
  .nt-live .rt:hover, .nt-live .rt:focus-visible { background: var(--press); color: var(--fg); }
  .nt-live .sz { display: flex; gap: 2px; margin-left: auto; }
  .nt-live .sz button { all: unset; height: 24px; padding: 0 8px; border-radius: 7px; color: var(--muted); }
  .nt-live .sz button[aria-pressed="true"] { background: var(--panel); color: var(--fg); box-shadow: var(--lift); }
  .nt-live .app { flex-basis: 100%; color: var(--faint); }
  /* Another machine (M5): Shell on another machine under the starts; a machine's link and its arteffect on a machine's page. */
  .nt-hosts { display: flex; justify-content: center; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 12px; color: var(--faint); font-size: 12px; }
  .nt-hosts .nt-act { height: 26px; padding: 0 10px 0 8px; font-size: 12px; }
  .nt-hosts .nt-act .ti svg { width: 14px; height: 14px; }
  .nt-host { display: flex; justify-content: center; align-items: center; flex-wrap: wrap; gap: 8px; margin: 0 auto 18px; max-width: 640px; color: var(--muted); font-size: 12.5px; text-align: center; }
  .nt-host .ld { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #c27a12; }
  .nt-host .ld.ok { background: #3f9a52; }
  .nt-host .ld.down { background: #c43c3c; }
  .nt-host button { all: unset; height: 24px; padding: 0 9px; border-radius: 7px; color: var(--soft); box-shadow: inset 0 0 0 1px var(--line); font-size: 12px; }
  .nt-host button:hover, .nt-host button:focus-visible { background: var(--panel); color: var(--fg); box-shadow: var(--lift); }
  .nt-host button.go { background: var(--accent); color: var(--on-accent); box-shadow: none; }
  .nt-note { width: min(640px, 100%); box-sizing: border-box; margin: 0 auto; padding: 16px; border-radius: 16px; box-shadow: inset 0 0 0 1px var(--line); color: var(--muted); text-align: center; }
  .nt-pc .st .ld { width: 6px; height: 6px; border-radius: 50%; background: #c27a12; }
  .nt-pc .st .ld.down { background: #c43c3c; }
  /* The New tab's own tab in the bar */
  .wtab.wnt > .ti { color: var(--faint); }
  .wtab.wnt[aria-current="true"] > .ti { color: var(--accent); }
`;

export const NTP_JS = String.raw`
// ---- the New tab page of the tabs-on-top bar (src/viewer/newtab.ts) ----------------------------
// ntp.open: the bar has a New tab; ntp.on: it's on screen. at: the page's project (a repo path,
// LOOSE, or '' for All projects), apart from the window's. from: the tab you came from (for Beside).
// target: the composer's project ('' for this computer's library, else a repo@host). sig: what the page last drew from.
const ntp = { open: false, on: false, at: '', from: null, filter: 'all', live: null, liveFor: null, liveSizes: ['desktop'], swap: false, saw: null, target: null, sig: '' };
const NT_I = {
  tab: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2.25"/><path d="M8 5.75v4.5M5.75 8h4.5"/></svg>',
  open: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.25H3.75a1.5 1.5 0 0 0-1.5 1.5v7.5a1.5 1.5 0 0 0 1.5 1.5h7.5a1.5 1.5 0 0 0 1.5-1.5V10M9.25 2.25h4.5v4.5M13.5 2.5 7.5 8.5"/></svg>',
  beside: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2"/><path d="M8 2.75v10.5"/></svg>',
  right: '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5"/></svg>',
  live: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2"/><path d="M1.75 5.75h12.5"/><circle cx="11.5" cy="10" r="1.25" fill="currentColor" stroke="none"/></svg>',
  box: '<svg viewBox="0 0 120 120" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M60 14 104 38v46L60 108 16 84V38z" fill="color-mix(in srgb, currentColor 10%, transparent)"/><path d="M16 38 60 62 104 38M60 62v46"/></svg>',
};
const NT_COLORS = ['#4f5bd5', '#0ea5e9', '#16a34a', '#f59e0b', '#db2777', '#c2410c', '#0d9488', '#7c3aed'];
const ntColor = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return NT_COLORS[h % NT_COLORS.length]; };
/** The look of an exhibit's card: page, board, deck, picture, 3d or data. */
function ntLook(a) {
  if (a.kind === 'deck' || a.type === 'slides') return 'deck';
  if (a.type === 'canvas') return 'board';
  if (a.type === 'svg' || a.type === 'image' || a.type === 'mermaid') return 'picture';
  if (a.type === 'cad') return '3d';
  if (a.type === 'data') return 'data';
  return 'page';
}
const NT_LOOKS = { board: 'Boards', page: 'Pages', deck: 'Decks', picture: 'Pictures', '3d': '3D', data: 'Data' };
/** Previews already shown once, so a repaint draws them at once instead of fading them in again. */
const ntSeen = new Set();
/** The exhibit's real preview over its drawn placeholder: it fades in once it loads, and a card whose preview can't be drawn keeps the placeholder. */
function ntShot(a) {
  const src = '/api/exhibits/' + encodeURIComponent(a.id) + '/thumb?v=' + (a.version ? encodeURIComponent(a.version) : 'latest&t=' + encodeURIComponent(a.updatedAt || ''));
  return '<img class="nt-shot' + (ntSeen.has(src) ? ' on' : '') + '" data-src="' + esc(src) + '" alt="" fetchpriority="low" decoding="async">';
}
// A cold thumbnail waits for a browser render. Match the two render slots
// and leave connections free for navigation, even in a large grid.
let ntObserver = null;
const ntWaiting = new Set(), ntLoading = new Set();
function ntStopShots() {
  if (ntObserver) ntObserver.disconnect();
  ntObserver = null;
  ntWaiting.clear();
  for (const im of ntLoading) im.removeAttribute('src');
  ntLoading.clear();
}
function ntPumpShots() {
  while (ntObserver && ntLoading.size < 2 && ntWaiting.size) {
    const im = ntWaiting.values().next().value;
    ntWaiting.delete(im);
    ntObserver.unobserve(im);
    ntLoading.add(im);
    im.src = im.dataset.src;
  }
}
function ntWatchShots(root) {
  if (!paneVisible) return;
  ntObserver = new IntersectionObserver((entries, observer) => {
    if (ntObserver !== observer) return;
    for (const e of entries) {
      if (e.isIntersecting) ntWaiting.add(e.target);
      else ntWaiting.delete(e.target);
    }
    ntPumpShots();
  }, { root, rootMargin: '160px 0px' });
  for (const im of root.querySelectorAll('.nt-shot:not([src])')) ntObserver.observe(im);
}
function ntThumb(a) {
  // Previews are this computer's viewer's; another machine's exhibit keeps its drawn placeholder (D95).
  if (a.host) return ntDrawn(a);
  return ntDrawn(a).replace(/<\/div>$/, ntShot(a) + '</div>');
}
function ntDrawn(a) {
  const l = ntLook(a);
  const st = ' style="--nt-c:' + ntColor(a.id) + '"';
  if (l === 'board') return '<div class="nt-th"' + st + '><div class="nt-tb">' + [[8, 18, 26, 50], [38, 18, 26, 50], [68, 18, 24, 32], [68, 56, 24, 30]].map((r) => '<i style="left:' + r[0] + '%;top:' + r[1] + '%;width:' + r[2] + '%;height:' + r[3] + '%"></i>').join('') + '</div></div>';
  if (l === 'deck') return '<div class="nt-th"' + st + '><div class="nt-td"><div class="k"></div><div class="l"></div><div class="l"></div></div></div>';
  if (l === 'picture') return '<div class="nt-th"' + st + '><div class="nt-tpic"></div></div>';
  if (l === '3d') return '<div class="nt-th"' + st + '><div class="nt-t3">' + NT_I.box + '</div></div>';
  if (l === 'data') return '<div class="nt-th"' + st + '><div class="nt-tdata"><i></i><i></i><i></i><i></i><i></i></div></div>';
  return '<div class="nt-th"' + st + '><div class="nt-tp"><div class="h"></div><div class="s"></div><div class="r"><i></i><i></i><i></i></div></div></div>';
}
/** A project's name as the bar shows it. */
function ntName(key) {
  if (!key) return 'All projects';
  if (key === LOOSE) return 'Loose';
  const r = state.repos.find((x) => x.path === key);
  if (r) return r.name;
  const mk = parseMachineKey(key);
  return mk ? machineLabel(mk) : key.split('/').filter(Boolean).pop();
}
const ntAv = (key) => key ? projectDisc(ntName(key), repoAt(key), 'nt-av')
  : '<span class="nt-av" aria-hidden="true">' + ALL_PROJECTS_MARK + '</span>';
/** The exhibits of a project ('' for every project), newest first. Another machine's (an
 * <id>@<alias> from that host's viewer, M5) are its repo@host's or its host's, as in the sidebar. */
function ntExhibits(key) {
  return state.exhibits.filter((a) => a.type !== 'github' && (!key || barKeyOfEx(a) === (key === LOOSE ? '' : key)))
    .sort((x, y) => String(y.updatedAt || '').localeCompare(String(x.updatedAt || '')));
}
/** The page's project when it is on another machine: { alias, repo } (repo null for the host itself), else null. */
const ntMk = () => (ntp.at ? parseMachineKey(ntp.at) : null);
/** A watched host whose arteffect runs and is reachable: a repo@host's New exhibit is made there (D89). */
function ntHostReady(alias) {
  const mc = machineOf(MACHINE + alias);
  return !!(mc && mc.link.state === 'connected' && mc.viewer && mc.viewer.state === 'ready');
}
/** Where something made here on this computer goes: the page's project, else the window's, else
 * the first repo. A window scoped to another machine counts as none here: All projects starts on
 * this computer (D95). */
function ntFolder() {
  const k = ntp.at || (parseMachineKey(state.repoFilter) ? null : state.repoFilter);
  if (k === LOOSE) return '';
  if (k && !parseMachineKey(k)) return k;
  return state.repos.length ? state.repos[0].path : '';
}
/** The composer makes the exhibit where the page is: this computer's library, or a repo@host's
 * through that host's viewer (NX.remote, as the sidebar's repo@host + does, D89). Kept as the
 * page moves; a prompt typed already stays. */
async function ntTarget(fresh) {
  const mk = ntMk();
  const key = mk && mk.repo && ntHostReady(mk.alias) ? ntp.at : '';
  const same = key ? !!NX.remote && NX.remote.alias === mk.alias && NX.remote.folder === mk.repo : !NX.remote;
  if (!fresh && ntp.target === key && NX.draft && same) return;
  ntp.target = key;
  const prompt = NX.draft ? NX.draft.prompt : '';
  if (!key) {
    if (NX.remote || !NX.draft) { NX.remote = null; NX.draft = nxNewDraft(prompt); }
    NX.draft.folder = ntFolder();
    return;
  }
  const alias = mk.alias, folder = mk.repo;
  NX.remote = { alias, folder, opts: null };
  NX.draft = nxNewDraft(prompt);
  NX.draft.folder = folder;
  let opts = null;
  try { opts = await api('/api/remote/new?alias=' + encodeURIComponent(alias)); }
  catch (e) { if (ntp.target === key && NX.remote && NX.remote.alias === alias) { NX.draft.err = 'Couldn’t ask ' + alias + ': ' + e.message; if (ntp.on) nxPaintComposer(); } return; }
  if (ntp.target !== key || !NX.remote || NX.remote.alias !== alias) return;
  const known = (opts.folders || []).find((x) => x.path === folder);
  NX.remote.opts = { kinds: opts.kinds, agents: opts.agents || [], folders: [known ? { ...known } : { path: folder, name: baseName(folder), display: folder }] };
  const typed = NX.draft.prompt;
  NX.draft = nxNewDraft(typed);
  NX.draft.folder = folder;
  if (ntp.on) nxPaintComposer();
}
const ntTabOf = (id) => !EMBED && (state.alone === 'e' + id || state.splits.some((v) => v.members.some((m) => m.exhibit === id)) || prefs.barOpen.includes(id));

// ---- show, hide, close ----
function ntpShow() {
  if (!BAR()) return nxOpen();
  closePlus();
  closeBarMore();
  if (!ntp.open) {
    ntp.open = true;
    ntp.at = state.repoFilter || '';
    ntp.filter = 'all';
    ntp.swap = true;
    ntp.target = null;
    // The tab on screen now, for Beside.
    const cur = (bar.entries || []).find((x) => (x.v ? x.v.current : state.alone === x.key));
    const act = cur && cur.v ? cur.v.members.find((m) => m.active) || cur.v.members[0] : null;
    ntp.from = cur ? (cur.v ? memberKey(act) : cur.key) : state.alone;
  }
  ntp.on = true;
  ntp.saw = state.alone + '|' + state.splits.map((v) => v.id + ':' + !!v.current).join(',');
  document.body.classList.add('ntpon');
  // A draft from the sidebar's repo@host dialog isn't this page's.
  if (!NX.draft || (NX.remote && ntp.target === null)) { NX.remote = null; NX.draft = nxNewDraft(''); }
  ntTarget(ntp.target === null);
  paintBar();
  ntpPaint(true);
  setBarPop(barPopNow());
  ntLiveLoad();
  ntGhLoad();
}
/** Leave the New tab on screen for another tab (it stays in the bar). */
function ntpHide() {
  if (!ntp.on) return;
  ntp.on = false;
  ntStopShots();
  document.body.classList.remove('ntpon');
  if ($('#ntp')) $('#ntp').innerHTML = '';
  if (!LIST) return;
  paintBar();
  setBarPop(barPopNow());
}
/** An exhibit pane with nothing in it (the sidebar layout, ?embed=1): the New tab page fills the
 * pane instead of a "Choose an exhibit" tab. Picking an exhibit shows it in this pane; the rest
 * asks the app, as the bar's New tab does. Painted again as the list changes. */
function ntpPane() {
  if (ntp.on) { const q = $('#nxq'); return ntpPaint(!!q && document.activeElement === q); }
  ntp.open = ntp.on = true;
  // An exhibit pane knows nothing of other machines (their shells and exhibits are the
  // sidebar's): a sidebar scoped to one shows All projects here (D95).
  // A pane opened from a project's + (?at=) starts on that project.
  const at = QS.get('at');
  ntp.at = at || (parseMachineKey(state.repoFilter) ? '' : state.repoFilter || '');
  ntp.filter = 'all';
  ntp.swap = true;
  ntp.from = null;
  document.body.classList.add('ntpon');
  NX.remote = null;
  if (!NX.draft) NX.draft = nxNewDraft('');
  NX.draft.folder = ntFolder();
  ntp.target = '';
  ntpPaint(true);
  ntLiveLoad();
  ntGhLoad();
}
/** The page moves to a project ('' for All projects). */
function ntGo(at) {
  ntp.at = at; ntp.swap = true; ntp.filter = 'all';
  ntTarget();
  ntp.live = null;
  // A New tab that stepped aside loads these again when it comes back (ntpShow).
  if (!ntp.on) return;
  ntLiveLoad(); ntGhLoad();
  ntpPaint();
}
/** The window's project changed (the switcher, the page's own crumb, another frame): an open New
 * tab follows it, so the page and the switcher never disagree. A pane knows nothing of other
 * machines, so one of those is All projects there (D95). */
function ntFollow(f) {
  if (!ntp.open) return;
  const at = EMBED && parseMachineKey(f || '') ? '' : f || '';
  if (at !== ntp.at) ntGo(at);
}
/** The New tab goes: closed, or it became what was picked on it. */
function ntpClose() {
  ntp.open = false;
  ntp.live = null;
  ntpHide();
  paintBar();
}

// ---- the page ----
function ntpPaint(focus) {
  const root = $('#ntp');
  if (!root || !ntp.on) return;
  const at = ntp.at;
  const crumb = '<div class="nt-crumb">' + (at
    ? '<button type="button" data-ntat="" title="Every project">' + ntAv('') + 'All projects</button><span class="sl" aria-hidden="true">/</span><button type="button" class="here" aria-current="page">' + ntAv(at) + esc(ntName(at)) + '</button>'
    : '<button type="button" class="here" aria-current="page">' + ntAv('') + 'All projects</button>') + '</div>';
  const mk = ntMk();
  // On another machine (M5): what the sidebar's repo@host or host group and its + offer (D95).
  const remoteMake = !!(mk && mk.repo && ntp.target === at);
  const head = mk && !mk.repo ? 'What should we do on <span class="q">' + esc(mk.alias) + '</span>?'
    : at ? 'What should we make in <span class="q">' + esc(ntName(at)) + '</span>?' : 'What should we make?';
  // In a browser (no app around it) there are no shells to start agents or terminals in.
  const agents = (mk && !remoteMake) || BROWSER ? [] : (nxO() && nxO().agents) || [];
  const where = ntFolder();
  const wname = mk ? ntName(at) : where ? ntName(where) : 'your home folder';
  const acts = '<div class="nt-acts">' +
    (NOTERM ? '' : '<button type="button" class="nt-act" data-ntact="term" title="' + esc(mk && !mk.repo ? 'A shell on ' + mk.alias : 'A shell in ' + wname) + '"><span class="ti">' + TERM_ICON + '</span>Terminal</button>') +
    agents.map((a) => '<button type="button" class="nt-act" data-ntagent="' + esc(a.agent) + '" title="Start a ' + esc(a.name) + ' session in ' + esc(wname) + '"><span class="lg">' + nxLogo(a.agent) + '</span>' + esc(a.name) + '</button>').join('') +
    (!NOTERM && ((!mk && ntLiveOk()) || ntGh()) ? '<span class="vs" aria-hidden="true"></span>' : '') +
    (!mk && ntLiveOk() ? '<button type="button" class="nt-act" data-ntact="live" aria-pressed="' + (nxKind(NX.draft) === 'live') + '" title="A live board of a page of your running app"><span class="ti">' + NT_I.live + '</span>Live app</button>' : '') +
    // The project's GitHub Dashboard (github-dash.ts), when it's on GitHub and gh is installed.
    (ntGh() ? '<button type="button" class="nt-act" data-ntact="github" title="' + esc(ntGh().slug + '’s pull requests and issues') + '"><span class="ti">' + GH_I.mark + '</span>GitHub</button>' : '') +
    '</div>' +
    // Shell on another machine: the SSH hosts of ~/.ssh/config, as the sidebar's top + lists them (D66).
    (!mk && state.sshHosts.length ? '<div class="nt-hosts"><span>Shell on another machine</span>' + state.sshHosts.map((h) => '<button type="button" class="nt-act" data-nthost="' + esc(h.alias) + '" title="' + esc('A shell on ' + h.label + ' (from ~/.ssh/config)') + '"><span class="ti">' + TERM_ICON + '</span>' + esc(h.alias) + '</button>').join('') + '</div>' : '');
  // The composer, where it can make something: here, or a repo@host whose arteffect runs.
  const make = !mk || remoteMake ? '<div id="nxroot" data-rows="2" data-ph="' + esc(ntPlaceholder()) + '"></div>'
    : '<div class="nt-note">' + esc(mk.repo ? 'New exhibits in ' + ntName(at) + ' are made on ' + mk.alias + ', by its arteffect, once it runs there.' : 'New exhibits on ' + mk.alias + ' go in one of its repos: pick one below, or open a shell in one.') + '</div>';
  let lower = '';
  if (!at) {
    const counts = new Map(state.repos.map((r) => [r.path, 0]));
    for (const a of state.exhibits) {
      if (a.host || a.type === 'github') continue;
      const path = repoOf(a);
      const key = counts.has(path) ? path : LOOSE;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    // Other machines' groups after this computer's repos, Loose last (the sidebar's order of kinds).
    const loose = counts.has(LOOSE) ? counts.get(LOOSE) : null;
    counts.delete(LOOSE);
    for (const [k, n] of ntMachineCounts()) counts.set(k, n);
    if (loose != null) counts.set(LOOSE, loose);
    lower = ntProjects('Projects', counts);
    const recent = ntExhibits('').slice(0, 8);
    if (recent.length) lower += ntCards('Recent', recent, true);
  } else {
    const all = ntExhibits(at);
    // A host's own page lists its repo@host groups to go into.
    if (mk && !mk.repo) { const subs = new Map([...ntMachineCounts()].filter(([k]) => k !== at && parseMachineKey(k).alias === mk.alias)); if (subs.size) lower += ntProjects('Repos on ' + mk.alias, subs); }
    if (!all.length) lower += mk ? (mk.repo ? '<div class="nt-sec"><div class="nt-empty"><b>No exhibits in ' + esc(ntName(at)) + ' yet</b>' + (remoteMake ? '<span>Describe one above: an agent makes it on ' + esc(mk.alias) + '.</span>' : '') + '</div></div>' : '')
      : '<div class="nt-sec"><div class="nt-empty"><b>No exhibits in ' + esc(ntName(at)) + ' yet</b><span>Describe one above, or start from one of these.</span><div class="nt-ideas">' +
      ['A landing page with three hero directions', 'A board of the signup flow, every state', 'A diagram of how the app fits together'].map((x) => '<button type="button" class="nt-idea" data-ntidea="' + esc(x) + '">' + esc(x) + '</button>').join('') + '</div></div></div>';
    else {
      const looks = ['all'].concat(Object.keys(NT_LOOKS).filter((l) => all.some((a) => ntLook(a) === l)));
      if (!looks.includes(ntp.filter)) ntp.filter = 'all';
      const shown = all.filter((a) => ntp.filter === 'all' || ntLook(a) === ntp.filter);
      const seg = looks.length > 2 ? '<div class="nt-seg" role="group" aria-label="Kind">' + looks.map((l) => '<button type="button" data-ntfilter="' + l + '" aria-pressed="' + (ntp.filter === l) + '">' + (l === 'all' ? 'All' : NT_LOOKS[l]) + '</button>').join('') + '</div>' : '';
      lower += ntCards('Exhibits', shown, false, all.length, seg);
    }
  }
  const scroll = root.scrollTop;
  ntStopShots();
  root.innerHTML = (EMBED ? '<button type="button" class="nt-close" data-ntclose aria-label="Close this pane" title="Close this pane">' + I.x + '</button>' : '') +
    '<div class="nt-col' + (ntp.swap ? ' nt-swap' : '') + '">' + crumb + '<h1>' + head + '</h1>' + (mk ? ntHostRow(mk.alias) : '') +
    make + acts + lower + '</div>';
  if (!ntp.swap) root.scrollTop = scroll;
  ntp.swap = false;
  ntp.sig = ntSig();
  if (focus && $('#nxroot')) $('#nxroot').dataset.autofocus = '1';
  nxPaintComposer();
  ntWatchShots(root);
}
/** Each other machine's groups, as the sidebar has them: repo@host and host keys of its shells
 * and exhibits, and a watched host with neither yet. Their exhibit counts. */
function ntMachineCounts() {
  const m = new Map();
  for (const t of state.terms) if (t.host) { const k = barKeyOfTerm(t); if (!m.has(k)) m.set(k, 0); }
  for (const a of state.exhibits) if (a.host) { const k = barKeyOfEx(a); m.set(k, (m.get(k) || 0) + (a.type === 'github' ? 0 : 1)); }
  for (const mc of state.machines) if (![...m.keys()].some((k) => parseMachineKey(k).alias === mc.alias)) m.set(machineKey(mc.alias), 0);
  return m;
}
function ntProjects(title, counts) {
  return '<div class="nt-sec"><div class="nt-sh"><h3>' + esc(title) + '</h3></div><div class="nt-pgrid">' + [...counts].map(([k, n]) => {
    const sh = state.terms.filter((t) => barKeyOfTerm(t) === (k === LOOSE ? '' : k));
    const needs = sh.some((t) => t.status && t.status.state === 'waiting');
    const working = sh.some((t) => t.status && t.status.state === 'working');
    const mc = parseMachineKey(k) ? machineOf(k) : null;
    const l = mc && mc.link.state !== 'connected' ? machineLink(mc) : null;
    const count = '<span>' + (n ? n + ' exhibit' + (n === 1 ? '' : 's') : parseMachineKey(k) ? sh.length + ' shell' + (sh.length === 1 ? '' : 's') : 'No exhibits yet') + '</span>';
    return '<button type="button" class="nt-pc" data-ntat="' + esc(k) + '"' + (mc ? ' title="' + esc((parseMachineKey(k).repo ? parseMachineKey(k).repo + ' on ' : '') + mc.label + ' · ' + machineLink(mc).text) + '"' : '') + '><span class="t">' + ntAv(k) + '<span><div class="nm">' + esc(ntName(k)) + '</div></span><span class="go">' + NT_I.right + '</span></span>' +
      '<span class="st">' + (needs ? '<span class="sd needs"></span><span class="w">Needs you</span>' : working ? '<span class="sd working"></span><span>Working</span>' : l ? '<span class="ld' + (l.cls === 'down' ? ' down' : '') + '"></span><span class="w">' + esc(l.cls === 'down' ? 'Disconnected' : l.text) + '</span>' : count) + '</span></button>';
  }).join('') + '</div></div>';
}
/** A machine's line atop its page: its link (Reconnect while down), its arteffect (starting, or
 * Install / Update when the app can), and Remove, as the sidebar's group and + menu say them. */
function ntHostRow(alias) {
  const mc = machineOf(MACHINE + alias);
  if (!mc) return '<div class="nt-host"><span class="ld down"></span><span>' + esc(alias + ' isn’t connected') + '</span><button type="button" data-nthostdo="connect" data-alias="' + esc(alias) + '">Connect</button></div>';
  const l = machineLink(mc);
  const parts = ['<span class="ld ' + l.cls + '"></span><span>' + esc(mc.label + ' · ' + l.text) + '</span>'];
  if (mc.link.state !== 'connected') parts.push('<button type="button" data-nthostdo="retry" data-alias="' + esc(alias) + '">Reconnect</button>');
  const v = mc.link.state === 'connected' ? mc.viewer : null;
  if (v && v.state === 'starting') parts.push('<span>' + esc('Starting arteffect on ' + alias + '…') + '</span>');
  if (v && v.state === 'failed') {
    const text = v.error || 'its viewer isn’t running';
    parts.push('<span title="' + esc(text) + '">' + esc(alias + '’s exhibits: ' + text.split(/(?<=\.) /)[0]) + '</span>');
    if (v.fix === 'install' || v.fix === 'update') parts.push('<button type="button" class="go" data-nthostdo="fix" data-mode="' + v.fix + '" data-alias="' + esc(alias) + '">' + (v.fix === 'update' ? 'Update' : 'Install') + ' arteffect on ' + esc(alias) + '…</button>');
  }
  parts.push('<button type="button" data-nthostdo="forget" data-alias="' + esc(alias) + '" title="' + esc('Stop showing ' + alias + ' here (its shells keep running there)') + '">Remove</button>');
  return '<div class="nt-host">' + parts.join('') + '</div>';
}
/** What the page draws from, to repaint it when that changes (the bar repaints often). */
function ntSig() {
  const xs = ntExhibits(ntp.at).slice(0, 60).map((a) => a.id + a.updatedAt + (ntTabOf(a.id) ? '+' : ''));
  const ts = state.terms.map((t) => barKeyOfTerm(t) + (t.status ? t.status.state : ''));
  const ms = state.machines.map((m) => [m.alias, m.link.state, m.viewer && m.viewer.state, m.viewer && m.viewer.fix]);
  return JSON.stringify([ntp.at, ntp.target, xs, ts, ms, state.sshHosts.map((h) => h.alias), state.repos.map((r) => r.path), !!(ntp.live && ntp.live.ok)]);
}
/** The bar repainted (new shells, a host's link, the library): the page follows. */
function ntRefresh() {
  if (!ntp.on || EMBED) return;
  const mk = ntMk();
  if (mk && mk.repo && ntp.target !== (ntHostReady(mk.alias) ? ntp.at : '')) ntTarget();
  if (ntSig() === ntp.sig) return;
  const q = $('#nxq');
  ntpPaint(!!q && document.activeElement === q);
}
const ntPlaceholder = () => nxKind(NX.draft || {}) === 'live' ? 'Which page? A route like /settings/billing, or say it' : 'Describe an exhibit, like “three directions for the pricing page”';
function ntCards(title, list, withProj, total, seg) {
  return '<div class="nt-sec"><div class="nt-sh"><h3>' + title + '</h3>' + (seg || '') + '</div><div class="nt-grid">' + list.map((a) => {
    const inTab = ntTabOf(a.id);
    const by = a.agent || (a.createdBy && a.createdBy.agent) || '';
    return '<div class="nt-card">' + '<a href="#" data-ntopen="' + esc(a.id) + '" aria-label="Open ' + esc(a.name) + '"></a>' + ntThumb(a) +
      '<div class="nt-cacts"><button type="button" class="nt-cb" data-ntopen="' + esc(a.id) + '" title="' + (inTab ? 'Go to its tab' : EMBED ? 'Show it in this pane' : 'Open it in this tab') + '">' + NT_I.open + (inTab ? 'Go to tab' : 'Open') + '</button>' +
        (ntp.from && ntp.from !== 'e' + a.id && !inTab ? '<button type="button" class="nt-cb" data-ntbeside="' + esc(a.id) + '" title="Open it beside the tab you came from">' + NT_I.beside + 'Beside</button>' : '') + '</div>' +
      '<div class="nt-cn"><span class="n">' + esc(a.name) + '</span></div>' +
      '<div class="nt-cm">' + (withProj ? '<span class="n">' + esc(ntName(barKeyOfEx(a) || LOOSE)) + '</span><span aria-hidden="true">·</span>' : '') +
      (typeof by === 'string' && by && LOGO(by) ? '<img src="' + LOGO(by) + '" alt="" width="12" height="12" style="border-radius:3px">' : '') +
      '<span>' + (a.updatedAt ? esc(ago(a.updatedAt)) : '') + '</span>' + (inTab ? '<span class="intab" title="Open in a tab"><i></i>Open</span>' : '') + '</div></div>';
  }).join('') + '</div></div>';
}

// ---- The project's GitHub Dashboard ----
/** The page's project when it has a GitHub Dashboard to open (on GitHub, gh installed): its status, else null. */
function ntGh() {
  const at = ntp.at;
  if (!at || at === LOOSE) return null;
  const st = ghStatusCache.get(at);
  return st && st.available ? st : null;
}
/** Asks once per project whether it has one, and paints the button when it does. */
async function ntGhLoad() {
  const at = ntp.at;
  if (!at || at === LOOSE || ghStatusCache.has(at)) return;
  const st = await ghStatusOf(at);
  if (ntp.on && ntp.at === at && st && st.available) ntpPaint();
}

// ---- Live boards (Kind: Live board), from the live board API ----
const ntLiveOk = () => !!(ntp.live && ntp.live.ok);
async function ntLiveLoad() {
  const folder = ntMk() ? '' : ntFolder();
  if (!folder) { ntp.live = null; return; }
  if (ntp.live && ntp.liveFor === folder) return;
  ntp.liveFor = folder;
  try { const r = await api('/api/live/setup?folder=' + encodeURIComponent(folder)); ntp.live = Object.assign({ ok: true }, r); }
  catch { ntp.live = { ok: false }; }
  if (ntp.on && ntp.liveFor === folder) ntpPaint();
}
/** The row the composer grows with Kind: Live board: routes and sizes. */
function ntLiveRow() {
  const L = ntp.live;
  if (!L || !L.ok) return '';
  const routes = (L.routes || []).slice(0, 6);
  const app = L.app;
  return '<div class="nt-live">' + routes.map((r) => '<button type="button" class="rt" data-ntroute="' + esc(r.path) + '" title="' + esc(r.title || r.path) + '">' + esc(r.path) + '</button>').join('') +
    '<span class="sz" role="group" aria-label="Sizes">' + [['desktop', 'Desktop'], ['tablet', 'Tablet'], ['narrow', 'Narrow']].map((s) => '<button type="button" data-ntsize="' + s[0] + '" aria-pressed="' + ntp.liveSizes.includes(s[0]) + '">' + s[1] + '</button>').join('') + '</span>' +
    // The dev server's start command stays out of sight: arteffect runs it itself. Only say so when there is none.
    (app ? '' : '<span class="app">No dev server found in this project. The agent will ask how to start it.</span>') + '</div>';
}
/** Return with Kind: Live board. A route opens the board in this tab; words start the agent beside it. */
async function ntLiveCreate() {
  const d = NX.draft;
  const at = d.prompt.trim();
  if (!at || d.busy) return;
  d.busy = true; nxPaintComposer();
  let out;
  try { out = await post('/api/live/new', { folder: d.folder, at, sizes: ntp.liveSizes, agent: d.agent, inApp: WORKBENCH }); }
  catch (e) { d.busy = false; d.err = e.message; return nxPaintComposer(); }
  d.busy = false;
  if (!out || !out.id) { d.err = ((out && out.error) || 'Couldn’t make the live board') + '.'; return nxPaintComposer(); }
  NX.draft = null;
  ntpClose();
  await loadList();
  if (EMBED) location.hash = '#/' + encodeURIComponent(out.id);
  else toHost({ type: 'open', id: out.id });
  if (out.finding && out.ok && out.inApp) {
    // The agent finds the page: its session opens beside the board.
    launchInApp(out);
  }
  if (out.reused) toast('Opened the live board you already had for ' + at);
  // Words with no agent to find the page: the board opens at its first page.
  else if (out.error) toast(out.error + '. The board opened at /.');
}

// ---- wiring ----
if (LIST || EMBED) {
  const root = document.createElement('div');
  root.id = 'ntp';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'New tab');
  document.body.appendChild(root);
  nxWire(root);
  // Previews: load and error don't bubble, so listen on the way down.
  root.addEventListener('load', (e) => {
    const im = e.target;
    if (!im.classList || !im.classList.contains('nt-shot')) return;
    ntSeen.add(im.getAttribute('src'));
    if (!im.classList.contains('on')) im.classList.add('in');
    if (ntLoading.delete(im)) ntPumpShots();
  }, true);
  root.addEventListener('error', (e) => {
    const im = e.target;
    if (ntLoading.delete(im)) { im.remove(); ntPumpShots(); }
  }, true);
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-ntclose]')) { e.preventDefault(); toHost({ type: 'close' }); return; }
    // Another machine (M5): a shell there, or its link and its arteffect, as the sidebar's + menus do.
    const hb = e.target.closest('[data-nthost],[data-nthostdo]');
    if (hb) {
      e.preventDefault();
      const alias = hb.dataset.nthost || hb.dataset.alias;
      const what = hb.dataset.nthostdo;
      if (hb.dataset.nthost) { ntpClose(); toHost({ type: 'hostconnect', alias }); toHost({ type: 'newterm', cwd: null, host: alias }); return; }
      if (what === 'connect' || what === 'retry') return toHost({ type: 'hostconnect', alias });
      if (what === 'fix') return toHost({ type: 'hostfix', alias, mode: hb.dataset.mode });
      if (what === 'forget') { toHost({ type: 'hostforget', alias }); setScope(''); return ntFollow(''); }
      return;
    }
    const b = e.target.closest('[data-ntat],[data-ntact],[data-ntagent],[data-ntopen],[data-ntbeside],[data-ntfilter],[data-ntidea],[data-ntroute],[data-ntsize]');
    if (!b) return;
    e.preventDefault();
    const ds = b.dataset;
    if (ds.ntat != null) {
      if (b.classList.contains('here')) return;
      // The window's project moves with the page: the switcher shows what the page shows.
      setScope(ds.ntat);
      return ntFollow(ds.ntat);
    }
    if (ds.ntfilter) { ntp.filter = ds.ntfilter; return ntpPaint(); }
    if (ds.ntidea) { NX.draft.prompt = ds.ntidea; nxPaintComposer(); const q = $('#nxq'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } return; }
    if (ds.ntroute) { NX.draft.prompt = ds.ntroute; nxPaintComposer(); const q = $('#nxq'); if (q) q.focus(); return; }
    if (ds.ntsize) {
      const s = ds.ntsize;
      ntp.liveSizes = ntp.liveSizes.includes(s) ? (ntp.liveSizes.length > 1 ? ntp.liveSizes.filter((x) => x !== s) : ntp.liveSizes) : ntp.liveSizes.concat(s);
      return nxPaintComposer();
    }
    if (ds.ntact === 'live') {
      NX.draft.kind = nxKind(NX.draft) === 'live' ? null : 'live';
      ntpPaint(true);
      return;
    }
    if (ds.ntact === 'github') {
      const repo = ntp.at;
      if (EMBED && !ntMk()) {
        // The pane shows the dashboard itself, as it shows an exhibit picked here.
        post('/api/github/open', { repo }).then((r) => loadList().then(() => { location.hash = '#/' + encodeURIComponent(r.id); }), (err) => toast('Could not open the GitHub Dashboard: ' + err.message));
        return;
      }
      ntpClose();
      ghOpenFor(repo);
      return;
    }
    const where = ntFolder();
    const mk = ntMk();
    // A shell on the page's machine, in its repo there (the sidebar's repo@host + › New terminal).
    if (mk && ds.ntact === 'term' && !EMBED) { ntpClose(); toHost({ type: 'newterm', cwd: mk.repo, host: mk.alias }); return; }
    if (mk && ds.ntagent && !EMBED) { const at = ntp.at; ntpClose(); startPlusAgent(ds.ntagent, { path: at, name: ntName(at) }); return; }
    if (EMBED) {
      // The pane keeps its New tab: a shell or an agent opens in a pane of its own, an exhibit here.
      if (ds.ntact === 'term') return toHost({ type: 'newterm', cwd: where || null });
      if (ds.ntagent) return startPlusAgent(ds.ntagent, where ? { path: where, name: ntName(where) } : null);
      if (ds.ntopen) location.hash = '#/' + encodeURIComponent(ds.ntopen);
      return;
    }
    if (ds.ntact === 'term') { ntpClose(); toHost({ type: 'newterm', cwd: where || null }); return; }
    if (ds.ntagent) { ntpClose(); startPlusAgent(ds.ntagent, where ? { path: where, name: ntName(where) } : null); return; }
    if (ds.ntbeside) {
      const from = ntp.from;
      ntpClose();
      if (!prefs.barOpen.includes(ds.ntbeside)) { prefs.barOpen.push(ds.ntbeside); savePrefs(); }
      toHost({ type: 'split', a: 'e' + ds.ntbeside, b: from });
      return;
    }
    if (ds.ntopen) { ntpClose(); toHost({ type: 'open', id: ds.ntopen }); return; }
  });
}
if (LIST) {
  // Something else came on screen (the app showed a shell, ⌘1…): the New tab steps aside.
  const ntWatch = () => {
    if (!ntp.on) return;
    const now = state.alone + '|' + state.splits.map((v) => v.id + ':' + !!v.current).join(',');
    if (now !== ntp.saw) ntpHide();
  };
  addEventListener('message', (e) => { if (e.source === window.parent && e.data && e.data.type === 'terminals') setTimeout(ntWatch, 0); });
}
if (LIST || EMBED) {
  document.addEventListener('keydown', (e) => {
    if (!ntp.on || e.key !== 'Escape' || e.defaultPrevented) return;
    if (NX.draft && (NX.draft.dd || NX.draft.at)) return;
    // Esc on an untouched New tab goes back to where you were (in a pane: the pane closes).
    if (!NX.draft || !NX.draft.prompt.trim()) { e.preventDefault(); if (EMBED) toHost({ type: 'close' }); else ntpClose(); }
  });
}
`;
