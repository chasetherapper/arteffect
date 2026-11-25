/* Sidebar polish design kit: sample library, icons, and one renderer for every direction. */
(function () {
  const sv = (p, s, w, extra) => '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.6) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || '') + '>' + p + '</svg>';
  // Kind icons, same paths as TYPE_ICON in src/viewer/app.ts.
  const KP = {
    html: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4"/>',
    markdown: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
    svg: '<circle cx="7" cy="7" r="4"/><rect x="13" y="13" width="8" height="8" rx="1"/><path d="M10 10l3 3"/>',
    data: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>',
    canvas: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    mermaid: '<rect x="3" y="3" width="7" height="5" rx="1"/><rect x="14" y="16" width="7" height="5" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/><path d="M6.5 8v8M6.5 12h11v4"/>',
    cad: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>',
    deck: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M12 16v4M8 20h8"/>',
  };
  const KIND = { html: 'Page · HTML', markdown: 'Page · Markdown', svg: 'Picture · SVG', data: 'Page · Table', canvas: 'Board', mermaid: 'Picture · Mermaid', cad: '3D', deck: 'Deck' };
  const P = {
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    chev: '<path d="M7 10l5 5 5-5"/>',
    pin: '<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3z"/><path d="M12 15v5"/>',
    branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 7v10M18 10c0 4-5 4-11 7"/>',
    reload: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
    more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    home: '<path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
    agents: '<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19c.8-3 3-4.6 5.5-4.6s4.7 1.6 5.5 4.6"/><path d="M16 6.2a3 3 0 0 1 0 5.6M17.5 14.6c1.6.6 2.6 2 3 4.4"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17h.01"/>',
    updown: '<path d="M8 9l4-4 4 4M8 15l4 4 4-4"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
  };
  const icon = (k, s, w) => sv(P[k], s || 16, w);
  const kindIcon = (t, s) => sv(KP[t] || KP.html, s || 16, 1.6);

  // The library as Chase sees it today (from the screenshot), plus this exhibit.
  const EX = [
    { id: 'sidebar', name: 'Polish the viewer sidebar', type: 'canvas', g: 'arteffect', when: 'Now' },
    { id: 'artboards', name: 'Ask for artboards from a comment', type: 'canvas', g: 'arteffect', when: '2h' },
    { id: 'inbox', name: 'Review inbox', type: 'canvas', g: 'arteffect', when: '1d' },
    { id: 'forecast', name: 'Sales forecast onboarding flow', type: 'canvas', g: 'salesbrain', away: true, when: '3d' },
    { id: 'evals', name: 'Extraction Eval Records', type: 'html', g: 'spencer', away: true, when: '4d' },
    { id: 'ui', name: 'arteffect UI', type: 'canvas', g: '', when: '1d' },
    { id: 'concepts', name: 'arteffect Viewer Concepts', type: 'canvas', g: '' },
    { id: 'logo', name: '1331 Logo', type: 'svg', g: '' },
    { id: 'live', name: 'Live refresh check', type: 'markdown', g: '' },
    { id: 'proto', name: 'Prototype test', type: 'canvas', g: '' },
    { id: 'proto1', name: 'Prototype test (one board)', type: 'canvas', g: '' },
    { id: 'proto2', name: 'Prototype test (single page)', type: 'html', g: '' },
    { id: 'loop', name: 'Feedback loop', type: 'mermaid', g: '' },
    { id: 'bracket', name: 'Mounting bracket', type: 'cad', g: '' },
    { id: 'hello', name: 'Hello World', type: 'html', g: '' },
    { id: 'assembly', name: 'Example assembly', type: 'cad', g: '' },
    { id: 'types', name: 'Exhibit types', type: 'data', g: '' },
    { id: 'system', name: 'System diagram', type: 'svg', g: '' },
    { id: 'yo', name: 'Yo, Chase', type: 'html', g: '' },
  ];
  const GROUPS = [
    { key: 'arteffect', name: 'arteffect', branch: 'main', path: '~/Coding/arteffect' },
    { key: 'salesbrain', name: 'salesbrain', branch: 'feat/forecast-onboarding', path: '~/Coding/salesbrain' },
    { key: 'spencer', name: 'spencer', branch: 'main', path: '~/Coding/spencer' },
    { key: '', name: 'Loose', path: 'Home store' },
  ];
  const LOGO = { claude: 'Claude Code', codex: 'Codex' };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function defaults(o) {
    return Object.assign({ v: 'b', sel: 'artboards', pinned: ['inbox', 'ui'], collapsed: [], q: '', searching: false, scope: 'all', hov: null, hovHead: null, showAll: false, nums: false, lift: null, dropAfter: null, menu: null, cap: 6 }, o || {});
  }
  function rows(o) {
    const q = o.q.trim().toLowerCase();
    return EX.filter((e) => !q || (e.name + ' ' + (e.g || 'loose') + ' ' + KIND[e.type]).toLowerCase().includes(q));
  }
  function row(e, o, i) {
    const cls = ['r'];
    if (e.id === o.sel) cls.push('on');
    if (e.away) cls.push('away');
    if (e.id === o.hov) cls.push('hov');
    if (e.id === o.lift) cls.push('lift');
    const pinned = o.pinned.includes(e.id);
    const tip = KIND[e.type] + (e.away ? ' · saved in your home folder, not in ' + e.g : '');
    const pinBtn = o.v === 'c' ? '' : '<button class="pin" data-pin="' + e.id + '" aria-label="' + (pinned ? 'Unpin ' : 'Pin ') + esc(e.name) + '" title="' + (pinned ? 'Unpin' : 'Pin') + '">' + sv(P.pin, o.v === 'now' ? 12 : 13, 1.8, pinned ? ' fill="currentColor"' : '') + '</button>';
    const after = o.v === 'c' && e.when ? '<span class="when">' + e.when + '</span>' : '';
    return '<li><a class="' + cls.join(' ') + '" data-id="' + e.id + '" title="' + esc(tip) + '"><span class="ic">' + kindIcon(e.type, o.v === 'now' ? 15 : 16) + '</span><span class="nm">' + esc(e.name) + '</span>' + after + (e.busy ? '<span class="spin"></span>' : e.done ? '<span class="donedot" title="Ready"></span>' : '') + (i != null && i < 9 ? '<span class="num">⌘' + (i + 1) + '</span>' : '') + pinBtn + '</a></li>' +
      (o.dropAfter === e.id ? '<li style="position:relative;height:0"><div class="dropline" style="top:0"></div></li>' : '');
  }
  function group(g, items, o, counter) {
    const shut = o.collapsed.includes(g.key) && !o.q;
    let list = items;
    let more = '';
    if (o.v === 'b' && !o.q && !o.showAll && items.length > o.cap + 2) {
      list = items.slice(0, o.cap);
      more = '<li><a class="r more" data-more="1"><span class="ic">' + icon('more', 16) + '</span><span class="nm">Show ' + (items.length - o.cap) + ' more</span></a></li>';
    }
    const body = list.map((e) => row(e, o, shut ? null : counter.n++)).join('') + more;
    let head;
    if (o.v === 'now' || o.v === 'a') {
      head = '<div class="gh"><b>' + esc(g.name) + '</b><span class="c">' + items.length + '</span></div>';
    } else {
      const meta = g.branch ? '<span class="br">' + icon('branch', 12, 2) + esc(g.branch) + '</span>' : '';
      head = '<div class="gh' + (o.hovHead === g.key ? ' hov' : '') + '" data-collapse="' + esc(g.key) + '" title="' + esc(g.path || '') + (g.branch ? ' · ' + esc(g.branch) : '') + '"><span>' + esc(g.name) + '</span><span class="chev">' + icon('chev', 13, 2) + '</span><span class="meta"><span class="c">' + items.length + '</span>' + meta + '</span></div>';
    }
    return '<li class="g' + (shut ? ' shut' : '') + '">' + head + '<div class="gb"><ul>' + body + '</ul></div></li>';
  }
  function grouped(o) {
    const sc = o.v === 'b' && o.scope && o.scope !== 'all' ? o.scope : null;
    const items = rows(o).filter((e) => sc === null || (sc === '__loose__' ? e.g === '' : e.g === sc));
    const pins = o.pinned.map((id) => items.find((e) => e.id === id)).filter(Boolean);
    const rest = items.filter((e) => !o.pinned.includes(e.id));
    const counter = { n: 0 };
    let html = '';
    if (pins.length) html += group({ key: '#pinned', name: 'Pinned' }, pins, o, counter);
    for (const g of GROUPS) {
      if (sc !== null && (sc === '__loose__' ? g.key !== '' : g.key !== sc)) continue;
      const its = rest.filter((e) => e.g === g.key);
      if (its.length) html += group(g, its, o, counter);
    }
    if (!items.length) html = '<li style="padding:8px 12px;color:var(--muted)">No exhibits match “' + esc(o.q) + '”</li>';
    return html;
  }
  const lights = () => '<div class="lights"><i></i><i></i><i></i></div>';
  const av = (k, s) => '<span class="av" title="' + LOGO[k] + '"><img src="../kit/logos/' + (k === 'claude' ? 'claude-code' : k) + '.svg" alt="' + LOGO[k] + '" width="' + s + '" height="' + s + '"></span>';

  function footer(o) {
    return '<div class="foot"><div class="who' + (o.menu === 'me' ? ' hov' : '') + '" data-menu="me"><span class="me">C</span><span class="t">Chase</span>' + (o.v === 'c' ? '<span class="s">· 2 agents live</span>' : '') +
      '<button class="ib" data-menu="me" aria-label="Settings" title="Settings">' + icon('sliders', 16, 1.7) + '</button></div></div>' +
      (o.menu === 'me' ? '<div class="menu" style="left:10px;bottom:62px;width:252px">' +
        '<div class="mi">' + icon('sliders', 15) + 'Settings</div>' +
        '<div class="mi">' + icon('sun', 15) + 'Appearance<span class="x">System</span></div>' +
        '<div class="sepl"></div>' +
        '<div class="mi hov">' + icon('reload', 15) + 'Rescan code folders</div>' +
        '<div class="mi">' + icon('help', 15) + 'Run setup check</div></div>' : '');
  }

  function side(o) {
    o = defaults(o);
    const v = o.v;
    let h = '<nav class="sb v-' + v + (o.nums ? ' nums' : '') + '" aria-label="Exhibits">';
    if (v === 'now' || v === 'a') {
      const s = v === 'now' ? 15 : 16;
      h += '<div class="top"><button class="ib" title="Search">' + icon('search', s, 1.8) + '</button><button class="ib" title="Settings">' + icon('sliders', s, 1.8) + '</button></div>';
      h += '<div class="scroll"><ul>' + grouped(o) + '</ul></div>';
      h += v === 'now' ? '<div class="rescan">' + icon('reload', 14, 2) + 'Rescan code folders</div>' : '<div class="foot">' + icon('reload', 15, 1.8) + 'Rescan code folders</div>';
    } else if (v === 'b') {
      const curG = o.scope === 'all' ? null : GROUPS.find((g) => (g.key || '__loose__') === o.scope);
      const scopeTitle = curG ? curG.name : 'All exhibits';
      const scopeSub = curG
        ? (curG.branch ? icon('branch', 11, 2) + esc(curG.branch) : esc(curG.path || 'Home store'))
        : '';
      h += '<div class="top"></div>';
      h += '<div class="scope' + (o.menu === 'scope' ? ' hov' : '') + '" data-menu="scope"><span class="rp">' + icon('folder', 16, 1.7) + '</span><span><div class="t">' + esc(scopeTitle) + '</div>' + (scopeSub ? '<div class="s">' + scopeSub + '</div>' : '') + '</span>' + icon('updown', 15, 1.8) + '</div>';
      h += '<div class="acts">';
      h += '<button type="button" class="act" data-search title="Search  ⌘K">' + icon('search', 16, 1.8) + 'Search</button>';
      h += '</div><div class="scroll"><ul>' + grouped({ ...o, q: '' }) + '</ul></div>' + footer(o);
      if (o.menu === 'scope') {
        h += '<div class="menu" style="left:10px;top:104px;width:252px"><div class="mh">Show exhibits from</div>';
        h += '<div class="mi' + (o.scope === 'all' ? ' cur' : '') + '" data-scope="all">' + icon('folder', 15) + 'All exhibits<span class="x">' + (o.scope === 'all' ? icon('check', 14, 2) : EX.length) + '</span></div>';
        h += '<div class="sepl"></div>';
        for (const g of GROUPS) {
          const k = g.key || '__loose__';
          const n = EX.filter((e) => e.g === g.key).length;
          h += '<div class="mi' + (o.scope === k ? ' cur' : '') + '" data-scope="' + k + '">' + icon('folder', 15) + esc(g.name) + '<span class="x">' + (o.scope === k ? icon('check', 14, 2) : n) + '</span></div>';
        }
        h += '</div>';
      }
      if (o.menu === 'agents') h += '<div class="menu" style="left:10px;top:128px;width:252px"><div class="mh">Live on this machine</div>' +
        '<div class="mi">' + av('claude', 12).replace('class="av"', 'class="av" style="width:20px;height:20px"') + 'Claude Code<span class="x"><span class="live"></span></span></div>' +
        '<div class="mi">' + av('codex', 12).replace('class="av"', 'class="av" style="width:20px;height:20px"') + 'Codex<span class="x"><span class="live"></span></span></div>' +
        '<div class="sepl"></div><div class="mi">' + icon('sliders', 15) + 'Agent settings</div></div>';
    } else if (v === 'c') {
      h += '<div class="top"></div>';
      h += '<div class="scope" data-menu="scope"><span class="rp">' + icon('folder', 16, 1.7) + '</span><span><div class="t">arteffect</div><div class="s">' + icon('branch', 11, 2) + 'main</div></span>' + icon('updown', 15, 1.8) + '</div>';
      h += '<div class="acts"><div class="act">' + icon('search', 16, 1.8) + 'Search</div></div>';
      const pins = o.pinned.map((id) => EX.find((e) => e.id === id));
      const mine = EX.filter((e) => e.g === 'arteffect' && !o.pinned.includes(e.id));
      const c = { n: 0 };
      h += '<div class="scroll"><ul>' +
        '<li class="g"><div class="gh">Pinned<span class="chev">' + icon('chev', 13, 2) + '</span></div><div class="gb"><ul>' + pins.map((e) => row(e, o, c.n++)).join('') + '</ul></div></li>' +
        '<li class="g"><div class="gh">Recent<span class="chev">' + icon('chev', 13, 2) + '</span></div><div class="gb"><ul>' + mine.map((e) => row(e, o, c.n++)).join('') + '</ul></div></li>' +
        '</ul></div>';
      h += footer(Object.assign({}, o, { menu: null }));
      if (o.menu === 'scope') h += '<div class="menu" style="left:10px;top:104px;width:252px"><div class="mh">Show exhibits from</div>' +
        '<div class="mi cur">' + icon('folder', 15) + 'arteffect<span class="x">' + icon('check', 14, 2) + '</span></div>' +
        '<div class="mi">' + icon('folder', 15) + 'salesbrain<span class="x">1</span></div>' +
        '<div class="mi">' + icon('folder', 15) + 'spencer<span class="x">1</span></div>' +
        '<div class="mi hov">' + icon('home', 15) + 'Loose<span class="x">14</span></div>' +
        '<div class="sepl"></div><div class="mi">' + kindIcon('canvas', 15) + 'Everything<span class="x">19</span></div>' +
        '<div class="mi">' + icon('reload', 15) + 'Rescan code folders</div></div>';
    }
    return h + '</nav>';
  }

  function card(id, slim) {
    const e = EX.find((x) => x.id === id) || EX[1];
    const ph = slim ? '' : '<div class="ph" style="left:6%;top:8%;width:40%;height:38%"></div><div class="ph" style="left:52%;top:8%;width:42%;height:38%"></div><div class="ph" style="left:6%;top:52%;width:88%;height:40%"></div>';
    return '<div class="main"><div class="card"><div class="hd"><h1>' + esc(e.name) + '</h1>' + (slim ? '' : '<span class="k">' + KIND[e.type] + '</span>') + '</div><div class="bd">' + ph + '</div></div></div>';
  }
  /** A whole window: theme, sidebar and card. */
  function cmdk(o) {
    if (!(o.v === 'b' && o.searching)) return '';
    const items = rows(o);
    const gname = (k) => (GROUPS.find((g) => g.key === k) || {}).name || '';
    const list = items.length
      ? items.slice(0, 8).map((e, i) => '<button type="button" class="cmdk-row' + (e.id === o.sel ? ' sel' : '') + '" data-cmdk-id="' + e.id + '"><span class="cmdk-name">' + esc(e.name) + '</span><span class="cmdk-meta">' + esc(gname(e.g)) + '</span></button>').join('')
      : '<div class="cmdk-empty">No exhibits match “' + esc(o.q) + '”</div>';
    return '<div class="cmdk-back" data-close-cmdk><div class="cmdk-box" role="dialog" aria-label="Search exhibits">'
      + '<label class="cmdk-in">' + icon('search', 16, 1.8) + '<input data-q placeholder="Find an exhibit…" value="' + esc(o.q) + '" autocomplete="off" spellcheck="false"><kbd class="kbd">Esc</kbd></label>'
      + '<div class="cmdk-list">' + list + '</div>'
      + '</div></div>';
  }
  function win(o, w, h, extra) {
    o = defaults(o);
    return '<div class="win ' + (o.theme === 'dark' ? 'dk' : 'lt') + (extra || '') + '"' + (w ? ' style="width:' + w + 'px;height:' + h + 'px"' : '') + '>' + lights() + side(o) + card(o.sel, w && w < 600) + cmdk(o) + '</div>';
  }

  /** Makes a window clickable: select, pin, fold, search, show more, menus. */
  function live(el, o, w, h, extra) {
    const st = defaults(o);
    const paint = () => {
      const keep = document.activeElement && document.activeElement.matches('[data-q]');
      const pos = keep ? document.activeElement.selectionStart : 0;
      el.innerHTML = win(st, w, h, extra);
      if (keep || (st.searching && st.justOpened)) { const i = el.querySelector('[data-q]'); if (i) { i.focus(); i.setSelectionRange(pos || i.value.length, pos || i.value.length); } st.justOpened = false; }
    };
    el.addEventListener('click', (ev) => {
      if (ev.target.matches('[data-close-cmdk]')) { st.searching = false; st.q = ''; paint(); return; }
      const t = ev.target.closest('[data-pin],[data-collapse],[data-more],[data-search],[data-menu],[data-scope],[data-id],[data-cmdk-id],.menu .mi');
      if (!t) { if (st.menu) { st.menu = null; paint(); } return; }
      ev.preventDefault();
      if (t.dataset.pin) { const i = st.pinned.indexOf(t.dataset.pin); if (i < 0) st.pinned.push(t.dataset.pin); else st.pinned.splice(i, 1); }
      else if (t.dataset.collapse != null) { const k = t.dataset.collapse; const i = st.collapsed.indexOf(k); if (i < 0) st.collapsed.push(k); else st.collapsed.splice(i, 1); }
      else if (t.dataset.more) st.showAll = true;
      else if (t.dataset.search != null) { st.searching = true; st.justOpened = true; st.menu = null; }
      else if (t.dataset.cmdkId) { st.sel = t.dataset.cmdkId; st.searching = false; st.q = ''; st.menu = null; }
      else if (t.dataset.scope) { st.scope = t.dataset.scope; st.menu = null; }
      else if (t.dataset.menu) st.menu = st.menu === t.dataset.menu ? null : t.dataset.menu;
      else if (t.dataset.id) { st.sel = t.dataset.id; st.menu = null; }
      else st.menu = null;
      paint();
    });
    el.addEventListener('input', (ev) => { if (ev.target.matches('[data-q]')) { st.q = ev.target.value; paint(); } });
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && st.searching) { st.searching = false; st.q = ''; paint(); } });
    document.addEventListener('keydown', (ev) => { if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); st.searching = true; st.justOpened = true; paint(); } });
    paint();
  }

  window.SB = { side, win, card, live, icon, kindIcon, EX, GROUPS, lights, KIND, sv, P, av, esc };
})();
