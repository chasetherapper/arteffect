/** The viewer's single-page app. Self-contained: no network access beyond its own API. */
export const APP_HTML = /* html */ `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>arteffect</title>
<style>
  :root {
    color-scheme: light;
    --bg: #f6f7f9; --panel: #ffffff; --fg: #1b1f24; --muted: #5f6b7a; --line: #e1e5ea; --hover: #eef1f5;
    --accent: #5b5bd6; --accent-soft: #ecebfd; --add: #e6f6ea; --add-fg: #116329; --del: #fdecec; --del-fg: #a40e26;
    --canvas: #e9ecf0; --dot: #c9cfd7;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      color-scheme: dark;
      --bg: #0f1115; --panel: #16191f; --fg: #e6e9ee; --muted: #9aa4b2; --line: #262b33; --hover: #1d2129;
      --accent: #8b8bf5; --accent-soft: #23233f; --add: #12261a; --add-fg: #6fdd8b; --del: #2d1517; --del-fg: #ff8a8a;
      --canvas: #0b0d10; --dot: #232830;
    }
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body { font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg); background: var(--bg); display: grid; grid-template-columns: 300px 1fr; grid-template-rows: 52px 1fr; }
  button, input, select { font: inherit; color: inherit; }
  header.top { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; padding: 0 16px; background: var(--panel); border-bottom: 1px solid var(--line); }
  .brand { font-weight: 650; letter-spacing: -0.01em; display: flex; align-items: center; gap: 8px; }
  .brand i { width: 18px; height: 18px; border-radius: 5px; background: linear-gradient(135deg, var(--accent), #e5484d); display: inline-block; }
  .live { margin-left: auto; color: var(--muted); font-size: 12px; display: flex; align-items: center; gap: 6px; }
  .live b { width: 8px; height: 8px; border-radius: 50%; background: #9aa4b2; }
  .live.on b { background: #30a46c; box-shadow: 0 0 0 3px color-mix(in srgb, #30a46c 25%, transparent); }
  aside { background: var(--panel); border-right: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; }
  .filters { padding: 12px; display: grid; gap: 8px; border-bottom: 1px solid var(--line); }
  .filters input { width: 100%; padding: 7px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); }
  .seg { display: flex; background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 2px; }
  .seg button { flex: 1; border: 0; background: none; padding: 4px; border-radius: 6px; cursor: pointer; color: var(--muted); }
  .seg button[aria-pressed="true"] { background: var(--panel); color: var(--fg); box-shadow: 0 1px 2px rgb(0 0 0 / 8%); }
  ul.list { list-style: none; margin: 0; padding: 6px; overflow: auto; flex: 1; }
  ul.list li a { display: block; padding: 9px 10px; border-radius: 8px; color: inherit; text-decoration: none; }
  ul.list li a:hover { background: var(--hover); }
  ul.list li a[aria-current="true"] { background: var(--accent-soft); }
  .name { font-weight: 560; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { color: var(--muted); font-size: 12px; display: flex; gap: 6px; align-items: center; }
  .tag { font-size: 11px; padding: 1px 6px; border-radius: 99px; border: 1px solid var(--line); color: var(--muted); }
  .tag.repo { border-color: color-mix(in srgb, var(--accent) 40%, transparent); color: var(--accent); }
  main { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .bar { display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: var(--panel); border-bottom: 1px solid var(--line); flex-wrap: wrap; }
  .bar h1 { font-size: 16px; margin: 0; }
  .bar .id { color: var(--muted); font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .bar .spacer { flex: 1; }
  .bar select { padding: 5px 8px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); max-width: 320px; }
  .bar a.open { color: var(--muted); font-size: 13px; }
  .tabs { display: flex; gap: 2px; }
  .tabs button { border: 0; background: none; padding: 6px 10px; border-radius: 8px; cursor: pointer; color: var(--muted); }
  .tabs button[aria-selected="true"] { background: var(--hover); color: var(--fg); }
  .canvas { flex: 1; min-height: 0; background-color: var(--canvas); background-image: radial-gradient(var(--dot) 1px, transparent 1px); background-size: 18px 18px; padding: 24px; display: flex; }
  .frame { flex: 1; background: #fff; border-radius: 12px; box-shadow: 0 1px 3px rgb(0 0 0 / 10%), 0 8px 24px rgb(0 0 0 / 8%); overflow: hidden; display: flex; flex-direction: column; }
  .frame iframe { border: 0; width: 100%; flex: 1; background: #fff; }
  .changes { flex: 1; min-height: 0; display: grid; grid-template-columns: 300px 1fr; }
  .versions { border-right: 1px solid var(--line); overflow: auto; background: var(--panel); margin: 0; padding: 6px; list-style: none; }
  .versions button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: 9px 10px; border-radius: 8px; cursor: pointer; }
  .versions button:hover { background: var(--hover); }
  .versions button[aria-current="true"] { background: var(--accent-soft); }
  .versions .who { color: var(--muted); font-size: 12px; }
  pre.diff { margin: 0; overflow: auto; padding: 12px 0; font: 12.5px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--panel); }
  pre.diff span { display: block; padding: 0 16px; white-space: pre-wrap; word-break: break-word; }
  pre.diff .a { background: var(--add); color: var(--add-fg); }
  pre.diff .d { background: var(--del); color: var(--del-fg); }
  pre.diff .h { color: var(--accent); }
  pre.diff .f { color: var(--muted); font-weight: 600; padding-top: 8px; }
  .empty { margin: auto; max-width: 460px; text-align: center; color: var(--muted); padding: 24px; }
  .empty h2 { color: var(--fg); font-size: 18px; }
  .empty code { display: block; margin-top: 10px; padding: 10px; border-radius: 8px; background: var(--panel); border: 1px solid var(--line); color: var(--fg); font-size: 12.5px; text-align: left; }
  @media (max-width: 760px) {
    body { grid-template-columns: 1fr; grid-template-rows: 52px auto 1fr; }
    aside { max-height: 38vh; border-right: 0; border-bottom: 1px solid var(--line); }
    .changes { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
    .versions { max-height: 30vh; border-right: 0; border-bottom: 1px solid var(--line); }
    .canvas { padding: 12px; }
  }
  .pv { flex: 1; min-height: 0; display: flex; }
  .pv > .canvas, .pv > .cv { flex: 1; min-width: 0; }
  .cv { position: relative; overflow: hidden; background-color: var(--canvas); background-image: radial-gradient(var(--dot) 1px, transparent 1px); background-size: calc(18px * var(--z, 1)) calc(18px * var(--z, 1)); background-position: var(--bgx, 0) var(--bgy, 0); touch-action: none; user-select: none; cursor: default; }
  .cv.tool-hand, .cv.space { cursor: grab; }
  .cv.panning { cursor: grabbing; }
  .cv.tool-comment .ab-hit { cursor: crosshair; }
  .cv-world { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
  .ab { position: absolute; }
  .ab-label { position: absolute; left: 0; bottom: 100%; padding: 0 0 6px; font-size: calc(12px * var(--inv, 1)); color: var(--muted); white-space: nowrap; cursor: move; transform-origin: 0 100%; }
  .ab.sel .ab-label { color: var(--accent); font-weight: 600; }
  .ab-body { position: absolute; inset: 0; background: #fff; border-radius: 2px; box-shadow: 0 1px 3px rgb(0 0 0 / 12%), 0 8px 24px rgb(0 0 0 / 8%); overflow: hidden; }
  .ab.sel .ab-body { outline: calc(2px * var(--inv, 1)) solid var(--accent); }
  .ab iframe { border: 0; width: 100%; height: 100%; display: block; }
  .ab-hit { position: absolute; inset: 0; }
  .cv.tool-interact .ab-hit { pointer-events: none; }
  .cv.panning iframe, .cv.dragging iframe { pointer-events: none; }
  .pin { position: absolute; width: 26px; height: 26px; margin: -26px 0 0 0; border-radius: 13px 13px 13px 2px; background: var(--accent); color: #fff; font: 600 12px/26px system-ui, sans-serif; text-align: center; transform: scale(var(--inv, 1)); transform-origin: 0 100%; cursor: pointer; box-shadow: 0 2px 6px rgb(0 0 0 / 25%); border: 2px solid #fff; z-index: 2; }
  .pin.addressed { background: #30a46c; }
  .pin.resolved { background: #8b8d98; opacity: .7; }
  .pin.on { box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 45%, transparent); }
  .cv-pages { position: absolute; left: 12px; top: 12px; display: flex; gap: 4px; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 3px; box-shadow: 0 2px 8px rgb(0 0 0 / 8%); }
  .cv-pages button, .cv-tools button { border: 0; background: none; padding: 5px 10px; border-radius: 7px; cursor: pointer; color: var(--muted); }
  .cv-pages button[aria-pressed="true"], .cv-tools button[aria-pressed="true"] { background: var(--accent-soft); color: var(--fg); }
  .cv-tools { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); display: flex; align-items: center; gap: 2px; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 4px; box-shadow: 0 4px 16px rgb(0 0 0 / 12%); }
  .cv-tools .sep { width: 1px; height: 20px; background: var(--line); margin: 0 4px; }
  .cv-tools .zoom { min-width: 52px; text-align: center; font-variant-numeric: tabular-nums; color: var(--fg); }
  .cv-tools kbd { font: 10px ui-monospace, monospace; color: var(--muted); margin-left: 4px; }
  .cv-note { position: absolute; right: 12px; top: 12px; font-size: 12px; color: var(--muted); background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 4px 8px; }
  .cv-pop { position: absolute; width: 260px; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 8px; box-shadow: 0 8px 24px rgb(0 0 0 / 18%); z-index: 5; }
  .cv-pop textarea, .cp-reply textarea, .cp-new textarea { width: 100%; min-height: 64px; resize: vertical; border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px; background: var(--bg); font: inherit; color: inherit; }
  .row { display: flex; gap: 6px; justify-content: flex-end; margin-top: 6px; }
  .btn { border: 1px solid var(--line); background: var(--panel); border-radius: 7px; padding: 4px 10px; cursor: pointer; }
  .btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  .cpanel { width: 320px; flex: none; border-left: 1px solid var(--line); background: var(--panel); display: flex; flex-direction: column; min-height: 0; }
  .cpanel header { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--line); }
  .cpanel header h2 { font-size: 13px; margin: 0; }
  .cpanel .seg { margin-left: auto; }
  .cp-list { list-style: none; margin: 0; padding: 6px; overflow: auto; flex: 1; }
  .cp-item { border-radius: 8px; padding: 8px 10px; cursor: pointer; }
  .cp-item:hover { background: var(--hover); }
  .cp-item.on { background: var(--accent-soft); cursor: default; }
  .cp-head { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
  .cp-num { width: 20px; height: 20px; border-radius: 10px; background: var(--accent); color: #fff; font: 600 11px/20px system-ui; text-align: center; flex: none; }
  .cp-num.addressed { background: #30a46c; } .cp-num.resolved { background: #8b8d98; }
  .cp-msg { margin-top: 6px; white-space: pre-wrap; word-break: break-word; }
  .cp-msg b { font-weight: 600; } .cp-msg .agent { color: var(--accent); }
  .cp-msg small { color: var(--muted); font-size: 11px; margin-left: 4px; }
  .cp-reply { margin-top: 8px; }
  .cp-new { padding: 10px 12px; border-top: 1px solid var(--line); }
  .cp-empty { color: var(--muted); padding: 12px; font-size: 13px; }
  @media (max-width: 760px) { .pv { flex-direction: column; } .cpanel { width: auto; max-height: 40vh; border-left: 0; border-top: 1px solid var(--line); } }
</style>
</head>
<body>
<header class="top">
  <div class="brand"><i></i>arteffect</div>
  <span class="meta" id="repo"></span>
  <div class="live" id="live"><b></b><span>Connecting</span></div>
</header>
<aside>
  <div class="filters">
    <input id="q" type="search" placeholder="Search exhibits" aria-label="Search exhibits">
    <div class="seg" role="group" aria-label="Store">
      <button data-store="" aria-pressed="true">All</button>
      <button data-store="home" aria-pressed="false">Home</button>
      <button data-store="repo" aria-pressed="false">Repo</button>
    </div>
  </div>
  <ul class="list" id="list"></ul>
</aside>
<main id="main"></main>
<script>
const state = { exhibits: [], contentOrigin: '', store: '', q: '', current: null, detail: null, version: null, tab: 'preview', diffFor: null };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const short = (v) => (v || '').slice(0, 7);
function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return new Date(iso).toLocaleDateString();
}
async function api(path) {
  const r = await fetch(path);
  const body = await r.json();
  if (!r.ok) throw new Error(body.error || r.statusText);
  return body;
}

function readHash() {
  const [id, query] = location.hash.replace(/^#\\/?/, '').split('?');
  const p = new URLSearchParams(query || '');
  return { id: id || null, version: p.get('v'), tab: p.get('tab') || 'preview' };
}
function writeHash() {
  if (!state.current) return;
  const p = new URLSearchParams();
  if (state.version) p.set('v', state.version);
  if (state.tab !== 'preview') p.set('tab', state.tab);
  const h = '#/' + state.current + (p.toString() ? '?' + p : '');
  if (location.hash !== h) history.replaceState(null, '', h);
}

async function loadList() {
  const data = await api('/api/exhibits');
  state.exhibits = data.exhibits;
  state.contentOrigin = data.contentOrigin;
  $('#repo').textContent = data.repo ? 'repo: ' + data.repo : '';
  renderList();
}
function visible() {
  const q = state.q.toLowerCase();
  return state.exhibits.filter((a) => (!state.store || a.store === state.store) && (!q || [a.id, a.name, a.description, ...(a.tags || [])].join(' ').toLowerCase().includes(q)));
}
function renderList() {
  const items = visible();
  $('#list').innerHTML = items.length
    ? items.map((a) => '<li><a href="#/' + esc(a.id) + '" aria-current="' + (a.id === state.current) + '"><div class="name">' + esc(a.name) + '</div><div class="meta"><span>' + esc(a.type) + '</span><span class="tag ' + esc(a.store) + '">' + esc(a.store) + '</span><span>' + ago(a.updatedAt) + '</span></div></a></li>').join('')
    : '<li class="meta" style="padding:12px">' + (state.exhibits.length ? 'No exhibits match.' : 'No exhibits yet.') + '</li>';
}

function detailUrl() { return '/api/exhibits/' + encodeURIComponent(state.current) + (state.version ? '?version=' + encodeURIComponent(state.version) : ''); }

async function select(id, version, tab) {
  state.current = id;
  state.version = version || null;
  state.tab = tab || 'preview';
  renderList();
  if (!id) return renderEmpty();
  try {
    state.detail = await api(detailUrl());
  } catch (e) {
    state.detail = null;
    $('#main').innerHTML = '<div class="empty"><h2>Not found</h2><p>' + esc(e.message) + '</p></div>';
    return;
  }
  state.diffFor = state.version || state.detail.version;
  render();
}

function renderEmpty() {
  $('#main').innerHTML = state.exhibits.length
    ? '<div class="empty"><h2>Pick an exhibit</h2><p>Choose one from the list to preview it and see its history.</p></div>'
    : '<div class="empty"><h2>No exhibits yet</h2><p>Connect arteffect to your agent, then ask it to make something. It will show up here as soon as it is created.</p><code>claude mcp add arteffect -- npx -y arteffect mcp</code></div>';
}

function frameSrc() {
  return state.contentOrigin + '/a/' + encodeURIComponent(state.current) + '/' + (state.version || state.detail.version) + '/';
}

function render() {
  const d = state.detail;
  const m = d.manifest;
  const opts = d.history.map((h, i) => '<option value="' + h.version + '"' + ((state.version || d.version) === h.version ? ' selected' : '') + '>' + short(h.version) + ' · ' + esc(h.summary) + (i === 0 ? ' (latest)' : '') + '</option>').join('');
  $('#main').innerHTML =
    '<div class="bar"><div><h1>' + esc(m.name) + '</h1><div class="id">' + esc(m.id) + ' · ' + esc(m.type) + ' · ' + esc(d.store) + ' store</div></div>' +
    '<div class="tabs" role="tablist"><button role="tab" data-tab="preview" aria-selected="' + (state.tab === 'preview') + '">Preview</button><button role="tab" data-tab="changes" aria-selected="' + (state.tab === 'changes') + '">Changes</button></div>' +
    '<span class="spacer"></span><select id="version" aria-label="Version">' + opts + '</select>' +
    '<a class="open" href="' + frameSrc() + '" target="_blank" rel="noopener">Open ↗</a></div>' +
    (state.tab === 'preview'
      ? '<div class="pv">' + (m.type === 'canvas' ? canvasHtml() : '<div class="canvas"><div class="frame"><iframe id="frame" title="' + esc(m.name) + '" sandbox="allow-scripts allow-popups allow-forms" src="' + frameSrc() + '"></iframe></div></div>') + panelHtml() + '</div>'
      : '<div class="changes"><ul class="versions" id="versions"></ul><pre class="diff" id="diff"></pre></div>');
  $('#version').onchange = async (e) => {
    state.version = e.target.value === d.version ? null : e.target.value;
    state.diffFor = e.target.value;
    writeHash();
    if (m.type === 'canvas') state.detail = await api(detailUrl());
    render();
  };
  document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => { state.tab = b.dataset.tab; writeHash(); render(); }));
  if (state.tab === 'changes') renderChanges();
  if (state.tab === 'preview') { if (m.type === 'canvas') mountCanvas(); paintPanel(); }
  writeHash();
}

async function renderChanges() {
  const d = state.detail;
  $('#versions').innerHTML = d.history.map((h) => {
    const who = [h.agent, h.model].filter(Boolean).join(' · ');
    return '<li><button data-v="' + h.version + '" aria-current="' + (h.version === state.diffFor) + '"><div class="name">' + esc(h.summary) + '</div><div class="who">' + short(h.version) + ' · ' + ago(h.date) + (who ? ' · ' + esc(who) : '') + '</div>' + (h.task ? '<div class="who">' + esc(h.task) + '</div>' : '') + '</button></li>';
  }).join('');
  $('#versions').querySelectorAll('button').forEach((b) => (b.onclick = () => { state.diffFor = b.dataset.v; renderChanges(); }));
  const i = d.history.findIndex((h) => h.version === state.diffFor);
  const prev = d.history[i + 1];
  const out = $('#diff');
  if (!prev) { out.innerHTML = '<span class="f">First version: nothing to compare against.</span>'; return; }
  out.textContent = 'Loading…';
  const { diff } = await api('/api/exhibits/' + encodeURIComponent(state.current) + '/diff?from=' + prev.version + '&to=' + state.diffFor);
  out.innerHTML = diff.split('\\n').filter((l) => !/^(index |--- |\\+\\+\\+ |new file mode|deleted file mode)/.test(l)).map((l) => {
    const cls = l.startsWith('diff --git') ? 'f' : l.startsWith('@@') ? 'h' : l.startsWith('+') ? 'a' : l.startsWith('-') ? 'd' : '';
    const text = l.startsWith('diff --git') ? l.replace(/^diff --git a\\/exhibits\\/[^/]+\\/(\\S+).*$/, '$1') : l;
    return '<span class="' + cls + '">' + (esc(text) || ' ') + '</span>';
  }).join('') || '<span>No differences.</span>';
}

async function refresh(ids) {
  const before = new Set(state.exhibits.map((a) => a.id));
  await loadList();
  const added = state.exhibits.find((a) => !before.has(a.id));
  if (!state.current && added) return select(added.id);
  if (!state.current) return renderEmpty();
  if (ids.length && !ids.includes(state.current)) return;
  let detail;
  try { detail = await api(detailUrl()); } catch { return select(null); }
  const sig = (d) => d.version + '|' + (d.comments || []).map((t) => t.id + t.updatedAt).join(',');
  if (state.detail && sig(detail) === sig(state.detail)) return;
  const wasLatest = !state.version;
  const sameVersion = state.detail && detail.version === state.detail.version;
  state.detail = detail;
  if (wasLatest) state.diffFor = detail.version;
  if (state.tab === 'preview' && detail.manifest.type === 'canvas' && $('#cv')) {
    // Repaint in place so artboards keep their loaded pages and the view keeps its zoom.
    if (!sameVersion) return render();
    paintCanvas();
    paintPanel();
    return;
  }
  render();
}

function connect() {
  const live = $('#live');
  const es = new EventSource('/api/events');
  let dropped = false;
  es.onopen = () => {
    live.className = 'live on';
    live.querySelector('span').textContent = 'Live';
    if (dropped) refresh([]);
    dropped = false;
  };
  es.onerror = () => { dropped = true; live.className = 'live'; live.querySelector('span').textContent = 'Reconnecting'; };
  let boot = null;
  es.addEventListener('hello', (e) => {
    const id = JSON.parse(e.data).boot;
    // The viewer restarted, possibly with a newer build: reload to get its page code.
    if (boot && boot !== id) return location.reload();
    boot = id;
  });
  es.addEventListener('changed', (e) => refresh(JSON.parse(e.data).ids));
  // Catch up when the tab comes back into view, in case an event was missed.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh([]); });
}

// ---- comments panel (all exhibit types) and canvas view ----------------------
const cv = { id: null, page: null, z: 1, tx: 0, ty: 0, tool: 'move', fitted: {}, act: null, space: false, sel: null, openThread: null, show: 'open', pop: null };

async function post(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || r.statusText);
  return out;
}
function readOnly() { return !!state.version && state.version !== state.detail.version; }
function threadNumber(t) { return state.detail.comments.indexOf(t) + 1; }
function visibleThreads() {
  const all = state.detail.comments || [];
  return cv.show === 'all' ? all : all.filter((t) => t.status !== 'resolved');
}

function panelHtml() {
  return '<aside class="cpanel" aria-label="Comments"><header><h2>Comments</h2><div class="seg" role="group"><button data-show="open" aria-pressed="' + (cv.show === 'open') + '">Open</button><button data-show="all" aria-pressed="' + (cv.show === 'all') + '">All</button></div></header><ul class="cp-list" id="cplist"></ul>' +
    (state.detail.manifest.type === 'canvas'
      ? '<div class="cp-new meta">Press C, then click an artboard to pin a comment.</div>'
      : '<div class="cp-new"><textarea id="cpnew" placeholder="Leave a comment for the agent"></textarea><div class="row"><button class="btn primary" id="cpsend">Comment</button></div></div>') +
    '</aside>';
}

function paintPanel() {
  const list = $('#cplist');
  if (!list) return;
  const threads = visibleThreads();
  list.innerHTML = threads.length ? threads.map((t) => {
    const on = cv.openThread === t.id;
    const where = t.anchor && t.anchor.artboard ? ' · ' + esc(boardName(t.anchor.artboard)) : '';
    const msgs = (on ? t.messages : t.messages.slice(0, 1)).map((m) => '<div class="cp-msg"><b class="' + (m.author.kind === 'agent' ? 'agent' : '') + '">' + esc(m.author.name) + '</b><small>' + ago(m.at) + '</small><br>' + esc(m.body) + '</div>').join('');
    const more = !on && t.messages.length > 1 ? '<div class="cp-head" style="margin-top:4px">' + (t.messages.length - 1) + ' more</div>' : '';
    const reply = on ? '<div class="cp-reply"><textarea data-reply="' + t.id + '" placeholder="Reply"></textarea><div class="row">' +
      (t.status === 'resolved' ? '<button class="btn" data-status="open" data-t="' + t.id + '">Reopen</button>' : '<button class="btn" data-status="resolved" data-t="' + t.id + '">Resolve</button>') +
      '<button class="btn primary" data-send="' + t.id + '">Reply</button></div></div>' : '';
    return '<li class="cp-item' + (on ? ' on' : '') + '" data-thread="' + t.id + '"><div class="cp-head"><span class="cp-num ' + t.status + '">' + threadNumber(t) + '</span><span>' + esc(t.status) + where + ' · on ' + short(t.version) + '</span></div>' + msgs + more + reply + '</li>';
  }).join('') : '<li class="cp-empty">' + (cv.show === 'open' ? 'No open comments.' : 'No comments yet.') + '</li>';
  list.querySelectorAll('.cp-item').forEach((li) => (li.onclick = (e) => {
    if (e.target.closest('textarea, button')) return;
    cv.openThread = cv.openThread === li.dataset.thread ? null : li.dataset.thread;
    const t = state.detail.comments.find((x) => x.id === cv.openThread);
    if (t && t.anchor && t.anchor.page && t.anchor.page !== cv.page) { cv.page = t.anchor.page; paintCanvas(); }
    paintPanel(); paintPins();
  }));
  list.querySelectorAll('[data-send]').forEach((b) => (b.onclick = () => sendReply(b.dataset.send, {})));
  list.querySelectorAll('[data-status]').forEach((b) => (b.onclick = () => sendReply(b.dataset.t, { status: b.dataset.status })));
  document.querySelectorAll('.cpanel [data-show]').forEach((b) => (b.onclick = () => { cv.show = b.dataset.show; document.querySelectorAll('.cpanel [data-show]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); paintPanel(); paintPins(); }));
  const send = $('#cpsend');
  if (send) send.onclick = async () => {
    const body = $('#cpnew').value.trim();
    if (!body) return;
    await post('/api/exhibits/' + encodeURIComponent(state.current) + '/comments', { body });
    $('#cpnew').value = '';
    refresh([]);
  };
}

async function sendReply(threadId, extra) {
  const box = document.querySelector('[data-reply="' + threadId + '"]');
  const body = box ? box.value.trim() : '';
  if (!body && !extra.status) return;
  await post('/api/exhibits/' + encodeURIComponent(state.current) + '/comments/' + threadId, Object.assign(body ? { body } : {}, extra));
  refresh([]);
}

function boardName(id) {
  for (const p of (state.detail.canvas || { pages: [] }).pages) for (const b of p.artboards) if (b.id === id) return b.name;
  return id;
}
function currentPage() {
  const pages = state.detail.canvas.pages;
  return pages.find((p) => p.id === cv.page) || pages[0];
}

function canvasHtml() {
  return '<div class="cv tool-' + cv.tool + '" id="cv" tabindex="0" aria-label="Canvas"><div class="cv-world" id="world"></div><div class="cv-pages" id="pages"></div>' +
    (readOnly() ? '<div class="cv-note">Viewing an old version · read only</div>' : '') +
    '<div class="cv-tools" role="toolbar">' +
    [['move', 'Move', 'V'], ['hand', 'Pan', 'H'], ['comment', 'Comment', 'C'], ['interact', 'Interact', 'I']].map((t) => '<button data-tool="' + t[0] + '" aria-pressed="' + (cv.tool === t[0]) + '" title="' + t[1] + ' (' + t[2] + ')">' + t[1] + '<kbd>' + t[2] + '</kbd></button>').join('') +
    '<span class="sep"></span><button data-zoom="out" title="Zoom out (-)">−</button><span class="zoom" id="zoom"></span><button data-zoom="in" title="Zoom in (+)">+</button><button data-zoom="fit" title="Zoom to fit (Shift+1)">Fit</button></div></div>';
}

function mountCanvas() {
  const el = $('#cv');
  if (cv.id !== state.current) { cv.id = state.current; cv.page = null; cv.fitted = {}; cv.sel = null; cv.openThread = null; }
  if (!state.detail.canvas.pages.some((p) => p.id === cv.page)) cv.page = state.detail.canvas.pages[0].id;
  el.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  el.querySelectorAll('[data-zoom]').forEach((b) => (b.onclick = () => {
    const r = el.getBoundingClientRect();
    if (b.dataset.zoom === 'fit') fit(); else zoomAt(b.dataset.zoom === 'in' ? 1.25 : 0.8, r.width / 2, r.height / 2);
  }));
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  paintCanvas();
  if (!cv.fitted[cv.page]) requestAnimationFrame(() => fit());
}

function paintCanvas() {
  const el = $('#cv');
  if (!el || !state.detail.canvas) return;
  const pages = state.detail.canvas.pages;
  $('#pages').innerHTML = pages.map((p) => '<button data-page="' + esc(p.id) + '" aria-pressed="' + (p.id === cv.page) + '">' + esc(p.name) + ' <span class="meta" style="display:inline">' + p.artboards.length + '</span></button>').join('');
  $('#pages').querySelectorAll('button').forEach((b) => (b.onclick = () => { cv.page = b.dataset.page; cv.sel = null; paintCanvas(); if (!cv.fitted[cv.page]) fit(); }));
  const world = $('#world');
  const page = currentPage();
  const keep = new Set();
  const base = state.contentOrigin + '/a/' + encodeURIComponent(state.current) + '/' + (state.detail.shownVersion || state.detail.version) + '/';
  for (const b of page.artboards) {
    keep.add(b.id);
    let node = world.querySelector('[data-board="' + CSS.escape(b.id) + '"]');
    if (!node) {
      node = document.createElement('div');
      node.className = 'ab';
      node.dataset.board = b.id;
      node.innerHTML = '<div class="ab-label"></div><div class="ab-body"><iframe sandbox="allow-scripts allow-popups allow-forms"></iframe><div class="ab-hit"></div><div class="pins"></div></div>';
      world.appendChild(node);
    }
    const src = base + b.file.split('/').map(encodeURIComponent).join('/');
    const frame = node.querySelector('iframe');
    if (frame.dataset.src !== src) { frame.dataset.src = src; frame.src = src; frame.title = b.name; }
    if (!(cv.act && cv.act.kind === 'drag' && cv.act.board === b.id)) { node.style.left = b.x + 'px'; node.style.top = b.y + 'px'; }
    node.style.width = b.width + 'px';
    node.style.height = b.height + 'px';
    node.querySelector('.ab-label').textContent = b.name + '  ' + b.width + '×' + b.height;
    node.classList.toggle('sel', cv.sel === b.id);
  }
  world.querySelectorAll('.ab').forEach((n) => { if (!keep.has(n.dataset.board)) n.remove(); });
  paintPins();
  applyTransform();
}

function paintPins() {
  const world = $('#world');
  if (!world || !state.detail.canvas) return;
  world.querySelectorAll('.pins').forEach((p) => (p.innerHTML = ''));
  for (const t of visibleThreads()) {
    const a = t.anchor || {};
    if (!a.artboard || (a.page && a.page !== cv.page)) continue;
    const node = world.querySelector('[data-board="' + CSS.escape(a.artboard) + '"] .pins');
    if (!node) continue;
    const pin = document.createElement('div');
    pin.className = 'pin ' + t.status + (cv.openThread === t.id ? ' on' : '');
    pin.style.left = ((a.x || 0) * 100) + '%';
    pin.style.top = ((a.y || 0) * 100) + '%';
    pin.textContent = threadNumber(t);
    pin.title = t.messages[0].body;
    pin.dataset.thread = t.id;
    node.appendChild(pin);
  }
}

function applyTransform() {
  const el = $('#cv');
  const world = $('#world');
  if (!el || !world) return;
  world.style.transform = 'translate(' + cv.tx + 'px,' + cv.ty + 'px) scale(' + cv.z + ')';
  el.style.setProperty('--z', cv.z);
  el.style.setProperty('--inv', 1 / cv.z);
  el.style.setProperty('--bgx', cv.tx + 'px');
  el.style.setProperty('--bgy', cv.ty + 'px');
  const zoom = $('#zoom');
  if (zoom) zoom.textContent = Math.round(cv.z * 100) + '%';
}

function fit() {
  const el = $('#cv');
  const page = currentPage();
  if (!el || !page) return;
  cv.fitted[cv.page] = true;
  const r = el.getBoundingClientRect();
  if (!page.artboards.length) { cv.z = 1; cv.tx = r.width / 2; cv.ty = r.height / 2; return applyTransform(); }
  const minX = Math.min(...page.artboards.map((b) => b.x)), minY = Math.min(...page.artboards.map((b) => b.y));
  const maxX = Math.max(...page.artboards.map((b) => b.x + b.width)), maxY = Math.max(...page.artboards.map((b) => b.y + b.height));
  const pad = 80;
  cv.z = Math.max(0.05, Math.min(1, Math.min((r.width - pad * 2) / (maxX - minX), (r.height - pad * 2 - 40) / (maxY - minY))));
  cv.tx = (r.width - (maxX - minX) * cv.z) / 2 - minX * cv.z;
  cv.ty = (r.height - 40 - (maxY - minY) * cv.z) / 2 - minY * cv.z + 10;
  applyTransform();
}

function zoomAt(factor, cx, cy) {
  const z = Math.max(0.05, Math.min(4, cv.z * factor));
  const wx = (cx - cv.tx) / cv.z, wy = (cy - cv.ty) / cv.z;
  cv.z = z;
  cv.tx = cx - wx * z;
  cv.ty = cy - wy * z;
  applyTransform();
}

function setTool(t) {
  cv.tool = t;
  const el = $('#cv');
  if (!el) return;
  el.className = 'cv tool-' + t + (cv.space ? ' space' : '');
  el.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
  closePop();
}

function onWheel(e) {
  e.preventDefault();
  const r = $('#cv').getBoundingClientRect();
  if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
  else { cv.tx -= e.deltaX; cv.ty -= e.deltaY; applyTransform(); }
}

function boardAt(target) {
  const node = target.closest('.ab');
  if (!node) return null;
  return currentPage().artboards.find((b) => b.id === node.dataset.board) || null;
}

function onDown(e) {
  const el = $('#cv');
  if (e.target.closest('.cv-tools, .cv-pages, .cv-pop, .cv-note')) return;
  el.focus({ preventScroll: true });
  const pin = e.target.closest('.pin');
  if (pin) { cv.openThread = pin.dataset.thread; paintPanel(); paintPins(); return; }
  const board = boardAt(e.target);
  const panning = cv.tool === 'hand' || cv.space || e.button === 1 || !board;
  if (panning) {
    closePop();
    if (!board) { cv.sel = null; paintCanvas(); }
    cv.act = { kind: 'pan', sx: e.clientX, sy: e.clientY, tx: cv.tx, ty: cv.ty };
    el.classList.add('panning');
    el.setPointerCapture(e.pointerId);
    return;
  }
  if (cv.tool === 'comment') {
    if (readOnly()) return;
    const rect = e.target.closest('.ab-body').getBoundingClientRect();
    openPop(board, (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height, e);
    return;
  }
  if (cv.tool === 'move' || e.target.closest('.ab-label')) {
    cv.sel = board.id;
    paintCanvas();
    if (readOnly()) return;
    cv.act = { kind: 'drag', board: board.id, sx: e.clientX, sy: e.clientY, bx: board.x, by: board.y, moved: false };
    el.classList.add('dragging');
    el.setPointerCapture(e.pointerId);
  }
}

function onMove(e) {
  const a = cv.act;
  if (!a) return;
  if (a.kind === 'pan') { cv.tx = a.tx + e.clientX - a.sx; cv.ty = a.ty + e.clientY - a.sy; applyTransform(); return; }
  const dx = (e.clientX - a.sx) / cv.z, dy = (e.clientY - a.sy) / cv.z;
  if (Math.abs(dx) + Math.abs(dy) > 2 / cv.z) a.moved = true;
  const b = currentPage().artboards.find((x) => x.id === a.board);
  b.x = Math.round(a.bx + dx);
  b.y = Math.round(a.by + dy);
  const node = $('#world').querySelector('[data-board="' + CSS.escape(a.board) + '"]');
  node.style.left = b.x + 'px';
  node.style.top = b.y + 'px';
}

async function onUp() {
  const a = cv.act;
  cv.act = null;
  const el = $('#cv');
  if (el) el.classList.remove('panning', 'dragging');
  if (!a || a.kind !== 'drag' || !a.moved) return;
  const b = currentPage().artboards.find((x) => x.id === a.board);
  try { await post('/api/exhibits/' + encodeURIComponent(state.current) + '/layout', { moves: [{ artboard: b.id, x: b.x, y: b.y }] }); }
  catch (err) { alert('Could not save the move: ' + err.message); refresh([]); }
}

function openPop(board, fx, fy, e) {
  closePop();
  const el = $('#cv');
  const r = el.getBoundingClientRect();
  const pop = document.createElement('div');
  pop.className = 'cv-pop';
  pop.style.left = Math.min(r.width - 270, e.clientX - r.left + 8) + 'px';
  pop.style.top = Math.min(r.height - 140, e.clientY - r.top + 8) + 'px';
  pop.innerHTML = '<div class="meta" style="margin-bottom:6px">Comment on ' + esc(board.name) + '</div><textarea placeholder="What should change?"></textarea><div class="row"><button class="btn" data-x>Cancel</button><button class="btn primary" data-ok>Comment</button></div>';
  el.appendChild(pop);
  cv.pop = pop;
  const ta = pop.querySelector('textarea');
  ta.focus();
  const submit = async () => {
    const body = ta.value.trim();
    if (!body) return;
    const { thread } = await post('/api/exhibits/' + encodeURIComponent(state.current) + '/comments', { body, anchor: { page: cv.page, artboard: board.id, x: fx, y: fy } });
    closePop();
    cv.openThread = thread.id;
    refresh([]);
  };
  pop.querySelector('[data-ok]').onclick = submit;
  pop.querySelector('[data-x]').onclick = closePop;
  ta.onkeydown = (ev) => { if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) submit(); if (ev.key === 'Escape') closePop(); };
}
function closePop() { if (cv.pop) { cv.pop.remove(); cv.pop = null; } }

document.addEventListener('keydown', (e) => {
  if (!$('#cv') || e.target.closest('textarea, input, select')) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { if (!cv.space) { cv.space = true; $('#cv').classList.add('space'); } e.preventDefault(); return; }
  if (e.shiftKey && (k === '!' || k === '1')) return fit();
  if (e.shiftKey && (k === ')' || k === '0')) { const r = $('#cv').getBoundingClientRect(); return zoomAt(1 / cv.z, r.width / 2, r.height / 2); }
  if (k === '=' || k === '+') { const r = $('#cv').getBoundingClientRect(); return zoomAt(1.25, r.width / 2, r.height / 2); }
  if (k === '-') { const r = $('#cv').getBoundingClientRect(); return zoomAt(0.8, r.width / 2, r.height / 2); }
  if (k === 'escape') { closePop(); cv.sel = null; return paintCanvas(); }
  const tools = { v: 'move', h: 'hand', c: 'comment', i: 'interact' };
  if (tools[k] && !e.metaKey && !e.ctrlKey) setTool(tools[k]);
});
document.addEventListener('keyup', (e) => { if (e.key === ' ' && $('#cv')) { cv.space = false; $('#cv').classList.remove('space'); } });

$('#q').oninput = (e) => { state.q = e.target.value; renderList(); };
document.querySelectorAll('.seg button').forEach((b) => (b.onclick = () => {
  state.store = b.dataset.store;
  document.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  renderList();
}));
window.addEventListener('hashchange', () => { const h = readHash(); if (h.id !== state.current || h.version !== state.version || h.tab !== state.tab) select(h.id, h.version, h.tab); });

(async () => {
  await loadList();
  const h = readHash();
  await select(h.id || (state.exhibits[0] && state.exhibits[0].id) || null, h.version, h.tab);
  connect();
})();
</script>
</body>
</html>`;
