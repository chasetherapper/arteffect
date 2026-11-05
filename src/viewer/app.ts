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

async function select(id, version, tab) {
  state.current = id;
  state.version = version || null;
  state.tab = tab || 'preview';
  renderList();
  if (!id) return renderEmpty();
  try {
    state.detail = await api('/api/exhibits/' + encodeURIComponent(id));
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
      ? '<div class="canvas"><div class="frame"><iframe id="frame" title="' + esc(m.name) + '" sandbox="allow-scripts allow-popups allow-forms" src="' + frameSrc() + '"></iframe></div></div>'
      : '<div class="changes"><ul class="versions" id="versions"></ul><pre class="diff" id="diff"></pre></div>');
  $('#version').onchange = (e) => { state.version = e.target.value === d.version ? null : e.target.value; state.diffFor = e.target.value; writeHash(); render(); };
  document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => { state.tab = b.dataset.tab; writeHash(); render(); }));
  if (state.tab === 'changes') renderChanges();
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
  try { detail = await api('/api/exhibits/' + encodeURIComponent(state.current)); } catch { return select(null); }
  if (state.detail && detail.version === state.detail.version) return;
  const wasLatest = !state.version;
  state.detail = detail;
  if (wasLatest) state.diffFor = detail.version;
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
