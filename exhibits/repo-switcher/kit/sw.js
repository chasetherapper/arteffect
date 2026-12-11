/* Repo switcher board: a port of the workbench's project switcher (?embed=switcher in
   src/viewer/app.ts on tty7-m0-spike) with fictional data. Rendering, keys and mouse behave
   as built; what Enter/click would do in the app shows as a toast instead. */
(function () {
const LOGO = {"claude": "<svg height=\"64\" viewBox=\"0 0 24 24\" width=\"64\" xmlns=\"http://www.w3.org/2000/svg\"><path clip-rule=\"evenodd\" d=\"M20.998 10.949H24v3.102h-3v3.028h-1.487V20H18v-2.921h-1.487V20H15v-2.921H9V20H7.488v-2.921H6V20H4.487v-2.921H3V14.05H0V10.95h3V5h17.998v5.949zM6 10.949h1.488V8.102H6v2.847zm10.51 0H18V8.102h-1.49v2.847z\" fill=\"#D97757\" fill-rule=\"evenodd\"></path></svg>", "codex": "<svg height=\"64\" viewBox=\"0 0 24 24\" width=\"64\" xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M19.503 0H4.496A4.496 4.496 0 000 4.496v15.007A4.496 4.496 0 004.496 24h15.007A4.496 4.496 0 0024 19.503V4.496A4.496 4.496 0 0019.503 0z\" fill=\"#fff\"></path><path d=\"M9.064 3.344a4.578 4.578 0 012.285-.312c1 .115 1.891.54 2.673 1.275.01.01.024.017.037.021a.09.09 0 00.043 0 4.55 4.55 0 013.046.275l.047.022.116.057a4.581 4.581 0 012.188 2.399c.209.51.313 1.041.315 1.595a4.24 4.24 0 01-.134 1.223.123.123 0 00.03.115c.594.607.988 1.33 1.183 2.17.289 1.425-.007 2.71-.887 3.854l-.136.166a4.548 4.548 0 01-2.201 1.388.123.123 0 00-.081.076c-.191.551-.383 1.023-.74 1.494-.9 1.187-2.222 1.846-3.711 1.838-1.187-.006-2.239-.44-3.157-1.302a.107.107 0 00-.105-.024c-.388.125-.78.143-1.204.138a4.441 4.441 0 01-1.945-.466 4.544 4.544 0 01-1.61-1.335c-.152-.202-.303-.392-.414-.617a5.81 5.81 0 01-.37-.961 4.582 4.582 0 01-.014-2.298.124.124 0 00.006-.056.085.085 0 00-.027-.048 4.467 4.467 0 01-1.034-1.651 3.896 3.896 0 01-.251-1.192 5.189 5.189 0 01.141-1.6c.337-1.112.982-1.985 1.933-2.618.212-.141.413-.251.601-.33.215-.089.43-.164.646-.227a.098.098 0 00.065-.066 4.51 4.51 0 01.829-1.615 4.535 4.535 0 011.837-1.388zm3.482 10.565a.637.637 0 000 1.272h3.636a.637.637 0 100-1.272h-3.636zM8.462 9.23a.637.637 0 00-1.106.631l1.272 2.224-1.266 2.136a.636.636 0 101.095.649l1.454-2.455a.636.636 0 00.005-.64L8.462 9.23z\" fill=\"url(#lobe-icons-codex-_R_0_)\"></path><defs><linearGradient gradientUnits=\"userSpaceOnUse\" id=\"lobe-icons-codex-_R_0_\" x1=\"12\" x2=\"12\" y1=\"3\" y2=\"21\"><stop stop-color=\"#B1A7FF\"></stop><stop offset=\".5\" stop-color=\"#7A9DFF\"></stop><stop offset=\"1\" stop-color=\"#3941FF\"></stop></linearGradient></defs></svg>", "opencode": "<svg fill=\"#1f1f1e\" fill-rule=\"evenodd\" height=\"64\" viewBox=\"0 0 24 24\" width=\"64\" xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M16 6H8v12h8V6zm4 16H4V2h16v20z\"></path></svg>"};
const H = '/Users/dev';
const min = 60000, now = Date.now();
const iso = (ms) => new Date(now - ms).toISOString();
const agent = (slug, name, bg) => ({ slug, name, bg, fg: '#ffffff', icon: LOGO[slug] || null });
const CLAUDE = agent('claude', 'Claude Code', '#D97757'), CODEX = agent('codex', 'Codex', '#5b5fe6'), OPENCODE = agent('opencode', 'OpenCode', '#6b6b66');
const state = {
  repoFilter: '', alone: 't1', remote: [],
  repos: [
    { path: H + '/Code/northwind', name: 'northwind', branch: 'main' },
    { path: H + '/Code/lumen-docs', name: 'lumen-docs', branch: 'docs-v2' },
    { path: H + '/Code/orbit-ui', name: 'orbit-ui', branch: 'main' },
    { path: H + '/Code/fieldnotes', name: 'fieldnotes', branch: 'main' },
    { path: H + '/Code/tidepool', name: 'tidepool', branch: 'refactor/sync' },
  ],
  terms: [
    { pane: 1, title: 'claude', cwd: H + '/Code/northwind', repo: H + '/Code/northwind', agent: CLAUDE, status: { state: 'working', since: now - 3 * min } },
    { pane: 2, title: 'zsh', cwd: H + '/Code/northwind/web', repo: H + '/Code/northwind' },
    { pane: 3, title: 'codex', cwd: H + '/Code/lumen-docs', repo: H + '/Code/lumen-docs', agent: CODEX, status: { state: 'waiting', message: 'Allow npm test?', since: now - min } },
    { pane: 4, title: 'opencode', cwd: H + '/Code/orbit-ui', repo: H + '/Code/orbit-ui', agent: OPENCODE, status: { state: 'done', unseen: true, since: now - 6 * min } },
    { pane: 5, title: 'zsh', cwd: '/home/dev/projects/atlas', repo: '/home/dev/projects/atlas', host: 'studio' },
    { pane: 6, title: 'claude', cwd: '/home/dev/projects/atlas', repo: '/home/dev/projects/atlas', host: 'studio', agent: CLAUDE },
    { pane: 7, title: 'htop', cwd: '/home/dev', host: 'studio' },
    { pane: 8, title: 'zsh', cwd: H + '/Downloads' },
  ],
  exhibits: [
    { id: 'checkout', name: 'Checkout flow', type: 'canvas', updatedAt: iso(4 * min), repo: H + '/Code/northwind' },
    { id: 'pricing', name: 'Pricing table', type: 'html', updatedAt: iso(50 * min), repo: H + '/Code/northwind' },
    { id: 'onboard', name: 'Onboarding emails', type: 'markdown', updatedAt: iso(26 * 3600000), repo: H + '/Code/northwind' },
    { id: 'funnel', name: 'Signup funnel', type: 'data', updatedAt: iso(3 * 86400000), repo: H + '/Code/northwind' },
    { id: 'apiref', name: 'API reference', type: 'markdown', updatedAt: iso(20 * min), repo: H + '/Code/lumen-docs' },
    { id: 'changelog', name: 'Changelog', type: 'html', updatedAt: iso(5 * 3600000), repo: H + '/Code/lumen-docs' },
    { id: 'arch', name: 'Sync architecture', type: 'mermaid', updatedAt: iso(2 * 86400000), repo: H + '/Code/lumen-docs' },
    { id: 'buttons', name: 'Button states', type: 'canvas', updatedAt: iso(7 * min), repo: H + '/Code/orbit-ui' },
    { id: 'tokens', name: 'Color tokens', type: 'svg', updatedAt: iso(9 * 86400000), repo: H + '/Code/orbit-ui' },
    { id: 'deck', name: 'Q1 field study', type: 'slides', updatedAt: iso(12 * 86400000), repo: H + '/Code/fieldnotes' },
    { id: 'sketch', name: 'Scratch notes', type: 'markdown', updatedAt: iso(2 * 3600000) },
    { id: 'logo', name: 'Logo ideas', type: 'image', updatedAt: iso(6 * 86400000) },
  ],
};
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function ago(v) {
  const s = (Date.now() - new Date(v).getTime()) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  if (s < 172800) return 'yesterday';
  const d = new Date(v); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
const sv = (d, n) => '<svg width="' + (n || 16) + '" height="' + (n || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const ti = (d) => '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const PLUS = sv('<path d="M12 7v10M7 12h10"/>');
const STACK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>';
const TERM_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M7.5 10l2.5 2-2.5 2M12.5 14h4"/></svg>';
const TYPE = { html: 'HTML', markdown: 'Markdown', svg: 'SVG', data: 'Table', canvas: 'Board', mermaid: 'Diagram', image: 'Image', pdf: 'PDF', slides: 'Deck' };
const TYPE_ICON = {
  html: ti('<path d="M8 8l-4 4 4 4M16 8l4 4-4 4"/>'),
  markdown: ti('<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>'),
  svg: ti('<circle cx="7" cy="7" r="4"/><rect x="13" y="13" width="8" height="8" rx="1"/><path d="M10 10l3 3"/>'),
  data: ti('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>'),
  canvas: ti('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
  mermaid: ti('<rect x="3" y="3" width="7" height="5" rx="1"/><rect x="14" y="16" width="7" height="5" rx="1"/><path d="M6.5 8v4.5h11V16"/>'),
  image: ti('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>'),
  slides: ti('<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M12 16v4M8 20h8"/>'),
};
const projectMark = (name, all) => '<span class="av" aria-hidden="true">' + (all ? STACK : esc((name || '?').trim().charAt(0) || '?')) + '</span>';
function termStatus(t) {
  const st = t && t.status;
  if (!st) return null;
  const since = st.since ? ago(new Date(st.since).toISOString()) : '';
  if (st.state === 'working') return { cls: 'working', text: 'Working' + (since && since !== 'now' ? ' for ' + since : '') };
  if (st.state === 'waiting') return { cls: 'needs', text: 'Needs you' + (st.message ? ': ' + st.message : '') };
  if (st.state === 'done' && st.unseen) return { cls: 'done', text: 'Finished' + (since && since !== 'now' ? ' ' + since + ' ago' : '') };
  return null;
}
function termIcon(t) {
  const ag = t && t.agent;
  if (!ag) return '<span class="ti">' + TERM_ICON + '</span>';
  const s = termStatus(t);
  const mark = ag.icon ? '<i class="agm" style="' + esc('--m: url("data:image/svg+xml,' + encodeURIComponent(ag.icon) + '")') + '"></i>' : TERM_ICON;
  return '<span class="ti ag" style="background:' + ag.bg + ';color:' + ag.fg + '" title="' + esc(ag.name) + '">' + mark + (s ? '<i class="sd ' + s.cls + '"></i>' : '') + '</span>';
}
const baseName = (p) => String(p).split('/').filter(Boolean).pop() || String(p);
const machineKey = (alias, repo) => 'ssh:' + alias + (repo ? ':' + repo : '');
const machineLabel = (k) => (k.repo ? baseName(k.repo) + '@' + k.alias : k.alias);

const sw = { pi: 0, ii: 0, right: false, projects: [], items: [] };
function swProjects() {
  const known = new Set(state.repos.map((r) => r.path));
  const map = new Map();
  const get = (path) => {
    if (!map.has(path)) {
      const repo = state.repos.find((r) => r.path === path) || null;
      map.set(path, { key: path || 'loose', path, repo, name: repo ? repo.name : path ? baseName(path) : 'Loose', terms: [], exhibits: [], last: '' });
    }
    return map.get(path);
  };
  for (const r of state.repos) get(r.path);
  const remote = new Map();
  for (const t of state.terms) {
    if (!t.host) { get(t.repo || '').terms.push(t); continue; }
    const mk = { alias: t.host, repo: t.repo || null };
    const key = machineKey(mk.alias, mk.repo);
    if (!remote.has(key)) remote.set(key, { key, path: mk.repo, host: mk.alias, repo: null, name: machineLabel(mk), terms: [], exhibits: [], last: '' });
    remote.get(key).terms.push(t);
  }
  for (const a of state.exhibits) {
    const p = get(a.repo && known.has(a.repo) ? a.repo : '');
    p.exhibits.push(a);
    if ((a.updatedAt || '') > p.last) p.last = a.updatedAt;
  }
  for (const p of [...map.values(), ...remote.values()]) p.exhibits.sort((x, y) => (y.updatedAt || '').localeCompare(x.updatedAt || ''));
  const ps = [...map.values()].filter((p) => p.path && (p.terms.length || p.exhibits.length)).concat([...remote.values()])
    .sort((x, y) => (y.terms.length ? 1 : 0) - (x.terms.length ? 1 : 0) || y.last.localeCompare(x.last));
  const loose = map.get('');
  if (loose && (loose.terms.length || loose.exhibits.length)) ps.push(loose);
  return ps;
}
const swHome = (p) => String(p || '').replace(/^\/(Users|home)\/[^/]+/, '~');
const swCurrent = (key) => (state.repoFilter || '') === key;
function swItemsOf(p, words, all) {
  const has = (hay) => words.every((w) => hay.toLowerCase().includes(w));
  const inName = !all && words.length && has([p.name, p.path, p.host, p.repo && p.repo.branch].join(' '));
  const pick = (hay) => !words.length || inName || has(hay);
  const out = [];
  for (const t of p.terms) if (pick([t.title, t.cwd, t.host, t.agent && t.agent.name].join(' '))) out.push({ t, p });
  for (const a of p.exhibits) if (pick([a.name, a.description, TYPE[a.type]].join(' '))) out.push({ a, p });
  return out;
}
function swPaint() {
  const box = $('#sw');
  if (!box) return;
  const words = $('#swq').value.toLowerCase().split(/ +/).filter(Boolean);
  const all = swProjects();
  const ofAll = { key: '', path: null, name: 'All projects', all: true, terms: all.flatMap((p) => p.terms), exhibits: all.flatMap((p) => p.exhibits) };
  const has = (p) => words.every((w) => [p.name, p.path, p.host, p.repo && p.repo.branch].join(' ').toLowerCase().includes(w));
  const projects = words.length ? all.filter((p) => has(p) || swItemsOf(p, words).length) : [ofAll].concat(all);
  sw.projects = projects;
  sw.pi = Math.min(sw.pi, Math.max(0, projects.length - 1));
  const cur = projects[sw.pi];
  sw.items = !cur ? [] : cur.all ? all.flatMap((p) => swItemsOf(p, words, true)) : swItemsOf(cur, words);
  sw.ii = Math.min(sw.ii, Math.max(0, sw.items.length - 1));
  if (!sw.items.length) sw.right = false;
  box.classList.toggle('right', sw.right);
  const count = (p) => { const n = p.terms.length + p.exhibits.length; return n + (n === 1 ? ' item' : ' items'); };
  const prow = (p, i) => {
    const where = p.host ? (p.path ? swHome(p.path) + ' on ' + p.host : 'Not in a repo, on ' + p.host) : p.path ? swHome(p.path) : 'Not in a repo';
    const sub = p.all ? 'Every shell and exhibit, by project' : [p.repo && p.repo.branch, where, p.last ? ago(p.last) + (ago(p.last) === 'now' ? '' : ' ago') : ''].filter(Boolean).join(' · ');
    const shells = p.terms.length ? '<i>' + p.terms.length + (p.terms.length === 1 ? ' shell' : ' shells') + '</i>' : '';
    return '<button class="swp' + (i === sw.pi ? ' on' : '') + '" data-p="' + i + '" tabindex="-1">' + projectMark(p.name, p.all) +
      '<span class="swt"><span class="n"><span>' + esc(p.name) + '</span>' + shells + '</span><span class="m">' + esc(sub) + '</span></span>' +
      '<span class="swk">' + (swCurrent(p.key) ? 'Shown' : esc(count(p))) + '</span></button>';
  };
  const irow = (x, i) => {
    const here = x.t ? state.alone === 't' + x.t.pane : state.alone === 'e' + x.a.id;
    let icon, name, sub;
    if (x.t) {
      const st = termStatus(x.t);
      icon = termIcon(x.t); name = x.t.title || 'shell';
      sub = [st ? st.text : x.t.agent && x.t.agent.name, swHome(x.t.cwd) + (x.t.host ? ' on ' + x.t.host : '')].filter(Boolean).join(' · ');
    } else {
      icon = '<span class="ti">' + (TYPE_ICON[x.a.type] || '') + '</span>'; name = x.a.name;
      sub = [TYPE[x.a.type], x.a.updatedAt ? ago(x.a.updatedAt) + (ago(x.a.updatedAt) === 'now' ? '' : ' ago') : ''].filter(Boolean).join(' · ');
    }
    if (cur && cur.all) sub = x.p.name + ' · ' + sub;
    return '<button class="swi' + (i === sw.ii ? ' on' : '') + '" data-i="' + i + '" tabindex="-1">' + icon +
      '<span class="swt"><span class="n"><span>' + esc(name) + '</span>' + (x.t && x.t.host ? '<i>@' + esc(x.t.host) + '</i>' : '') + '</span><span class="m">' + esc(sub) + '</span></span>' +
      (here ? '<span class="swk">Current</span>' : '') + '</button>';
  };
  $('#swl').innerHTML = projects.length ? projects.map(prow).join('') : '<div class="swe">No project matches.</div>';
  $('#swr').innerHTML = !cur ? '' : '<div class="swh"><span>' + esc(cur.name) + '</span><span>' + sw.items.length + (sw.items.length === 1 ? ' item' : ' items') + '</span></div>' +
    (sw.items.length ? sw.items.map(irow).join('') : '<div class="swe">' + (words.length ? 'Nothing here matches.' : 'No shells or exhibits yet.') + '</div>');
  const nt = $('#swnew');
  nt.hidden = !cur;
  if (cur) nt.querySelector('span').textContent = cur.host ? (cur.path ? 'New terminal in ' + cur.name : 'New terminal on ' + cur.host) : cur.all || !cur.path ? 'New terminal' : 'New terminal in ' + cur.name;
  const on = box.querySelector(sw.right ? '.swi.on' : '.swp.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
}

/* What the app would do, said in a toast. */
let tt;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 1800); }
function closeSwitcher() { $('#modal').innerHTML = ''; }
function swScope(p) { state.repoFilter = p.all ? '' : p.key; paintSide(); closeSwitcher(); toast(p.all ? 'Sidebar shows all projects' : 'Sidebar scoped to ' + p.name); }
function swOpen(x) { if (x.t) state.alone = 't' + x.t.pane; else state.alone = 'e' + x.a.id; closeSwitcher(); toast('Shows ' + (x.t ? 'shell “' + (x.t.title || 'shell') + '”' : '“' + x.a.name + '”')); }

function openSwitcher() {
  $('#modal').innerHTML = '<div class="modal-bg finder-bg sw-bg" id="modalbg"><div class="finder sw" id="sw" role="dialog" aria-modal="true" aria-label="Switch project">' +
    '<div class="fq"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>' +
    '<input id="swq" type="search" placeholder="Search projects, shells and exhibits…" autocomplete="off" spellcheck="false" aria-label="Search projects, shells and exhibits"><kbd>esc</kbd></div>' +
    '<div class="swb"><div class="swl" id="swl" role="listbox" aria-label="Projects"></div><div class="swr" id="swr" role="listbox" aria-label="Shells and exhibits"></div></div>' +
    '<div class="swf"><button id="swnew" hidden>' + PLUS + '<span>New terminal</span></button><span class="grow"></span>' +
    '<span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>←</kbd><kbd>→</kbd> Projects, items</span><span><kbd>↵</kbd> Open</span></div></div></div>';
  const bg = $('#modalbg');
  bg.onmousedown = (e) => { if (e.target === bg) closeSwitcher(); };
  const q = $('#swq');
  const start = swProjects().findIndex((p) => swCurrent(p.key));
  sw.pi = state.repoFilter && start >= 0 ? start + 1 : 0;
  sw.ii = 0; sw.right = false;
  q.oninput = () => { sw.pi = 0; sw.ii = 0; sw.right = false; swPaint(); };
  q.onkeydown = (e) => {
    const n = sw.right ? sw.items.length : sw.projects.length;
    if (e.key === 'Escape') { e.preventDefault(); if (q.value) { q.value = ''; q.oninput(); } else closeSwitcher(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!n) return;
      const d = e.key === 'ArrowDown' ? 1 : n - 1;
      if (sw.right) sw.ii = (sw.ii + d) % n; else { sw.pi = (sw.pi + d) % n; sw.ii = 0; }
      swPaint();
    }
    else if ((e.key === 'ArrowRight' && q.selectionStart === q.value.length) || (e.key === 'Tab' && !e.shiftKey && !sw.right)) { if (sw.items.length) { e.preventDefault(); sw.right = true; swPaint(); } }
    else if ((e.key === 'ArrowLeft' && q.selectionStart === 0) || (e.key === 'Tab' && e.shiftKey) || (e.key === 'Tab' && sw.right)) { e.preventDefault(); sw.right = false; swPaint(); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (sw.right && sw.items[sw.ii]) swOpen(sw.items[sw.ii]);
      else if (sw.projects[sw.pi]) swScope(sw.projects[sw.pi]);
    }
  };
  $('#swl').onmousemove = (e) => {
    const b = e.target.closest('.swp');
    if (!b || (Number(b.dataset.p) === sw.pi && !sw.right)) return;
    sw.pi = Number(b.dataset.p); sw.ii = 0; sw.right = false; swPaint();
  };
  $('#swr').onmousemove = (e) => {
    const b = e.target.closest('.swi');
    if (!b || (Number(b.dataset.i) === sw.ii && sw.right)) return;
    sw.ii = Number(b.dataset.i); sw.right = true; swPaint();
  };
  $('#swl').onclick = (e) => { const b = e.target.closest('.swp'); if (b && sw.projects[Number(b.dataset.p)]) swScope(sw.projects[Number(b.dataset.p)]); };
  $('#swr').onclick = (e) => { const b = e.target.closest('.swi'); if (b && sw.items[Number(b.dataset.i)]) swOpen(sw.items[Number(b.dataset.i)]); };
  $('#swnew').onclick = () => { const label = $('#swnew span').textContent; closeSwitcher(); toast(label.replace('New terminal', 'Opens a new terminal')); };
  swPaint();
  q.focus();
}

/* The workbench behind it: sidebar with the project button that opens the switcher. */
function paintSide() {
  const ps = swProjects();
  const p = ps.find((x) => swCurrent(x.key));
  const name = p ? p.name : 'All projects';
  const terms = p ? p.terms : state.terms, exs = p ? p.exhibits : state.exhibits;
  $('#scope').innerHTML = projectMark(name, !p) + '<span style="display:flex;flex-direction:column;min-width:0"><span class="t">' + esc(name) + '</span><span class="s">' + terms.length + ' shells · ' + exs.length + ' exhibits</span></span>' +
    '<span class="chev">' + sv('<path d="M8 10l4-4 4 4M8 14l4 4 4-4"/>', 14) + '</span>';
  $('#rows').innerHTML = '<div class="sgh">Shells</div>' + terms.slice(0, 6).map((t) => '<div class="srow' + (state.alone === 't' + t.pane ? ' on' : '') + '">' + termIcon(t) + '<span>' + esc(t.title) + (t.host ? ' <span style="color:var(--muted)">@' + esc(t.host) + '</span>' : '') + '</span></div>').join('') +
    '<div class="sgh">Exhibits</div>' + exs.slice(0, 7).map((a) => '<div class="srow' + (state.alone === 'e' + a.id ? ' on' : '') + '"><span class="ti">' + (TYPE_ICON[a.type] || '') + '</span><span>' + esc(a.name) + '</span></div>').join('');
}
document.addEventListener('DOMContentLoaded', () => {
  document.body.insertAdjacentHTML('afterbegin',
    '<div class="app"><aside class="side"><div class="lights"><i></i><i></i><i></i></div><button class="scopebtn" id="scope" title="Switch project (⌘K)"></button>' +
    '<div class="sfilter">' + sv('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>', 14) + 'Search</div><div id="rows"></div></aside>' +
    '<main class="term"><div><span class="acc">~/Code/northwind</span> <b>main</b></div><div>$ claude</div><div style="margin-top:14px;color:var(--fg)">● Reading checkout/flow.tsx…</div><div>● Updating the pricing table exhibit</div><div style="margin-top:14px">  ⎿ 2 files changed</div></main></div>' +
    '<div class="hint">Project button or <kbd>⌘</kbd> <kbd>K</kbd> opens the switcher</div><div id="modal"></div><div class="toast" id="toast"></div>');
  $('#scope').onclick = openSwitcher;
  paintSide();
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!$('#sw')) openSwitcher(); } });
  openSwitcher();
});
})();
