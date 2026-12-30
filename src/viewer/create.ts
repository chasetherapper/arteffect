/**
 * "What do you want to create?": making a new exhibit from the viewer (design: exhibits/new-exhibit, direction A).
 *
 * The person describes it (an @Kind calls out the kind), picks the folder and the agent, and presses
 * Enter. The server starts that agent in a new terminal window with the prompt; the sidebar shows the
 * request at once, the card shows how far the agent has got (from real signals: started, connected,
 * created, saved again, finished), and the first time the finished exhibit is opened it is revealed
 * with the planned-artboard glow. See src/requests.ts.
 *
 * This code runs inside the viewer's page script, so it uses the app's globals ($, state, prefs, api,
 * post, toast, esc, LOGO, TYPE_ICON, renderList, select...). It is a String.raw template, so regexes
 * keep their backslashes; it must never contain a dollar sign followed by a brace.
 */

export const NEW_CSS = /* css */ `
  .sact.nx-newb { margin-bottom: 2px; }
  ul.list a .nx-st { position: absolute; right: 12px; top: 50%; margin-top: -6px; width: 12px; height: 12px; display: flex; align-items: center; justify-content: center; transition: opacity 140ms var(--fade), transform 200ms var(--move); }
  ul.list a .nx-st.spin { border-radius: 50%; border: 1.6px solid var(--tint2); border-top-color: var(--soft); animation: nx-spin .8s linear infinite; }
  ul.list a .nx-st.dot::after { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); animation: nx-dotin 420ms var(--spring) both; }
  ul.list a:has(.nx-st) .name { margin-right: 34px; }
  ul.list a:hover .nx-st { opacity: 0; transform: scale(.6); }
  ul.list a.nx-pending .rpin { display: none; }
  ul.list a.nx-pending:hover .nx-st { opacity: 1; transform: none; }
  @keyframes nx-spin { to { transform: rotate(360deg); } }
  @keyframes nx-dotin { from { transform: scale(0); opacity: 0; } 55% { transform: scale(1.35); opacity: 1; } }

  /* the dialog */
  .nx-bg { position: fixed; inset: 0; z-index: 50; display: flex; align-items: flex-start; justify-content: center; padding: 13vh 16px 16px; background: rgb(0 0 0 / 16%); animation: nx-fade 160ms var(--fade); }
  @keyframes nx-fade { from { opacity: 0; } }
  .nx-dlg { width: min(600px, 100%); padding: 6px 18px 14px; border-radius: 16px; background: var(--panel); color: var(--fg); box-shadow: var(--pop); animation: nx-pop 220ms var(--move); }
  @keyframes nx-pop { from { opacity: 0; transform: translateY(6px) scale(.985); } }
  .nx-dh { display: flex; align-items: center; gap: 12px; min-height: 50px; padding: 8px 0; box-sizing: border-box; }
  .nx-dh b { flex: 1; min-width: 0; font-size: 15px; font-weight: 600; line-height: 1.3; letter-spacing: -0.01em; }
  .nx-dh .nx-x { flex: none; }
  /* In the workbench's sidebar (about 250px): less margin, so the composer fits. */
  @media (max-width: 420px) { .nx-bg { padding: 10px 8px 8px; } .nx-dlg { padding: 2px 12px 12px; } }
  .nx-x { all: unset; box-sizing: border-box; width: 30px; height: 30px; border-radius: 8px; color: var(--muted); display: inline-flex; align-items: center; justify-content: center; }
  .nx-x:hover { background: var(--row-hover); color: var(--fg); }
  .nx-x:focus-visible { box-shadow: 0 0 0 1.5px var(--accent); }

  /* the composer: prompt with @Kind chips drawn on a layer behind the textarea, send inside the box */
  .nx-comp { position: relative; border-radius: 12px; background: var(--panel); box-shadow: inset 0 0 0 1px var(--sep); padding: 10px 10px 8px 14px; transition: box-shadow 160ms var(--fade); }
  .nx-comp:focus-within { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 55%, var(--sep)), 0 0 0 3px color-mix(in srgb, var(--accent) 14%, transparent); }
  .nx-ta { position: relative; }
  .nx-ta textarea, .nx-hl { font-family: inherit; font-size: 14.5px; line-height: 1.5; letter-spacing: normal; padding: 2px 0 8px; margin: 0; border: 0; }
  .nx-ta textarea { position: relative; display: block; width: 100%; resize: none; outline: 0; background: none; color: transparent; caret-color: var(--fg); }
  .nx-ta textarea::placeholder { color: var(--faint); }
  .nx-ta textarea::selection { background: color-mix(in srgb, var(--accent) 22%, transparent); color: transparent; }
  .nx-hl { position: absolute; inset: 0; white-space: pre-wrap; overflow-wrap: break-word; color: var(--fg); pointer-events: none; overflow: hidden; }
  .nx-chip { color: var(--accent); background: var(--accent-soft); border-radius: 5px; box-shadow: 0 0 0 2px var(--accent-soft); }
  .nx-send { display: flex; justify-content: flex-end; align-items: center; gap: 4px; }
  .nx-att { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 8px; color: var(--muted); transition: background-color 120ms var(--fade), color 120ms var(--fade); }
  .nx-att:hover { background: var(--tint); color: var(--fg); }
  .nx-att:focus-visible { box-shadow: 0 0 0 1.5px var(--accent); }
  /* screenshots attached to the prompt */
  .nx-ims { display: flex; flex-wrap: wrap; gap: 8px; padding: 2px 0 10px; }
  .nx-im { position: relative; width: 64px; height: 48px; border-radius: 8px; background: var(--ghost); box-shadow: inset 0 0 0 0.5px var(--sep); animation: nx-pop 180ms var(--move); }
  .nx-im img { width: 100%; height: 100%; object-fit: cover; border-radius: inherit; display: block; }
  .nx-im::after { content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 0.5px var(--sep); pointer-events: none; }
  .nx-im button { all: unset; box-sizing: border-box; position: absolute; top: -6px; right: -6px; z-index: 1; width: 18px; height: 18px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; background: var(--ink); color: var(--on-ink); box-shadow: 0 0 0 2px var(--panel); opacity: 0; transform: scale(.8); transition: opacity 120ms var(--fade), transform 160ms var(--move); }
  .nx-im button svg { width: 9px; height: 9px; }
  .nx-im:hover button, .nx-im button:focus-visible { opacity: 1; transform: none; }
  @media (hover: none) { .nx-im button { opacity: 1; transform: none; } }
  /* a picture dragged over the composer */
  .nx-dropping .nx-comp, #ntp #nxroot.nx-dropping { box-shadow: inset 0 0 0 1.5px var(--accent), 0 0 0 3px color-mix(in srgb, var(--accent) 14%, transparent); }
  .nx-go { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 8px; background: var(--ink); color: var(--on-ink); transition: opacity 160ms var(--fade); }
  .nx-go:disabled { opacity: .28; }
  .nx-go:focus-visible { box-shadow: 0 0 0 2px var(--panel), 0 0 0 3.5px var(--accent); }
  .nx-opts { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; margin: 8px 0 0 4px; min-width: 0; }
  .nx-ddw { position: relative; display: inline-flex; min-width: 0; max-width: 100%; }
  .nx-ddw > .nx-pill { max-width: 100%; }
  .nx-pill > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .nx-pill { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 6px; border-radius: 8px; color: var(--muted); font-size: 12.5px; font-weight: 500; white-space: nowrap; transition: background-color 120ms var(--fade), color 120ms var(--fade); }
  .nx-pill > svg:last-child { opacity: 0; margin-left: -2px; color: var(--faint); transition: opacity 120ms var(--fade); }
  .nx-pill:hover, .nx-pill[aria-expanded="true"], .nx-pill:focus-visible { background: var(--tint); color: var(--fg); }
  .nx-pill:hover > svg:last-child, .nx-pill[aria-expanded="true"] > svg:last-child, .nx-pill:focus-visible > svg:last-child { opacity: 1; }
  .nx-pill .nx-lg, .nx-dd .nx-lg { width: 14px; height: 14px; display: inline-flex; }
  .nx-pill .nx-lg img, .nx-dd .nx-lg img, .nx-pill .nx-lg svg { width: 14px; height: 14px; }
  .nx-pill .ti svg { width: 14px; height: 14px; }
  .nx-dd { position: absolute; z-index: 5; left: 0; top: calc(100% + 6px); min-width: min(200px, calc(100vw - 24px)); max-width: min(300px, calc(100vw - 24px)); box-sizing: border-box; padding: 5px; border-radius: 12px; background: var(--panel); box-shadow: var(--pop); animation: nx-pop 160ms var(--move); }
  .nx-dd button { all: unset; box-sizing: border-box; width: 100%; display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 6px 10px; border-radius: 8px; color: var(--fg); font-size: 13.5px; }
  .nx-dd button:hover, .nx-dd button.on { background: var(--row-hover); }
  .nx-dd button > svg, .nx-dd button .ti { color: var(--soft); display: inline-flex; }
  .nx-dd button .ti svg { width: 15px; height: 15px; }
  .nx-dd .tx { display: flex; flex-direction: column; min-width: 0; line-height: 1.3; }
  .nx-dd .tx .s { color: var(--muted); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .nx-dd .ck { margin-left: auto; color: var(--fg); display: inline-flex; }
  .nx-dd.nx-at { left: 10px; top: 38px; }
  .nx-err { margin: 10px 2px 0; color: var(--warn); font-size: 12.5px; }

  /* while the agent works */
  .nx-card { display: flex; flex-direction: column; }
  .nx-hd { height: 48px; flex: none; display: flex; align-items: center; gap: 9px; padding: 0 16px 0 20px; }
  .nx-hd h1 { margin: 0; font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .nx-hd .k { color: var(--muted); font-size: 12px; white-space: nowrap; }
  .nx-hd .sp { flex: 1; }
  .nx-body { flex: 1; min-height: 0; display: flex; margin: 0 20px 20px; border-radius: 8px; background: var(--ghost); box-shadow: inset 0 0 0 0.5px var(--sep); }
  .nx-draft { margin: auto; width: min(480px, 86%); display: flex; flex-direction: column; align-items: flex-start; animation: nx-in 420ms var(--move); }
  @keyframes nx-in { from { opacity: 0; transform: translateY(4px); } }
  .nx-draft .who { display: flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 500; color: var(--muted); }
  .nx-draft .who .nx-av { width: 21px; height: 21px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; background: #fff; box-shadow: 0 0 0 0.5px var(--sep); animation: nx-pulse 1.6s ease-in-out infinite; }
  .nx-draft .who .nx-av img, .nx-draft .who .nx-av svg { width: 13px; height: 13px; }
  @keyframes nx-pulse { 0%, 100% { box-shadow: 0 0 0 0.5px var(--sep), 0 0 0 0 color-mix(in srgb, var(--accent) 30%, transparent); } 50% { box-shadow: 0 0 0 0.5px var(--sep), 0 0 0 7px color-mix(in srgb, var(--accent) 0%, transparent); } }
  .nx-draft .ask { margin: 14px 0 22px; font-size: 19px; line-height: 1.45; letter-spacing: -0.015em; color: var(--fg); text-wrap: pretty; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
  .nx-draft .ask.ttl { font-size: 22px; line-height: 1.3; font-weight: 600; letter-spacing: -0.02em; -webkit-line-clamp: 2; }
  .nx-draft .ask.ttl.in { animation: nx-in 420ms var(--move); }
  .nx-draft .bar { align-self: stretch; display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
  .nx-draft .bar i { position: relative; height: 3px; border-radius: 2px; background: var(--tint2); overflow: hidden; }
  .nx-draft .bar i.done::after { content: ""; position: absolute; inset: 0; border-radius: inherit; background: var(--accent); transform-origin: left; }
  .nx-draft .bar i.fill::after { animation: nx-fillbar 520ms var(--move); }
  .nx-draft .bar i.now b { position: absolute; top: 0; bottom: 0; left: 0; width: 45%; border-radius: inherit; background: linear-gradient(90deg, transparent, var(--accent), transparent); animation: nx-sweep 1.6s var(--fade) infinite; }
  .nx-draft .st { margin-top: 12px; font-size: 13px; }
  .nx-draft .st.in { animation: nx-in 360ms var(--move); }
  .nx-draft .st span { background: linear-gradient(90deg, var(--muted) 35%, var(--fg) 50%, var(--muted) 65%); background-size: 250% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: nx-shimmer 2s linear infinite; }
  .nx-draft .st.stalled span { background: none; color: var(--muted); animation: none; }
  .nx-draft .acts { margin-top: 16px; display: flex; gap: 8px; }
  @keyframes nx-fillbar { from { transform: scaleX(0); } }
  @keyframes nx-sweep { from { transform: translateX(-100%); } to { transform: translateX(230%); } }
  @keyframes nx-shimmer { from { background-position: 100% 0; } to { background-position: 0% 0; } }

  /* first open of a finished exhibit: the planned-artboard glow, then the exhibit lands */
  .nx-reveal-host { position: relative; }
  .nx-reveal { position: absolute; inset: 0; z-index: 6; overflow: hidden; pointer-events: none; border-radius: inherit; }
  .nx-reveal .loom { position: absolute; inset: -10%; filter: blur(60px) saturate(1.25); opacity: .92; animation: nx-rvout 620ms var(--fade) 1000ms forwards; }
  .nx-reveal .loom .loom-orb { position: absolute; border-radius: 50%; }
  .nx-reveal-in { animation: nx-clear 700ms var(--fade) 1000ms both; }
  .nx-reveal-host.ring::after { content: ""; position: absolute; inset: 0; z-index: 7; border-radius: inherit; pointer-events: none; animation: nx-ring 1000ms var(--fade) 1050ms forwards; box-shadow: inset 0 0 0 2px transparent; }
  @keyframes nx-rvout { to { opacity: 0; } }
  @keyframes nx-clear { from { opacity: 0; filter: blur(8px); transform: scale(1.015); } }
  @keyframes nx-ring { from { box-shadow: inset 0 0 0 2px var(--accent); } to { box-shadow: inset 0 0 0 2px transparent; } }
  :root[data-theme="dark"] .nx-reveal .loom { opacity: .68; }

  /* no exhibits yet: the composer is the empty state */
  .nx-es { margin: auto; width: min(520px, 88%); display: flex; flex-direction: column; align-items: center; text-align: center; animation: nx-in 300ms var(--move); }
  .nx-esi { width: 52px; height: 52px; border-radius: 14px; display: flex; align-items: center; justify-content: center; background: var(--tint); color: var(--muted); margin-bottom: 14px; }
  .nx-es > b { font-size: 16px; font-weight: 600; letter-spacing: -0.01em; margin-bottom: 18px; }
  .nx-es .nx-wrap { align-self: stretch; text-align: left; }

  /* ⌘K: create from what was typed */
  .fi.nxf .ti img, .fi.nxf .ti svg { width: 16px; height: 16px; }
  .fi.nxf .name { flex: 1; }
  .fi.nxf .fwhere { margin-left: auto; padding-left: 12px; color: var(--faint); font-size: 12px; white-space: nowrap; }
  @media (prefers-reduced-motion: reduce) {
    .nx-draft, .nx-draft *, .nx-reveal, .nx-reveal *, .nx-reveal-in, .nx-reveal-host::after, ul.list a .nx-st { animation: none !important; }
    .nx-draft .st span { color: var(--muted); background: none; }
    .nx-reveal { display: none; }
  }
`;

export const NEW_JS = String.raw`
// ---- new exhibits: "What do you want to create?" (src/viewer/create.ts) ------------------------
const NX = { opts: null, reqs: [], sig: '', timer: null, revealed: new Set(), shown: {}, titled: {}, draft: null, remote: null };
/** The composer's options: this computer's, or, for a repo@host's New exhibit (D89), that host's. */
const nxO = () => (NX.remote ? NX.remote.opts : NX.opts);
const NX_SV = (d, n) => '<svg width="' + (n || 16) + '" height="' + (n || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const NX_I = {
  compose: NX_SV('<path d="M12 20h8"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  up: NX_SV('<path d="M12 19V5M6 11l6-6 6 6"/>', 16),
  x: NX_SV('<path d="M6 6l12 12M18 6L6 18"/>', 15),
  chev: NX_SV('<path d="M7 10l5 5 5-5"/>', 12),
  wand: NX_SV('<path d="M15 4V2M15 10V8M11 6h2M17 6h2M4 20L14 10"/>', 14),
  folder: NX_SV('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', 14),
  home: NX_SV('<path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>', 14),
  check: NX_SV('<path d="M5 12l5 5 9-10"/>', 14),
  grid: NX_SV('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>', 26),
  deck: NX_SV('<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M12 16v4M8 20h8"/>', 14),
  image: NX_SV('<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 9"/>', 17),
};
const NX_KINDS = {
  page: { name: 'Page', type: 'markdown', verbs: ['Outlining', 'Writing'] },
  board: { name: 'Board', type: 'canvas', verbs: ['Sketching', 'Designing the screens'] },
  deck: { name: 'Deck', type: 'canvas', verbs: ['Storyboarding', 'Building the slides'] },
  picture: { name: 'Picture', type: 'svg', verbs: ['Sketching', 'Drawing'] },
  '3d': { name: '3D', type: 'cad', verbs: ['Taking measurements', 'Modeling'] },
  // Only on the New tab page, when the project has an app to run (src/viewer/newtab.ts).
  live: { name: 'Live board', type: 'canvas', verbs: ['Starting the app', 'Finding the page'] },
};
const nxKindIcon = (k) => k === 'live' ? NT_I.live : k === 'deck' ? NX_I.deck : (TYPE_ICON[(NX_KINDS[k] || NX_KINDS.page).type] || '');
const nxKinds = () => ((nxO() && nxO().kinds) || ['page', 'board', 'picture', '3d']).filter((k) => NX_KINDS[k] && k !== 'live').flatMap((k) => (k === 'board' && nxLiveOk() ? [k, 'live'] : [k]));
/** Live boards can be asked for here: on the New tab page, for a project the live board API knows. */
const nxLiveOk = () => !NX.remote && typeof ntp !== 'undefined' && ntp.on && !!ntp.live && ntp.live.ok;
const nxLogo = (key) => key && LOGO(key) ? '<img src="' + LOGO(key) + '" alt="">' : I.spark;
const nxAgentName = (key) => { const a = nxO() && (nxO().agents || []).find((x) => x.agent === key); return a ? a.name : agentLabel(key); };

/** The kind the prompt sounds like, shown as "Auto · Board" before the agent has picked. Only a hint: the agent chooses. */
function nxGuess(p) {
  p = (p || '').toLowerCase();
  if (/\blive (board|app)\b/.test(p) && nxLiveOk()) return 'live';
  if (/slide|deck|present|pitch|talk/.test(p) && nxKinds().includes('deck')) return 'deck';
  if (/mock|screen|design|direction|flow|onboarding|\bui\b|layout|prototype/.test(p)) return 'board';
  if (/diagram|architecture|chart|graph|map of|svg|logo|drawing/.test(p)) return 'picture';
  if (/bracket|\bpart\b|\bcad\b|3d|enclosure|mount/.test(p)) return '3d';
  return 'page';
}
const NX_MENTION = () => new RegExp('(^|\\s)(@(' + nxKinds().map((k) => NX_KINDS[k].name).join('|') + '))(?=\\s|$|[.,!?])', 'gi');
/** The kind an @mention in the prompt names, if any. */
function nxMentioned(p) {
  const m = NX_MENTION().exec(p || '');
  if (!m) return null;
  const name = m[3].toLowerCase();
  return nxKinds().find((k) => NX_KINDS[k].name.toLowerCase() === name) || null;
}
/** The prompt as HTML with each @Kind as a chip, for the layer behind the textarea and the progress view. */
function nxHl(p) {
  return esc(p || '').replace(NX_MENTION(), (_, pre, at) => pre + '<span class="nx-chip">' + at + '</span>') + '​';
}
/** What a request is called before its exhibit exists: the short title the agent gave it, else Untitled. */
function nxTitle(r) { return (r.exhibit && r.exhibit.name) || r.title || 'Untitled'; }

// ---- requests: load, poll while any is working, and fold them into the sidebar ----------------
async function nxLoad(libraryReady) {
  try {
    const opts = await api('/api/new');
    // At startup the two requests overlap. Match progress only after the library arrives.
    if (libraryReady) await libraryReady;
    NX.opts = opts;
  } catch { return; }
  nxTake(NX.opts.requests || []);
}
function nxTake(reqs) {
  const before = NX.reqs;
  NX.reqs = reqs;
  const sig = reqs.map((r) => r.key + r.step + r.done + r.stalled + (r.title || '') + (r.exhibit ? r.exhibit.id + r.exhibit.name : '')).join(',');
  const changed = sig !== NX.sig;
  NX.sig = sig;
  clearTimeout(NX.timer);
  if (paneVisible && reqs.some((r) => !r.done && !r.stalled)) NX.timer = setTimeout(nxLoad, 2000);
  if (!changed) return;
  // Something new landed: the library needs it (refresh() picks up new exhibits too).
  if (reqs.some((r) => r.exhibit && !state.exhibits.some((a) => a.id === r.exhibit.id))) loadList().then(nxAfter); else { renderList(); nxAfter(); }
  function nxAfter() {
    const cur = nxReqFor(state.current);
    if (!cur) return;
    const was = before.find((r) => r.key === cur.key);
    // It finished while you watched: show it, with the reveal.
    if (cur.done && cur.exhibit && (!was || !was.done)) return nxOpenDone(cur);
    // It now has an exhibit id: move the open view onto it.
    if (cur.exhibit && state.current !== cur.exhibit.id) { history.replaceState(null, '', '#/' + cur.exhibit.id); state.current = cur.exhibit.id; renderList(); }
    nxPaint();
  }
}
/** The request a sidebar id stands for: "new:<key>" before the exhibit exists, its exhibit id after (until opened). */
function nxReqFor(id) {
  if (!id) return null;
  if (id.startsWith('new:')) return NX.reqs.find((r) => r.key === id.slice(4)) || null;
  return NX.reqs.find((r) => r.exhibit && r.exhibit.id === id) || null;
}
/** Requests with no exhibit yet, as rows in the sidebar: they sit at the top of their folder's group. */
function nxRows() {
  return NX.reqs.filter((r) => !r.exhibit).map((r) => ({
    id: 'new:' + r.key, name: nxTitle(r), type: (NX_KINDS[r.kind] || NX_KINDS.page).type, kind: r.kind || 'page',
    repo: r.store === 'repo' ? r.folder : undefined, updatedAt: new Date().toISOString(), tags: [], nx: r,
  }));
}
/** The spinner (working) or accent dot (finished, not opened yet) at the end of a row. */
function nxMark(id) {
  const r = nxReqFor(id);
  if (!r) return '';
  if (r.done) return '<span class="nx-st dot" title="Ready" aria-label="Ready"></span>';
  if (r.stalled) return '';
  return '<span class="nx-st spin" title="' + esc(nxAgentName(r.agent)) + ' is making this" aria-label="Being made"></span>';
}

// ---- the open request: progress while the agent works -----------------------------------------
/** Paints the open request's view, if the open id is a working request. True when it did. */
function nxPaint() {
  const r = nxReqFor(state.current);
  if (!r || (r.done && r.exhibit)) return false;
  state.detail = null;
  paintTabs();
  const k = r.kind || (r.exhibit && r.exhibit.kind) || null;
  const name = nxTitle(r);
  const ttl = r.exhibit ? r.exhibit.name : r.title;
  const tFresh = !!ttl && NX.titled[r.key] === false;
  NX.titled[r.key] = !!ttl;
  const verbs = (NX_KINDS[k] || { verbs: ['Planning', 'Making it'] }).verbs;
  const step = r.step || 0;
  const label = r.stalled ? nxAgentName(r.agent) + ' hasn’t made it yet' : ['Thinking', verbs[0], verbs[1], 'Polishing'][step];
  const last = NX.shown[r.key];
  const fresh = last != null && last !== step;
  NX.shown[r.key] = step;
  const now = Date.now();
  const sync = (p) => ' style="animation-delay:-' + (now % p) + 'ms"';
  const bar = [0, 1, 2, 3].map((i) => i < step ? '<i class="done' + (fresh && i === step - 1 ? ' fill' : '') + '"></i>' : i === step && !r.stalled ? '<i class="now"><b' + sync(1600) + '></b></i>' : '<i></i>').join('');
  $('#main').innerHTML = '<div class="card nx-card"><div class="nx-hd"><h1>' + esc(name) + '</h1>' + (k ? '<span class="k">' + esc(NX_KINDS[k].name) + '</span>' : '') + '<span class="sp"></span></div>' +
    '<div class="nx-body"><div class="nx-draft"><div class="who"><span class="nx-av"' + sync(1600) + '>' + nxLogo(r.agent) + '</span>' + esc(nxAgentName(r.agent)) + '</div>' +
    (ttl ? '<p class="ask ttl' + (tFresh ? ' in' : '') + '">' + esc(ttl) + '</p>'
      : '<p class="ask" title="' + esc(r.prompt) + '">' + nxHl(r.prompt) + '</p>') + '<div class="bar">' + bar + '</div>' +
    '<div class="st' + (fresh ? ' in' : '') + (r.stalled ? ' stalled' : '') + '"><span' + sync(2000) + '>' + esc(label) + '</span></div>' +
    (r.stalled ? '<div class="acts"><button class="set-btn" type="button" data-nx-dismiss="' + esc(r.key) + '">Remove</button></div>' : '') +
    '</div></div></div>';
  const d = $('#main [data-nx-dismiss]');
  if (d) d.onclick = async () => { const out = await post('/api/new/' + d.dataset.nxDismiss + '/dismiss', {}); location.hash = '#/'; nxTake(out.requests || []); };
  return true;
}
/** Opens a finished request's exhibit; select() reveals it and forgets the request (the dot goes). */
function nxOpenDone(r) {
  if (state.current !== r.exhibit.id) location.hash = '#/' + r.exhibit.id;
  else select(r.exhibit.id);
}
/** Glow over the freshly opened exhibit, then it lands. Runs once per exhibit. */
function nxReveal() {
  const id = state.current;
  if (!id || !NX.revealed.has(id) || !state.detail) return;
  NX.revealed.delete(id);
  const host = $('#main .stage') || $('#main #cv') || $('#main .card');
  if (!host) return;
  host.classList.add('nx-reveal-host', 'ring');
  for (const c of host.children) c.classList.add('nx-reveal-in');
  const glow = document.createElement('div');
  glow.className = 'nx-reveal';
  glow.innerHTML = LOOM;
  host.appendChild(glow);
  setTimeout(() => { glow.remove(); host.classList.remove('ring'); for (const c of host.children) c.classList.remove('nx-reveal-in'); }, 2400);
}

// ---- the composer --------------------------------------------------------------------------------
/**
 * A repo the app knows only from a shell (no exhibits yet) isn't in the folders the server
 * listed when the composer first loaded: add it, before Loose, so it can be picked.
 */
function nxKeepFolder(path) {
  if (!path || !NX.opts) return;
  const fs = NX.opts.folders || (NX.opts.folders = []);
  if (fs.some((x) => x.path === path)) return;
  const loose = fs.findIndex((x) => !x.path);
  fs.splice(loose < 0 ? fs.length : loose, 0, { path, name: (repoAt(path) && repoAt(path).name) || baseName(path), display: swHome(path) });
}
/** Where a new exhibit goes by default: the scope card's repo, else the shown shell's or the open exhibit's, else the first repo. */
function nxDefaultFolder() {
  const f = state.repoFilter;
  if (f === LOOSE) return '';
  if (f) { if (f[0] === '/') nxKeepFolder(f); return f; }
  const t = state.alone && state.alone[0] === 't' ? termBy(Number(state.alone.slice(1))) : null;
  if (t && !t.host && t.repo) { nxKeepFolder(t.repo); return t.repo; }
  const a = state.exhibits.find((x) => x.id === state.current);
  const r = a && repoOf(a);
  if (r && state.repos.some((x) => x.path === r)) return r;
  if (a) return '';
  return state.repos.length ? state.repos[0].path : '';
}
function nxNewDraft(prompt) {
  const agents = (nxO() && nxO().agents) || [];
  const agent = agents.some((a) => a.agent === prefs.nxAgent) ? prefs.nxAgent : agents[0] ? agents[0].agent : null;
  return { prompt: prompt || '', kind: null, folder: nxDefaultFolder(), agent, dd: null, at: null, busy: false, err: '', images: [] };
}
const nxKind = (d) => d.kind || nxMentioned(d.prompt);
function nxOptsHtml(d) {
  const k = nxKind(d);
  const kindLabel = k ? NX_KINDS[k].name : d.prompt.trim() ? 'Auto · ' + NX_KINDS[nxGuess(d.prompt)].name : 'Exhibit';
  // A repo@host's options are still on their way (the New tab page asks as it moves there): its folder already.
  const folders = (nxO() && nxO().folders) || (NX.remote ? [{ path: NX.remote.folder, name: baseName(NX.remote.folder), display: NX.remote.folder }] : [{ path: '', name: 'Loose' }]);
  const f = folders.find((x) => x.path === d.folder) || folders[0];
  const agents = (nxO() && nxO().agents) || [];
  const ag = agents.find((a) => a.agent === d.agent);
  const ck = (on) => on ? '<span class="ck">' + NX_I.check + '</span>' : '';
  const pill = (key, icon, label, tip) => '<button type="button" class="nx-pill" data-nx-dd="' + key + '" aria-haspopup="menu" aria-expanded="' + (d.dd === key) + '" title="' + tip + '">' + icon + '<span>' + esc(label) + '</span>' + NX_I.chev + '</button>';
  const kindDd = d.dd === 'kind' ? '<div class="nx-dd" role="menu">' + nxKinds().map((x) => '<button type="button" role="menuitemradio" aria-checked="' + (k === x) + '" data-nx-kind="' + x + '"><span class="ti">' + nxKindIcon(x) + '</span><span class="tx"><span>' + NX_KINDS[x].name + '</span></span>' + ck(k === x) + '</button>').join('') + '</div>' : '';
  const folderDd = d.dd === 'folder' ? '<div class="nx-dd" role="menu">' + folders.map((x) => '<button type="button" role="menuitemradio" aria-checked="' + (x.path === f.path) + '" data-nx-folder="' + esc(x.path) + '">' + (x.path ? NX_I.folder : NX_I.home) + '<span class="tx"><span>' + esc(x.name) + '</span><span class="s">' + esc(x.path ? x.display || x.path : 'Your home folder, not a repo') + '</span></span>' + ck(x.path === f.path) + '</button>').join('') + '</div>' : '';
  const prof = (a) => { const p = a.profiles && a.profiles[f.path]; return p ? 'Profile “' + p + '”' : 'Default profile'; };
  const agentDd = d.dd === 'agent' ? '<div class="nx-dd" role="menu">' + agents.map((a) => '<button type="button" role="menuitemradio" aria-checked="' + (a.agent === d.agent) + '" data-nx-agent="' + esc(a.agent) + '"><span class="nx-lg">' + nxLogo(a.agent) + '</span><span class="tx"><span>' + esc(a.name) + '</span><span class="s">' + esc(prof(a)) + '</span></span>' + ck(a.agent === d.agent) + '</button>').join('') + '</div>' : '';
  return '<div class="nx-opts">' +
    '<span class="nx-ddw">' + pill('kind', k ? '<span class="ti">' + nxKindIcon(k) + '</span>' : NX_I.wand, kindLabel, 'What kind of exhibit. Type @ in the prompt to call one out') + kindDd + '</span>' +
    (NX.remote ? '<span class="nx-ddw"><span class="nx-pill" title="Saved in ' + esc((f.display || f.path).replace(/\/+$/, '') + '/exhibits') + ' on ' + esc(NX.remote.alias) + '">' + NX_I.folder + '<span>' + esc(f.name + '@' + NX.remote.alias) + '</span></span></span>' :
    '<span class="nx-ddw">' + pill('folder', f.path ? NX_I.folder : NX_I.home, f.name, 'Where it’s saved') + folderDd + '</span>') +
    (ag ? '<span class="nx-ddw">' + pill('agent', '<span class="nx-lg">' + nxLogo(ag.agent) + '</span>', ag.name, 'Which agent makes it') + agentDd + '</span>' : '') +
    '</div>';
}
function nxAtMenu(d) {
  if (!d.at) return '';
  const list = nxKinds().filter((k) => NX_KINDS[k].name.toLowerCase().startsWith(d.at.q.toLowerCase()));
  if (!list.length) return '';
  d.at.i = Math.min(d.at.i, list.length - 1);
  d.at.list = list;
  return '<div class="nx-dd nx-at" role="listbox" style="top:' + d.at.top + 'px;left:' + d.at.left + 'px">' + list.map((k, i) => '<button type="button" role="option" aria-selected="' + (i === d.at.i) + '" class="' + (i === d.at.i ? 'on' : '') + '" data-nx-at="' + k + '"><span class="ti">' + nxKindIcon(k) + '</span><span class="tx"><span>' + NX_KINDS[k].name + '</span></span></button>').join('') + '</div>';
}
/** The composer, in the dialog or as the empty state. */
function nxComposerHtml(d, rows, ph) {
  const agents = (nxO() && nxO().agents) || [];
  const blank = !d.prompt.trim() && !(d.images && d.images.length) && NX_BLANK.includes(nxKind(d));
  const can = ((d.prompt.trim() && d.agent) || blank) && !d.busy;
  return '<div class="nx-comp"><div class="nx-ta"><div class="nx-hl" aria-hidden="true">' + nxHl(d.prompt) + '</div>' +
    '<textarea id="nxq" rows="' + rows + '" placeholder="' + esc(ph) + '" aria-label="What do you want to create?" spellcheck="true">' + esc(d.prompt) + '</textarea></div>' + nxAtMenu(d) + nxImsHtml(d) +
    '<div class="nx-send">' + (nxAttachOk(d) ? '<button type="button" class="nx-att" data-nx-attach title="Attach screenshots" aria-label="Attach screenshots">' + NX_I.image + '</button>' : '') +
    '<button type="button" class="nx-go" data-nx-go' + (can ? '' : ' disabled') + ' title="' + (blank ? 'Start a blank ' + nxKind(d) : 'Create') + '   ↩" aria-label="' + (blank ? 'Start a blank ' + nxKind(d) : 'Create') + '">' + NX_I.up + '</button></div></div>' +
    nxOptsHtml(d) + (nxLiveOk() && (nxKind(d) || (d.prompt.trim() && nxGuess(d.prompt))) === 'live' ? ntLiveRow() : '') +
    (!agents.length && nxO() ? '<p class="nx-err">' + (NX.remote ? 'No agent can be started on ' + esc(NX.remote.alias) + ' yet: connect one to arteffect there (arteffect setup on ' + esc(NX.remote.alias) + ').' : 'No agent can be started from here yet. Connect one in Settings › Agents.') + '</p>' : d.err ? '<p class="nx-err">' + esc(d.err) + '</p>' : '');
}
// ---- screenshots attached to the prompt --------------------------------------------------------------
/** Pasted, dropped or picked pictures go to the agent with the prompt (saved next to the request). */
const NX_MAX_IMS = 8;
const NX_IM_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
/** A live board starts from a route, not a picture, so its composer takes none. */
const nxAttachOk = (d) => !(nxLiveOk() && (nxKind(d) || (d.prompt.trim() && nxGuess(d.prompt))) === 'live');
function nxImsHtml(d) {
  if (!d.images || !d.images.length || !nxAttachOk(d)) return '';
  return '<div class="nx-ims">' + d.images.map((im, i) => '<span class="nx-im" title="' + esc(im.name) + '"><img src="' + im.url + '" alt="' + esc(im.name) + '">' +
    '<button type="button" data-nx-unattach="' + i + '" aria-label="Remove ' + esc(im.name) + '" title="Remove">' + NX_I.x + '</button></span>').join('') + '</div>';
}
/** The picture files among a paste's or a drop's items. */
function nxImageFiles(dt) {
  if (!dt) return [];
  const files = Array.from(dt.files || []);
  if (!files.length && dt.items) for (const it of Array.from(dt.items)) { if (it.kind === 'file') { const f = it.getAsFile(); if (f) files.push(f); } }
  return files.filter((f) => NX_IM_TYPES.includes(f.type));
}
const nxHasFiles = (dt) => !!dt && Array.from(dt.types || []).includes('Files');
function nxAttach(files) {
  const d = NX.draft;
  if (!d || d.busy || !files.length) return;
  d.images = d.images || [];
  let skipped = 0;
  for (const f of files) {
    if (d.images.length >= NX_MAX_IMS) { skipped++; continue; }
    if (f.size > 20 * 1048576) { d.err = (f.name || 'That picture') + ' is over 20 MB.'; continue; }
    d.images.push({ file: f, name: f.name && !/^image\.\w+$/.test(f.name) ? f.name : 'Screenshot ' + (d.images.length + 1), url: URL.createObjectURL(f) });
  }
  if (skipped) d.err = 'At most ' + NX_MAX_IMS + ' screenshots.';
  nxPaintComposer();
  const t = $('#nxq');
  if (t) t.focus({ preventScroll: true });
}
function nxUnattach(i) {
  const d = NX.draft;
  const im = d && d.images && d.images[i];
  if (!im) return;
  URL.revokeObjectURL(im.url);
  d.images.splice(i, 1);
  d.err = '';
  nxPaintComposer();
  const t = $('#nxq');
  if (t) t.focus({ preventScroll: true });
}
function nxPickFiles() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = NX_IM_TYPES.join(','); inp.multiple = true;
  inp.style.display = 'none';
  inp.onchange = () => { nxAttach(Array.from(inp.files || []).filter((f) => NX_IM_TYPES.includes(f.type))); inp.remove(); };
  document.body.appendChild(inp);
  inp.click();
}
const nxDataUrl = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('Couldn’t read ' + (f.name || 'a picture'))); r.readAsDataURL(f); });
function nxDropImages(d) { for (const im of (d && d.images) || []) URL.revokeObjectURL(im.url); }

/** Repaints the composer where it is (dialog or empty state), keeping the caret. */
function nxPaintComposer() {
  const root = $('#nxroot');
  if (!root) return;
  const d = NX.draft;
  if (root.closest('#ntp')) root.dataset.ph = ntPlaceholder();
  const ta = $('#nxq');
  const focus = ta && document.activeElement === ta;
  const a = ta ? ta.selectionStart : d.prompt.length, b = ta ? ta.selectionEnd : d.prompt.length;
  const pill = document.activeElement && root.contains(document.activeElement) && document.activeElement.dataset.nxDd;
  root.innerHTML = nxComposerHtml(d, Number(root.dataset.rows) || 4, root.dataset.ph || '');
  const t = $('#nxq');
  if (focus || root.dataset.autofocus) { t.focus({ preventScroll: true }); t.setSelectionRange(a, b); delete root.dataset.autofocus; }
  else if (pill) { const p = root.querySelector('[data-nx-dd="' + pill + '"]'); if (p) p.focus({ preventScroll: true }); }
  nxSyncScroll();
  // An open dropdown stays inside the window (a pill at the right of a narrow composer).
  const dd = root.querySelector('.nx-opts .nx-dd');
  if (dd) { const over = dd.getBoundingClientRect().right - (innerWidth - 8); if (over > 0) dd.style.left = -over + 'px'; }
}
function nxSyncScroll() { const t = $('#nxq'), h = $('#nxroot .nx-hl'); if (t && h) h.scrollTop = t.scrollTop; }
/** Where the caret is inside the box, for the @ menu: measured on the chip layer with a marker. */
function nxCaretAt(ta, pos) {
  const hl = ta.parentNode.querySelector('.nx-hl');
  const keep = hl.innerHTML;
  hl.innerHTML = esc(ta.value.slice(0, pos)) + '<span id="nxcaret">​</span>';
  const m = $('#nxcaret');
  const box = ta.closest('.nx-comp').getBoundingClientRect(), r = m.getBoundingClientRect();
  hl.innerHTML = keep;
  return { top: Math.round(r.bottom - box.top + 6), left: Math.max(8, Math.min(Math.round(r.left - box.left - 8), box.width - 210)) };
}
function nxOnInput(ta) {
  const d = NX.draft;
  d.prompt = ta.value;
  d.err = '';
  // A kind picked by @mention goes back to the agent choosing when its chip is deleted.
  if (d.kind && d.kindByAt && !nxMentioned(d.prompt)) { d.kind = null; d.kindByAt = false; }
  const upto = ta.value.slice(0, ta.selectionStart);
  const m = /(^|\s)@([A-Za-z0-9]*)$/.exec(upto);
  if (m) {
    const pos = nxCaretAt(ta, ta.selectionStart - m[2].length - 1);
    d.at = { q: m[2], i: d.at && d.at.q === m[2] ? d.at.i : 0, from: ta.selectionStart - m[2].length - 1, top: pos.top, left: pos.left };
  } else d.at = null;
  nxPaintComposer();
}
function nxPickAt(k) {
  const d = NX.draft;
  const ta = $('#nxq');
  const end = ta ? ta.selectionStart : d.prompt.length;
  const word = '@' + NX_KINDS[k].name + ' ';
  const at = d.at.from + word.length;
  d.prompt = d.prompt.slice(0, d.at.from) + word + d.prompt.slice(end).replace(/^ /, '');
  d.kind = k; d.kindByAt = true; d.at = null;
  nxPaintComposer();
  const t = $('#nxq');
  if (t) { t.focus(); t.setSelectionRange(at, at); }
}
function nxKey(e) {
  const d = NX.draft;
  const ta = e.target;
  if (d.at && d.at.list && d.at.list.length) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); d.at.i = (d.at.i + (e.key === 'ArrowDown' ? 1 : d.at.list.length - 1)) % d.at.list.length; return nxPaintComposer(); }
    if ((e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); return nxPickAt(d.at.list[d.at.i]); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); d.at = null; return nxPaintComposer(); }
  }
  // Backspace right after a chip takes the whole @Kind.
  if (e.key === 'Backspace' && ta.selectionStart === ta.selectionEnd) {
    const upto = ta.value.slice(0, ta.selectionStart);
    const m = new RegExp('(^|\\s)@(' + nxKinds().map((k) => NX_KINDS[k].name).join('|') + ') ?$', 'i').exec(upto);
    if (m) {
      e.preventDefault();
      const from = upto.length - m[0].length + m[1].length;
      ta.setRangeText('', from, ta.selectionStart, 'end');
      return nxOnInput(ta);
    }
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); return nxCreate(); }
  if (e.key === 'Escape' && $('#nxdlg')) { e.preventDefault(); e.stopPropagation(); if (d.dd) { d.dd = null; return nxPaintComposer(); } return nxClose(); }
}
function nxWire(root) {
  root.addEventListener('input', (e) => { if (e.target.id === 'nxq') nxOnInput(e.target); });
  root.addEventListener('keydown', (e) => { if (e.target.id === 'nxq') nxKey(e); else if (e.key === 'Escape' && NX.draft.dd) { e.stopPropagation(); NX.draft.dd = null; nxPaintComposer(); const q = $('#nxq'); if (q) q.focus(); } });
  root.addEventListener('scroll', (e) => { if (e.target.id === 'nxq') nxSyncScroll(); }, true);
  // Screenshots: paste in the prompt, drop on the composer, or the picture button. Handled here so a
  // Board behind the dialog doesn't take the paste as a picture of its own.
  root.addEventListener('paste', (e) => {
    const files = nxImageFiles(e.clipboardData);
    if (!files.length || !nxAttachOk(NX.draft)) return;
    e.preventDefault(); e.stopPropagation();
    nxAttach(files);
  });
  let over = 0;
  const dropOn = (on) => root.classList.toggle('nx-dropping', on);
  root.addEventListener('dragenter', (e) => { if (!nxHasFiles(e.dataTransfer) || !nxAttachOk(NX.draft)) return; e.preventDefault(); over++; dropOn(true); });
  root.addEventListener('dragover', (e) => { if (!nxHasFiles(e.dataTransfer) || !nxAttachOk(NX.draft)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; });
  root.addEventListener('dragleave', () => { over = Math.max(0, over - 1); if (!over) dropOn(false); });
  root.addEventListener('drop', (e) => {
    over = 0; dropOn(false);
    if (!nxHasFiles(e.dataTransfer)) return;
    e.preventDefault(); e.stopPropagation();
    if (!nxAttachOk(NX.draft)) return;
    const files = nxImageFiles(e.dataTransfer);
    if (!files.length) { NX.draft.err = 'Only PNG, JPEG, GIF and WebP pictures can be attached.'; return nxPaintComposer(); }
    nxAttach(files);
  });
  root.addEventListener('click', (e) => {
    const d = NX.draft;
    const b = e.target.closest('button');
    if (!b) { if (d.dd && !e.target.closest('.nx-dd')) { d.dd = null; nxPaintComposer(); } return; }
    const ds = b.dataset;
    if (ds.nxDd) { d.dd = d.dd === ds.nxDd ? null : ds.nxDd; d.at = null; return nxPaintComposer(); }
    if (ds.nxKind) { d.kind = d.kind === ds.nxKind || (!d.kind && nxMentioned(d.prompt) === ds.nxKind) ? null : ds.nxKind; d.kindByAt = false; if (!d.kind) d.prompt = d.prompt.replace(NX_MENTION(), '$1').replace(/\s{2,}/g, ' '); d.dd = null; nxPaintComposer(); return $('#nxq').focus(); }
    if (ds.nxFolder != null) { d.folder = ds.nxFolder; d.dd = null; nxPaintComposer(); return $('#nxq').focus(); }
    if (ds.nxAgent) { d.agent = ds.nxAgent; prefs.nxAgent = ds.nxAgent; savePrefs(); d.dd = null; nxPaintComposer(); return $('#nxq').focus(); }
    if (ds.nxAt) return nxPickAt(ds.nxAt);
    if (ds.nxAttach != null) return nxPickFiles();
    if (ds.nxUnattach != null) return nxUnattach(Number(ds.nxUnattach));
    if (ds.nxGo != null) return nxCreate();
  });
}
/** The new-exhibit dialog; folder ('' for Loose) picks where it's saved, else nxDefaultFolder(); kind, if given, is picked already (the + menu's New page, New board…). */
async function nxOpen(prompt, folder, host, kind) {
  // With tabs on top, New exhibit is the New tab page.
  if (!host && typeof ntp !== 'undefined' && BAR()) { ntpShow(); if ((prompt || kind) && NX.draft) { if (prompt) NX.draft.prompt = prompt; if (kind) NX.draft.kind = kind; nxPaintComposer(); } return; }
  NX.remote = null;
  if (host) {
    // A repo@host's + (D89): that host's viewer says which agents can start there.
    let opts;
    try { opts = await api('/api/remote/new?alias=' + encodeURIComponent(host)); } catch (e) { return toast('Couldn’t ask ' + host + ': ' + e.message); }
    const name = (folder || '').split('/').filter(Boolean).pop() || host;
    const known = (opts.folders || []).find((x) => x.path === folder);
    NX.remote = { alias: host, folder, opts: { kinds: opts.kinds, agents: opts.agents || [], folders: [known ? { ...known } : { path: folder, name, display: folder }] } };
  } else if (!NX.opts) await nxLoad();
  // No exhibits yet: the composer is already on the page (nxEmpty), so use it, not a second one in a
  // dialog. Two composers would share the draft and the #nxroot id, and each picture landed twice.
  const es = !host && $('#main .nx-es #nxroot');
  if (es) {
    const d = NX.draft || (NX.draft = nxNewDraft(''));
    if (prompt) d.prompt = prompt;
    if (kind && nxKinds().includes(kind)) d.kind = kind;
    if (folder) { nxKeepFolder(folder); d.folder = folder; } else if (folder === '') d.folder = '';
    es.dataset.autofocus = '1';
    return nxPaintComposer();
  }
  NX.draft = nxNewDraft(prompt);
  if (kind && nxKinds().includes(kind)) NX.draft.kind = kind;
  if (NX.remote) NX.draft.folder = folder;
  else if (folder) { nxKeepFolder(folder); NX.draft.folder = folder; }
  else if (folder === '') NX.draft.folder = '';
  $('#modal').innerHTML = '<div class="nx-bg" id="nxbg"><div class="nx-dlg" id="nxdlg" role="dialog" aria-modal="true" aria-labelledby="nxh">' +
    '<div class="nx-dh"><b id="nxh">What do you want to create?</b><button type="button" class="nx-x" data-nx-close aria-label="Close" title="Close   Esc">' + NX_I.x + '</button></div>' +
    '<div id="nxroot" data-rows="4" data-autofocus="1" data-ph="Describe what you want. For example: mock up three directions for the onboarding screen. Type @ to call out a kind"></div></div></div>';
  const bg = $('#nxbg');
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) nxClose(); });
  bg.querySelector('[data-nx-close]').onclick = nxClose;
  nxWire($('#nxroot'));
  nxPaintComposer();
}
function nxClose() { if ($('#nxdlg')) $('#modal').innerHTML = ''; NX.remote = null; }

/** The kinds that can start empty, made by you rather than an agent. */
const NX_BLANK = ['page', 'board'];
/** + › Page or Board: a blank one, open and ready to work in. No agent and no prompt. */
async function nxBlank(kind, folder, host) {
  const where = folder === undefined ? nxDefaultFolder() : folder;
  let out;
  try { out = await post('/api/blank', { kind, folder: where, ...(host ? { alias: host } : {}) }); }
  catch (e) { return toast('Couldn’t make a ' + kind + ': ' + e.message); }
  if (typeof ntp !== 'undefined' && ntp.open) ntpClose();
  nxClose();
  await loadList();
  const scope = host ? machineKey(host, where) : where || LOOSE;
  if (state.repoFilter && state.repoFilter !== scope) setScope(scope);
  if (EMBED || window.parent === window) location.hash = '#/' + encodeURIComponent(out.id);
  else toHost({ type: 'open', id: out.id });
}

async function nxCreate() {
  const d = NX.draft;
  if (d && !d.busy && d.prompt.trim() && nxLiveOk() && (nxKind(d) || nxGuess(d.prompt)) === 'live') return ntLiveCreate();
  // Page or Board picked and nothing said: a blank one to work in yourself.
  if (d && !d.busy && !d.prompt.trim() && !(d.images && d.images.length) && NX_BLANK.includes(nxKind(d))) return nxBlank(nxKind(d), d.folder, NX.remote ? NX.remote.alias : undefined);
  if (!d || d.busy || !d.prompt.trim() || !d.agent) return;
  d.busy = true; d.dd = null; d.at = null;
  nxPaintComposer();
  let out;
  const remote = NX.remote;
  try {
    const images = d.images && d.images.length ? await Promise.all(d.images.map((im) => nxDataUrl(im.file))) : undefined;
    out = remote
      ? await post('/api/remote/new', { alias: remote.alias, prompt: d.prompt.trim(), kind: nxKind(d), folder: d.folder, agent: d.agent, images })
      : await post('/api/new', { prompt: d.prompt.trim(), kind: nxKind(d), folder: d.folder, agent: d.agent, inApp: WORKBENCH, images });
  } catch (e) {
    d.busy = false; d.err = e.message; if (!$('#nxroot')) toast(d.err); return nxPaintComposer();
  }
  if (!out.ok) {
    d.busy = false;
    d.err = (out.error || 'Couldn’t open a terminal') + '.';
    if (!$('#nxroot') && !out.command) toast(d.err);
    nxPaintComposer();
    if (out.command) toast('Couldn’t open a terminal.', { label: 'Copy command', run: () => copyText(out.command) });
    return;
  }
  const agentName = nxAgentName(d.agent);
  nxDropImages(d);
  nxClose();
  if (typeof ntp !== 'undefined' && ntp.open) ntpClose();
  if (remote) {
    // The host's viewer has the request; the agent runs in a new shell there, and its exhibit
    // opens here as a remote exhibit pane once the host lists it (D89).
    launchInApp(out, remote.alias);
    nxWatchRemote(remote.alias, d.folder);
    NX.draft = null;
    return toast('Started ' + agentName + ' on ' + remote.alias + '. Its exhibit opens here when it’s made');
  }
  if (out.inApp) launchInApp(out);
  else toast(out.note ? 'Started ' + agentName + '. ' + out.note + '.' : 'Started ' + agentName + ' in a new terminal window');
  NX.draft = null;
  nxTake(out.requests || []);
  // Show the new row where it lives, and open it.
  const r = (out.requests || []).find((x) => x.key === out.key);
  if (r && state.repoFilter && state.repoFilter !== (r.store === 'repo' ? r.folder : LOOSE)) setScope(r.store === 'repo' ? r.folder : LOOSE);
  location.hash = '#/new:' + out.key;
}

/** A New exhibit asked of a host (D89): the first exhibit of that repo there that wasn't
 * listed before opens as a pane, once, within an hour. loadList() calls nxRemoteLanded(). */
function nxWatchRemote(alias, folder) {
  const before = new Set(state.exhibits.filter((a) => a.host === alias).map((a) => a.id));
  NX.remoteWait = { alias, folder, before, until: Date.now() + 3600_000 };
}
function nxRemoteLanded() {
  const w = NX.remoteWait;
  if (!w) return;
  if (Date.now() > w.until) { NX.remoteWait = null; return; }
  const a = state.exhibits.find((x) => x.host === w.alias && !w.before.has(x.id) && (!w.folder || repoOf(x) === w.folder));
  if (!a) return;
  NX.remoteWait = null;
  toHost({ type: 'open', id: a.id });
}

/** No exhibits at all yet: the composer is the empty state. */
function nxEmpty() {
  if (state.exhibits.length || !NX.opts) return false;
  if (!NX.draft) NX.draft = nxNewDraft('');
  $('#main').innerHTML = '<div class="card nx-card"><div class="nx-es"><div class="nx-esi">' + NX_I.grid + '</div><b>No exhibits yet</b>' +
    '<div class="nx-wrap" id="nxroot" data-rows="3" data-ph="Describe your first exhibit. Type @ to call out a kind"></div></div></div>';
  nxWire($('#nxroot'));
  nxPaintComposer();
  return true;
}

// ---- ⌘K: make what you typed ------------------------------------------------------------------------
function nxFinderRows(q) {
  const agents = (NX.opts && NX.opts.agents) || [];
  const ag = agents.find((a) => a.agent === prefs.nxAgent) || agents[0];
  const folders = (NX.opts && NX.opts.folders) || [];
  const f = folders.find((x) => x.path === nxDefaultFolder());
  const where = f ? '<span class="fwhere">' + esc(f.name) + '</span>' : '';
  return '<div class="fh" role="presentation">Create</div><ul role="presentation">' +
    (q && ag ? '<li role="option"><button class="fi nxf" data-nx-ask tabindex="-1"><span class="ti">' + nxLogo(ag.agent) + '</span><span class="name">Ask ' + esc(ag.name) + ' to make “' + esc(q) + '”</span>' + where + '</button></li>' : '') +
    '<li role="option"><button class="fi nxf" data-nx-new tabindex="-1"><span class="ti">' + NX_I.compose + '</span><span class="name">New exhibit…</span>' + where + '</button></li></ul>';
}
async function nxFinderPick(b, q) {
  closeSettings();
  if (b.dataset.nxAsk != null) {
    if (!NX.opts) await nxLoad();
    NX.draft = nxNewDraft(q);
    if (!NX.draft.agent) return nxOpen(q);
    return nxCreate();
  }
  nxOpen(q);
}
`;
