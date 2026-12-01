/* New exhibit design kit: one clickable window per direction, built on the sidebar kit (sb.js). */
(function () {
  const { side, icon, kindIcon, EX, GROUPS, lights, sv, esc } = SB;
  const I = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    compose: '<path d="M12 20h8"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    chev: '<path d="M7 10l5 5 5-5"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    home: '<path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
    file: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/>',
    term: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M12 15h5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    wand: '<path d="M15 4V2M15 10V8M11 6h2M17 6h2M4 20L14 10"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  };
  const ic = (k, s, w) => sv(I[k], s || 16, w || 1.7);

  const KINDS = [
    { k: 'page', t: 'markdown', name: 'Page', sub: 'A doc you read top to bottom', tpl: ['Blank', 'Spec', 'Meeting notes', 'Table'] },
    { k: 'board', t: 'canvas', name: 'Board', sub: 'Screens side by side to compare', tpl: ['Blank', 'Three directions', 'User flow'] },
    { k: 'deck', t: 'deck', name: 'Deck', sub: 'Slides to present', tpl: ['Blank', 'Pitch', 'Weekly review'] },
    { k: 'picture', t: 'svg', name: 'Picture', sub: 'A diagram or image to zoom into', tpl: ['Blank SVG', 'Mermaid diagram'] },
    { k: '3d', t: 'cad', name: '3D', sub: 'A model to turn around', tpl: ['CadQuery part'] },
  ];
  const kindOf = (k) => KINDS.find((x) => x.k === k) || KINDS[0];
  // @ mentions in the prompt: "@" plus letters right before the caret opens a menu of kinds.
  const atMatch = (v, caret) => { const m = /(^|\s)@(\w*)$/.exec(v.slice(0, caret)); return m ? { start: caret - m[2].length - 1, end: caret, q: m[2].toLowerCase() } : null; };
  const atKinds = (q) => KINDS.filter((x) => x.name.toLowerCase().startsWith(q) || x.k.startsWith(q));
  const AGENTS = [
    { k: 'claude', name: 'Claude Code', logo: 'claude-code', note: 'Profile “work”' },
    { k: 'codex', name: 'Codex', logo: 'codex', note: 'Default profile' },
    { k: 'opencode', name: 'OpenCode', logo: 'opencode', note: 'Default profile' },
  ];
  const agentOf = (k) => AGENTS.find((a) => a.k === k) || AGENTS[0];
  const logo = (k, s) => '<span class="nx-av" style="width:' + (s + 8) + 'px;height:' + (s + 8) + 'px"><img src="../kit/logos/' + agentOf(k).logo + '.svg" alt="" width="' + s + '" height="' + s + '"></span>';
  const groupOf = (key) => GROUPS.find((g) => g.key === key) || GROUPS[GROUPS.length - 1];
  const slug = (s) => (s || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48).replace(/-[^-]*$/, (m, i, w) => (w.length > 40 ? '' : m)) || 'untitled';
  const pathFor = (st) => { const g = groupOf(st.where); return (g.key ? g.path.replace(/^~\/Coding\//, '') + '/' : 'Home store/') + 'exhibits/' + slug(nameFor(st)) + '/'; };
  function guessKind(p) {
    p = (p || '').toLowerCase();
    if (/slide|deck|present|pitch|talk/.test(p)) return 'deck';
    if (/mock|screen|design|direction|flow|onboarding|ui\b|layout/.test(p)) return 'board';
    if (/diagram|architecture|chart|graph|map of|svg|logo/.test(p)) return 'picture';
    if (/bracket|part|cad|3d|enclosure|mount/.test(p)) return '3d';
    return 'page';
  }
  function titleFrom(p) {
    // @Kind mentions (and an "as a" leading into one) are instructions, not part of the name.
    p = (p || '').replace(new RegExp('\\s*(\\b(as|in|into|on)\\s+(a|an)\\s+)?@(' + KINDS.map((x) => x.name).join('|') + ')\\b', 'gi'), ' ');
    p = (p || '').trim().replace(/^(make|create|draft|write|build|design|mock up|sketch)\s+(me\s+)?(a|an|the|some)?\s*/i, '');
    if (!p) return '';
    const w = p.split(/\s+/).slice(0, 6).join(' ').replace(/[.,;:!?]+$/, '');
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  const nameFor = (st) => st.name.trim() || (st.mode === 'ask' ? titleFrom(st.prompt) : '') || 'Untitled';
  const kindFor = (st) => (st.kind === 'auto' ? guessKind(st.prompt) : st.kind);

  function defaults(o) {
    return Object.assign({
      v: 'a', theme: 'light', sel: 'artboards', scope: 'all', pinned: ['inbox', 'ui'], collapsed: [], showAll: false, menu: null, q: '', searching: false, cap: 6,
      dlg: false, mode: 'ask', prompt: '', name: '', kind: 'auto', tpl: 'Blank', where: null, agent: 'claude', dd: null,
      bstep: 'kind', made: {}, toast: null, empty: false, draftNo: 0,
    }, o || {});
  }
  const defaultWhere = (st) => {
    if (st.scope && st.scope !== 'all') return st.scope === '__loose__' ? '' : st.scope;
    const e = EX.find((x) => x.id === st.sel);
    return e ? e.g : 'arteffect';
  };

  /* ---------- sidebar: today's sidebar plus a New exhibit row ---------- */
  function sidebar(st) {
    const newRow = '<button type="button" class="act nx-new" data-new title="New exhibit">' + ic('compose', 16, 1.8) + 'New exhibit</button>';
    const draft = st.v === 'c' && st.dlg ? { id: '__draft', name: st.name.trim() || 'Untitled', type: 'markdown', g: st.where } : null;
    if (draft) EX.unshift(draft);
    let h = side(Object.assign({}, st, { v: 'b', searching: false }, draft ? { sel: '__draft', scope: st.scope !== 'all' ? (st.where || '__loose__') : 'all' } : {}));
    if (draft) EX.shift();
    h = h.replace(/<li style="padding:8px 12px;color:var\(--muted\)">No exhibits match “”<\/li>/, '<li class="nx-none">Nothing here yet</li>');
    h = h.replace('<div class="acts">', '<div class="acts">' + newRow);
    return h;
  }

  /* ---------- main area ---------- */
  function chip(st, e) {
    const m = st.made[e.id];
    if (m && m.agent) {
      const a = agentOf(m.agent);
      return '<span class="nx-chip">' + logo(m.agent, 12) + '<span>' + esc(a.name) + '</span>' + (m.done ? '<span class="nx-live"></span>' : '<span class="nx-dots"><i></i><i></i><i></i></span>') + '</span>';
    }
    return '<span class="nx-chip quiet"><span class="nx-av" style="width:20px;height:20px">' + ic('spark', 12) + '</span><span>No agent</span></span>';
  }
  // First look at a finished exhibit: the same drifting glow the viewer shows in a planned artboard, then each frame
  // lands (glow clears, frame settles, one accent ring fades). Boards and decks glow per frame; other kinds glow as one surface.
  // --t is how far in we already are, so a repaint mid-reveal picks up where it was instead of starting over.
  const LOOM = '<span class="loom"><span class="o1"></span><span class="o2"></span><span class="o3"></span></span>';
  function reveal(kind, t) {
    const f = fill(kind);
    const per = kind === 'board' || kind === 'deck';
    const inner = per ? f.replace(/<i( class="s")? style="/g, (x, s) => '<i class="rv' + (s ? ' s' : '') + '" style="').replace(/<\/i>/g, LOOM + '</i>') : f + '<div class="rv solo">' + LOOM + '</div>';
    return '<div class="nx-reveal' + (per ? '' : ' one') + '" style="--t:-' + t + 'ms">' + inner + '</div>';
  }
  function fill(kind, blank) {
    if (blank) {
      const msg = {
        page: ['An empty page', 'Write in index.md, or comment and an agent picks it up.'],
        board: ['An empty board', 'Comment on the canvas to ask for artboards.'],
        deck: ['An empty deck', 'Add slides to slides.md, separated by ---.'],
        picture: ['An empty picture', 'Drop in an SVG, image or Mermaid file.'],
        '3d': ['A starter part', 'Edit part.py (CadQuery) and it rebuilds.'],
      }[kind];
      return '<div class="nx-empty">' + kindIcon(kindOf(kind).t, 28) + '<b>' + msg[0] + '</b><span>' + msg[1] + '</span></div>';
    }
    if (kind === 'board') return '<div class="nx-fill dots"><i style="left:6%;top:12%;width:26%;height:62%"></i><i style="left:37%;top:12%;width:26%;height:62%"></i><i style="left:68%;top:12%;width:26%;height:62%"></i></div>';
    if (kind === 'deck') return '<div class="nx-fill"><i style="left:14%;top:8%;width:72%;height:66%"></i>' + [0, 1, 2, 3, 4].map((n) => '<i class="s" style="left:' + (24 + n * 11) + '%;top:80%;width:9%;height:12%"></i>').join('') + '</div>';
    if (kind === 'picture') return '<div class="nx-fill"><i style="left:12%;top:18%;width:20%;height:16%"></i><i style="left:42%;top:18%;width:20%;height:16%"></i><i style="left:72%;top:18%;width:16%;height:16%"></i><i style="left:42%;top:56%;width:20%;height:16%"></i><b style="left:32%;top:26%;width:10%"></b><b style="left:62%;top:26%;width:10%"></b><b class="v" style="left:52%;top:34%;height:22%"></b></div>';
    if (kind === '3d') return '<div class="nx-fill cad"><svg viewBox="0 0 200 200" width="42%" height="72%" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M100 30l60 34v70l-60 34-60-34V64z"/><path d="M40 64l60 34 60-34M100 98v70"/><circle cx="100" cy="64" r="10"/></svg></div>';
    return '<div class="nx-fill page"><i style="left:8%;top:8%;width:40%;height:7%"></i>' + [0, 1, 2, 3, 4, 5].map((n) => '<i class="l" style="left:8%;top:' + (22 + n * 7) + '%;width:' + [84, 78, 82, 60, 80, 70][n] + '%"></i>').join('') + '<i style="left:8%;top:68%;width:84%;height:22%"></i></div>';
  }
  function main(st) {
    if (st.empty) return '<div class="main"><div class="card">' + emptyState(st) + '</div></div>';
    const e = EX.find((x) => x.id === st.sel) || EX[0];
    const m = st.made[e.id];
    const kind = m ? m.kind : ({ canvas: 'board', svg: 'picture', mermaid: 'picture', cad: '3d', deck: 'deck' }[e.type] || 'page');
    let body;
    if (m && m.agent && !m.done) body = drafting(st, e, m);
    else if (m && m.reveal && Date.now() - m.reveal < 2600) body = reveal(kind, Date.now() - m.reveal);
    else body = fill(kind, m && !m.agent);
    const hd = '<div class="hd"><h1>' + esc(e.name) + '</h1><span class="k">' + SB.KIND[e.type] + '</span><span class="sp"></span>' + chip(st, e) + '</div>';
    const where = m ? '<div class="nx-path">' + ic('folder', 13) + esc(m.path) + '</div>' : '';
    return '<div class="main"><div class="card">' + hd + '<div class="bd nx-bd">' + body + '</div>' + where + '</div></div>';
  }
  // While the agent works: who, what you asked, a four-step bar and one line for the current step.
  // Looping animations get a negative delay from the clock so they keep their phase across repaints.
  function drafting(st, e, m) {
    const a = agentOf(m.agent);
    const now = Date.now(), fresh = m.at && now - m.at < 450;
    const sync = (p) => ' style="animation-delay:-' + (now % p) + 'ms"';
    // Short, kind-aware verbs: think, plan, make, polish.
    const verbs = { page: ['Outlining', 'Writing'], board: ['Sketching', 'Designing the screens'], deck: ['Storyboarding', 'Building the slides'], picture: ['Sketching', 'Drawing'], '3d': ['Taking measurements', 'Modeling'] }[m.kind] || ['Planning', 'Making it'];
    const label = ['Thinking', verbs[0], verbs[1], 'Polishing'][m.step];
    const bar = [0, 1, 2, 3].map((i) => i < m.step ? '<i class="done' + (fresh && i === m.step - 1 ? ' fill' : '') + '"></i>' : i === m.step ? '<i class="now"><b' + sync(1600) + '></b></i>' : '<i></i>').join('');
    return '<div class="nx-draft"><div class="who">' + logo(m.agent, 13).replace('nx-av', 'nx-av pulse').replace('style="', 'style="animation-delay:-' + (now % 1600) + 'ms;') + esc(a.name) + '</div>' +
      '<p class="ask">' + hl(m.prompt) + '</p>' +
      '<div class="bar">' + bar + '</div>' +
      '<div class="st' + (fresh ? ' in' : '') + '"><span' + sync(2000) + '>' + esc(label) + '</span></div></div>';
  }

  /* ---------- the pieces of the create form, shared by the directions ---------- */
  function whereDD(st, cls) {
    const g = groupOf(st.where);
    const btn = '<button type="button" class="nx-pill" data-dd="where" title="Where it is saved">' + ic(g.key ? 'folder' : 'home', 14) + '<span>' + esc(g.name) + '</span>' + ic('chev', 12, 2) + '</button>';
    const menu = st.dd === 'where' ? '<div class="nx-dd ' + (cls || '') + '">' + GROUPS.map((x) =>
      '<button type="button" class="mi" data-where="' + esc(x.key) + '">' + ic(x.key ? 'folder' : 'home', 15) + '<span class="tx"><span>' + esc(x.name) + '</span><span class="s">' + esc(x.key ? x.path + '/exhibits' : 'Home store, not in a repo') + '</span></span>' + (x.key === st.where ? '<span class="x">' + ic('check', 14, 2) + '</span>' : '') + '</button>').join('') + '</div>' : '';
    return '<span class="nx-ddw">' + btn + menu + '</span>';
  }
  function agentDD(st, cls) {
    const a = agentOf(st.agent);
    const btn = '<button type="button" class="nx-pill" data-dd="agent" title="Which agent makes it">' + logo(a.k, 12) + '<span>' + esc(a.name) + '</span>' + ic('chev', 12, 2) + '</button>';
    const menu = st.dd === 'agent' ? '<div class="nx-dd ' + (cls || '') + '">' + AGENTS.map((x) =>
      '<button type="button" class="mi" data-agent="' + x.k + '">' + logo(x.k, 12) + '<span class="tx"><span>' + esc(x.name) + '</span><span class="s">' + esc(x.note) + '</span></span>' + (x.k === st.agent ? '<span class="x">' + ic('check', 14, 2) + '</span>' : '') + '</button>').join('') +
      '</div>' : '';
    return '<span class="nx-ddw">' + btn + menu + '</span>';
  }
  function kindDD(st, cls) {
    const label = st.kind === 'auto' ? (st.prompt.trim() ? 'Auto · ' + kindOf(guessKind(st.prompt)).name : 'Exhibit') : kindOf(st.kind).name;
    const btn = '<button type="button" class="nx-pill" data-dd="kind" title="What kind of exhibit">' + (st.kind === 'auto' ? ic('wand', 14) : kindIcon(kindOf(st.kind).t, 14)) + '<span>' + esc(label) + '</span>' + ic('chev', 12, 2) + '</button>';
    const menu = st.dd === 'kind' ? '<div class="nx-dd ' + (cls || '') + '">' +
      KINDS.map((x) => '<button type="button" class="mi" data-kind="' + x.k + '">' + kindIcon(x.t, 15) + '<span class="tx"><span>' + x.name + '</span></span>' + (x.k === st.kind ? '<span class="x">' + ic('check', 14, 2) + '</span>' : '') + '</button>').join('') + '</div>' : '';
    return '<span class="nx-ddw">' + btn + menu + '</span>';
  }
  function kindTiles(st, big) {
    return '<div class="nx-tiles' + (big ? ' big' : '') + '">' + KINDS.map((x) => '<button type="button" class="nx-tile' + (st.kind === x.k ? ' on' : '') + '" data-kind="' + x.k + '">' + kindIcon(x.t, big ? 22 : 18) + '<b>' + x.name + '</b>' + (big ? '<span>' + esc(x.sub) + '</span>' : '') + '</button>').join('') + '</div>';
  }
  function tplRow(st) {
    const k = st.kind === 'auto' ? 'page' : st.kind;
    return '<div class="nx-tpls">' + kindOf(k).tpl.map((t) => '<button type="button" class="nx-tpl' + (st.tpl === t ? ' on' : '') + '" data-tpl="' + esc(t) + '"><span class="th th-' + k + (t.startsWith('Blank') ? ' blank' : '') + '"></span>' + esc(t) + '</button>').join('') + '</div>';
  }
  const canCreate = (st) => (st.mode === 'ask' ? st.prompt.trim().length > 0 : st.kind !== 'auto');
  const sendBtn = (st, label) => '<button type="button" class="nx-go" data-create' + (canCreate(st) ? '' : ' disabled') + ' title="' + (st.mode === 'ask' ? 'Create  ⌘↩' : 'Create  ↩') + '">' + (label ? '<span>' + label + '</span>' : ic('up', 16, 2.2)) + '</button>';

  /* ---------- A · Composer: one dialog, ask first ---------- */
  // A textarea can't hold elements, so mentions are drawn as chips on a layer behind it: the textarea's own text is transparent and this layer shows the same text, with each @Kind wrapped in a chip.
  const KNAMES = KINDS.map((x) => x.name).join('|');
  const hl = (v) => esc(v).replace(new RegExp('(^|\\s)(@(?:' + KNAMES + '))(?=\\s|$)', 'gi'), '$1<span class="chip">$2</span>') + '​';
  function atMenu(st) {
    const list = st.at ? atKinds(st.at.q) : [];
    if (!list.length) return '';
    return '<div class="nx-dd nx-at">' + list.map((x, i) => '<button type="button" class="mi' + (i === st.at.i ? ' on' : '') + '" data-at-kind="' + x.k + '">' + kindIcon(x.t, 15) + '<span class="tx"><span>' + x.name + '</span></span></button>').join('') + '</div>';
  }
  // The composer: prompt (with @ kind mentions as chips) and send inside the box, kind, folder and agent as quiet text under it. Shared by the dialog and the empty-repo state.
  function composer(st, rows, ph) {
    return '<div class="nx-comp"><div class="nx-ta"><div class="nx-hl" aria-hidden="true">' + hl(st.prompt) + '</div><textarea data-f="prompt" rows="' + rows + '" placeholder="' + esc(ph) + '">' + esc(st.prompt) + '</textarea></div>' + atMenu(st) +
      '<div class="nx-row"><span class="sp"></span>' + sendBtn(st) + '</div></div>' +
      '<div class="nx-opts">' + kindDD(st) + whereDD(st) + agentDD(st) + '</div>';
  }
  function dialogA(st) {
    // Start blank is parked for now: no Ask an agent / Start blank switch. The blank-mode body below stays for when it comes back.
    let body;
    if (st.mode === 'ask') {
      body = composer(st, 4, 'Describe what you want. For example: mock up three directions for the onboarding screen');
    } else {
      body = '<label class="nx-field"><span>Name</span><input data-f="name" placeholder="Untitled" value="' + esc(st.name) + '"></label>' +
        '<div class="nx-lab">Kind</div>' + kindTiles(st) +
        (st.kind !== 'auto' ? '<div class="nx-lab">Start from</div>' + tplRow(st) : '') +
        '<div class="nx-row foot">' + whereDD(st, 'up') + '<span class="sp"></span>' + sendBtn(st, 'Create') + '</div>';
    }
    return '<div class="nx-back" data-close><div class="nx-dlg a" role="dialog" aria-label="New exhibit"><div class="nx-dh"><b>What do you want to create?</b><span class="sp"></span><button type="button" class="nx-x" data-close title="Close  Esc">' + ic('x', 15, 2) + '</button></div>' + body + '</div></div>';
  }

  /* ---------- B · Gallery: pick a kind, then how to start ---------- */
  function dialogB(st) {
    const k = st.kind === 'auto' ? 'page' : st.kind;
    const left = '<div class="nx-kl">' + KINDS.map((x) => '<button type="button" class="nx-kr' + (k === x.k ? ' on' : '') + '" data-kind="' + x.k + '">' + kindIcon(x.t, 18) + '<span><b>' + x.name + '</b><span>' + esc(x.sub) + '</span></span></button>').join('') + '</div>';
    const askOn = st.mode === 'ask';
    const tiles = '<button type="button" class="nx-gt ask' + (askOn ? ' on' : '') + '" data-mode="ask"><span class="th ask">' + logo(st.agent, 16) + '</span><b>Ask an agent</b><span>Describe it, ' + esc(agentOf(st.agent).name) + ' makes it</span></button>' +
      kindOf(k).tpl.map((t) => '<button type="button" class="nx-gt' + (!askOn && st.tpl === t ? ' on' : '') + '" data-tpl="' + esc(t) + '"><span class="th th-' + k + (t.startsWith('Blank') ? ' blank' : '') + '"></span><b>' + esc(t) + '</b><span>' + (t.startsWith('Blank') ? 'Nothing in it yet' : 'Template') + '</span></button>').join('');
    const right = '<div class="nx-gr"><div class="nx-lab">Start from</div><div class="nx-grid">' + tiles + '</div>' +
      (askOn ? '<div class="nx-comp in"><textarea data-f="prompt" rows="3" placeholder="What should this ' + kindOf(k).name.toLowerCase() + ' show?">' + esc(st.prompt) + '</textarea><div class="nx-row">' + agentDD(st, 'up') + '</div></div>' : '') + '</div>';
    const foot = '<div class="nx-bf"><label class="nx-field inline"><span>Name</span><input data-f="name" placeholder="' + esc(askOn ? 'The agent names it' : 'Untitled') + '" value="' + esc(st.name) + '"></label>' + whereDD(st, 'up') + '<span class="sp"></span><button type="button" class="nx-btn" data-close>Cancel</button>' + sendBtn(st, askOn ? 'Ask ' + agentOf(st.agent).name : 'Create') + '</div>';
    return '<div class="nx-back" data-close><div class="nx-dlg b" role="dialog" aria-label="New exhibit"><div class="nx-dh"><b>New exhibit</b><button type="button" class="nx-x" data-close title="Close  Esc">' + ic('x', 15, 2) + '</button></div><div class="nx-bb">' + left + right + '</div>' + foot + '</div></div>';
  }

  /* ---------- C · In place: an Untitled row and a start page, no dialog ---------- */
  function startPage(st) {
    const g = groupOf(st.where);
    return '<div class="main"><div class="card nx-start"><div class="hd"><input class="nx-title" data-f="name" placeholder="Untitled" value="' + esc(st.name) + '" aria-label="Name"><span class="sp"></span>' + whereDD(st, 'right') + '</div>' +
      '<div class="nx-sp"><div class="nx-ask"><div class="nx-lab">Ask an agent</div><div class="nx-comp"><textarea data-f="prompt" rows="3" placeholder="Describe it and an agent makes it here">' + esc(st.prompt) + '</textarea><div class="nx-row">' + kindDD(st) + '<span class="sp"></span>' + agentDD(st, 'right') + '<button type="button" class="nx-go" data-mode-create="ask"' + (st.prompt.trim() ? '' : ' disabled') + ' title="Ask  ⌘↩">' + ic('up', 16, 2.2) + '</button></div></div></div>' +
      '<div class="nx-or"><span>or start blank</span></div>' +
      '<div class="nx-tiles big">' + KINDS.map((x) => '<button type="button" class="nx-tile" data-blank="' + x.k + '">' + kindIcon(x.t, 22) + '<b>' + x.name + '</b><span>' + esc(x.sub) + '</span></button>').join('') + '</div>' +
      '<div class="nx-saveto c">' + ic('folder', 13) + 'Nothing is saved until you pick. It goes in <code>' + esc(pathFor(st)) + '</code> · ' + esc(g.name) + '</div></div></div></div>';
  }

  /* ---------- empty state + ⌘K (shared by every direction) ---------- */
  function emptyState(st) {
    const g = groupOf(st.where);
    return '<div class="nx-es"><div class="nx-esi">' + ic('grid', 26, 1.5) + '</div><b>No exhibits in ' + esc(g.name) + ' yet</b>' +
      '<div class="nx-esc">' + composer(st, 3, 'Describe your first exhibit. Type @ to call out a kind') + '</div>' +
      '</div>';
  }
  function cmdk(st) {
    if (!st.searching) return '';
    const q = st.q.trim();
    const hits = q ? EX.filter((e) => e.name.toLowerCase().includes(q.toLowerCase())).slice(0, 5) : EX.slice(0, 5);
    const g = groupOf(defaultWhere(st));
    let list = hits.map((e, i) => '<button type="button" class="cmdk-row" data-cmdk-id="' + e.id + '"><span class="cmdk-name">' + esc(e.name) + '</span><span class="cmdk-meta">' + esc(groupOf(e.g).name) + '</span></button>').join('');
    list += '<div class="nx-ch">Create</div>';
    if (q) list += '<button type="button" class="cmdk-row' + (hits.length ? '' : ' sel') + '" data-cmdk-ask><span class="cmdk-name nx-ci">' + logo(st.agent, 11) + '<span class="nx-cl">Ask ' + esc(agentOf(st.agent).name) + ' to make “' + esc(q) + '”</span></span><span class="cmdk-meta">' + esc(g.name) + '</span></button>';
    list += '<button type="button" class="cmdk-row" data-cmdk-new><span class="cmdk-name nx-ci">' + ic('compose', 15) + 'New exhibit…</span><span class="cmdk-meta">' + esc(g.name) + '</span></button>';
    return '<div class="cmdk-back" data-close-cmdk><div class="cmdk-box" role="dialog" aria-label="Search exhibits"><label class="cmdk-in">' + ic('search', 16, 1.8) + '<input data-q placeholder="Find an exhibit, or describe a new one…" value="' + esc(st.q) + '" autocomplete="off" spellcheck="false"><kbd class="kbd">Esc</kbd></label><div class="cmdk-list">' + list + '</div></div></div>';
  }

  function win(st) {
    let m;
    if (st.v === 'c' && st.dlg) m = startPage(st);
    else m = main(st);
    let over = '';
    if (st.dlg && st.v === 'a') over = dialogA(st);
    if (st.dlg && st.v === 'b') over = dialogB(st);
    const toast = st.toast ? '<div class="nx-toast">' + ic('check', 14, 2.2) + esc(st.toast) + '</div>' : '';
    if (st.solo) return '<div class="win full nx-solo ' + (st.theme === 'dark' ? 'dk' : 'lt') + ' nx-v-a">' + dialogA(st) + toast + '</div>';
    return '<div class="win full ' + (st.theme === 'dark' ? 'dk' : 'lt') + ' nx-v-' + st.v + '">' + lights() + sidebar(st) + m + over + cmdk(st) + toast + '</div>';
  }

  /* ---------- behaviour ---------- */
  function live(el, o) {
    const st = defaults(o);
    if (st.where == null) st.where = defaultWhere(st);
    let focusSel = null;
    const paint = (anim) => {
      const a = document.activeElement;
      const keep = a && a.dataset && (a.dataset.f || a.matches('[data-q]')) ? (a.dataset.f ? '[data-f="' + a.dataset.f + '"]' : '[data-q]') : null;
      const pos = keep ? a.selectionStart : 0;
      // Solo: the composer is the whole board, so closing or creating starts it over instead of hiding it.
      if (st.solo && !st.dlg) Object.assign(st, { dlg: true, dd: null, at: null, atKind: null, mode: 'ask', name: '', kind: 'auto', tpl: 'Blank', where: defaultWhere(st) });
      el.innerHTML = win(st);
      if (!anim) el.firstChild.classList.add('np');
      const want = focusSel || keep;
      if (want) { const n = el.querySelector(want); if (n) { n.focus(); const p = st._caret != null ? st._caret : focusSel ? n.value.length : pos; st._caret = null; try { n.setSelectionRange(p, p); } catch (e) {} } }
      focusSel = null;
      const ta = el.querySelector('.nx-ta textarea'); if (ta) ta.previousSibling.scrollTop = ta.scrollTop;
    };
    const pickAt = (k) => {
      const a = st.at; if (!a) return;
      const before = st.prompt.slice(0, a.start) + '@' + kindOf(k).name + ' ';
      st.prompt = before + st.prompt.slice(a.end).replace(/^ /, '');
      Object.assign(st, { kind: k, atKind: k, at: null, dd: null, _caret: before.length });
      focusSel = '[data-f="prompt"]';
      paint();
    };
    const say = (t) => { st.toast = t; paint(true); clearTimeout(st._tt); st._tt = setTimeout(() => { st.toast = null; paint(); }, 2600); };
    const openNew = (mode) => {
      Object.assign(st, { dlg: true, dd: null, menu: null, searching: false, mode: mode || (st.v === 'b' ? 'blank' : 'ask'), name: '', prompt: st.prompt || '', kind: st.v === 'b' ? 'page' : 'auto', tpl: 'Blank', where: st.empty ? st.where : defaultWhere(st) });
      if (st.v === 'b' && st.mode === 'blank') st.tpl = 'Blank';
      focusSel = st.v === 'c' ? '[data-f="name"]' : st.mode === 'ask' ? '[data-f="prompt"]' : '[data-f="name"]';
      if (st.v === 'c') { focusSel = '[data-f="prompt"]'; }
      paint(true);
    };
    const create = (mode) => {
      mode = mode || st.mode;
      if (mode === 'ask' && !st.prompt.trim()) return;
      const kind = mode === 'ask' ? kindFor(st) : (st.kind === 'auto' ? 'page' : st.kind);
      const id = 'new' + (++st.draftNo);
      const name = nameFor(Object.assign({}, st, { mode }));
      const e = { id, name: mode === 'ask' && !st.name.trim() ? 'Untitled' : name, type: kindOf(kind).t, g: st.where, busy: mode === 'ask' };
      EX.unshift(e);
      const m = { kind, path: pathFor(Object.assign({}, st, { mode })), where: st.where, agent: mode === 'ask' ? st.agent : null, prompt: st.prompt.trim(), step: 0, done: false };
      st.made[id] = m;
      st.collapsed = st.collapsed.filter((k) => k !== st.where);
      if (st.scope !== 'all' && st.scope !== (st.where || '__loose__')) st.scope = st.where || '__loose__';
      Object.assign(st, { sel: id, dlg: false, dd: null, empty: false, searching: false, q: '' });
      if (mode === 'ask') {
        say('Started ' + agentOf(m.agent).name + ' in a new terminal window');
        const adv = () => {
          m.step++; m.at = Date.now();
          if (m.step === 2 && !st.name.trim()) e.name = name;
          if (m.step >= 4) { m.done = true; e.busy = false; e.done = true; if (!o.after && st.sel === e.id) m.reveal = Date.now(); }
        };
        const tick = () => { adv(); paint(m.done); if (!m.done) setTimeout(tick, 900); };
        // o.after freezes the screen at one step, for the after-Enter artboards.
        if (o.after) { while (m.step < o.after.step) adv(); } else setTimeout(tick, 900);
      } else say('Created ' + m.path);
      st.prompt = ''; st.name = '';
    };
    el.addEventListener('click', (ev) => {
      const t0 = ev.target;
      if (t0.matches('[data-close]') && !t0.closest('.nx-dlg') && st.solo) { if (st.dd) { st.dd = null; paint(); } return; }
      if (t0.matches('[data-close]') && !t0.closest('.nx-dlg')) { st.dlg = false; st.dd = null; paint(); return; }
      if (t0.matches('[data-close-cmdk]')) { st.searching = false; st.q = ''; paint(); return; }
      const t = t0.closest('button, [data-pin],[data-collapse],[data-more],[data-search],[data-menu],[data-scope],[data-id],[data-cmdk-id],.menu .mi');
      if (!t) { if (st.dd || st.menu) { st.dd = null; st.menu = null; paint(); } return; }
      const d = t.dataset;
      ev.preventDefault();
      if (d.new != null) return openNew();
      if (d.newBlank != null) { st.empty = false; return openNew('blank'); }
      if (d.close != null) { st.dlg = false; st.dd = null; return paint(); }
      if (d.dd) { st.dd = st.dd === d.dd ? null : d.dd; return paint(!!st.dd); }
      if (d.where != null) { st.where = d.where; st.dd = null; if (st.empty) { st.scope = d.where || '__loose__'; } return paint(); }
      if (d.agent) { st.agent = d.agent; st.dd = null; return paint(); }
      if (d.copyprompt != null) { st.dd = null; return say('Copied a prompt for any agent'); }
      // The agent choosing is the default, not a menu item: picking the checked kind again hands the choice back to the agent.
      if (d.atKind) return pickAt(d.atKind);
      if (d.kind) { st.kind = d.kind === st.kind && st.mode === 'ask' ? 'auto' : d.kind; st.dd = null; if (st.v === 'b' && st.mode === 'blank') st.tpl = kindOf(d.kind).tpl[0]; if (st.v === 'a' && st.mode === 'blank') st.tpl = kindOf(d.kind).tpl[0]; return paint(); }
      if (d.tpl) { st.tpl = d.tpl; if (st.v === 'b') st.mode = 'blank'; return paint(); }
      if (d.mode) { st.mode = d.mode; st.dd = null; if (st.v === 'a' && d.mode === 'blank' && st.kind === 'auto') st.kind = 'page'; focusSel = d.mode === 'ask' ? '[data-f="prompt"]' : (st.v === 'a' ? '[data-f="name"]' : null); return paint(); }
      if (d.create != null) return create();
      if (d.modeCreate) return create(d.modeCreate);
      if (d.blank) { st.kind = d.blank; st.tpl = kindOf(d.blank).tpl[0]; return create('blank'); }
      if (d.cmdkAsk != null) { st.prompt = st.q; st.where = defaultWhere(st); st.kind = 'auto'; st.name = ''; return create('ask'); }
      if (d.cmdkNew != null) { const q = st.q; st.searching = false; st.q = ''; st.prompt = q; return openNew(q ? 'ask' : undefined); }
      if (d.cmdkId) { st.sel = d.cmdkId; st.searching = false; st.q = ''; st.empty = false; return paint(); }
      // sidebar
      if (d.pin) { const i = st.pinned.indexOf(d.pin); if (i < 0) st.pinned.push(d.pin); else st.pinned.splice(i, 1); }
      else if (d.collapse != null) { const k = d.collapse; const i = st.collapsed.indexOf(k); if (i < 0) st.collapsed.push(k); else st.collapsed.splice(i, 1); }
      else if (d.more) st.showAll = true;
      else if (d.search != null) { st.searching = true; st.menu = null; focusSel = '[data-q]'; }
      else if (d.scope) { st.scope = d.scope; st.menu = null; if (o.emptyDemo) { st.empty = d.scope === 'docs-site'; st.where = d.scope === '__loose__' ? '' : d.scope === 'all' ? 'arteffect' : d.scope; } }
      else if (d.menu) st.menu = st.menu === d.menu ? null : d.menu;
      else if (d.id) { const x = EX.find((y) => y.id === d.id); if (x && x.done && st.made[x.id]) st.made[x.id].reveal = Date.now(); if (x) x.done = false; st.sel = d.id; st.menu = null; st.empty = false; if (st.v === 'c') st.dlg = false; }
      else st.menu = null;
      st.dd = null;
      paint();
    });
    el.addEventListener('scroll', (ev) => { if (ev.target.matches && ev.target.matches('.nx-ta textarea')) ev.target.previousSibling.scrollTop = ev.target.scrollTop; }, true);
    el.addEventListener('input', (ev) => {
      const f = ev.target.dataset.f;
      if (f) {
        st[f] = ev.target.value;
        if (f === 'prompt' && ((st.dlg && st.v === 'a') || st.empty)) {
          const m = atMatch(st.prompt, ev.target.selectionStart);
          st.at = m && atKinds(m.q).length ? Object.assign(m, { i: 0 }) : null;
          // Deleting the @Kind you picked hands the kind back to the agent.
          if (st.atKind && !new RegExp('(^|\\s)@' + kindOf(st.atKind).name + '\\b', 'i').test(st.prompt)) { if (st.kind === st.atKind) st.kind = 'auto'; st.atKind = null; }
        }
        paint();
      }
      else if (ev.target.matches('[data-q]')) { st.q = ev.target.value; paint(); }
    });
    el.addEventListener('keydown', (ev) => {
      // Backspace right after a chip deletes the whole chip.
      if (ev.key === 'Backspace' && ev.target.dataset.f === 'prompt' && ((st.dlg && st.v === 'a') || st.empty)) {
        const t = ev.target, c = t.selectionStart, m = new RegExp('(@(?:' + KNAMES + '))$', 'i').exec(t.value.slice(0, c));
        if (m && c === t.selectionEnd && /(^|\s)$/.test(t.value.slice(0, c - m[1].length))) { ev.preventDefault(); const s = c - m[1].length; t.value = t.value.slice(0, s) + t.value.slice(c); t.setSelectionRange(s, s); t.dispatchEvent(new Event('input', { bubbles: true })); return; }
      }
      if (st.at && ev.target.dataset.f === 'prompt') {
        const list = atKinds(st.at.q);
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); st.at.i = (st.at.i + (ev.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length; return paint(); }
        if ((ev.key === 'Enter' && !ev.metaKey && !ev.ctrlKey) || ev.key === 'Tab') { ev.preventDefault(); return pickAt(list[st.at.i].k); }
        if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); st.at = null; return paint(); }
      }
      if (ev.key === 'Escape') { if (st.dd) st.dd = null; else if (st.searching) { st.searching = false; st.q = ''; } else if (st.dlg) st.dlg = false; paint(); return; }
      if (ev.key === 'Enter' && ev.target.matches('[data-q]')) { ev.preventDefault(); if (st.q.trim()) { st.prompt = st.q; st.kind = 'auto'; st.name = ''; st.where = defaultWhere(st); create('ask'); } else { st.searching = false; openNew(); } return; }
      if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey) && ev.target.dataset.f === 'prompt') { ev.preventDefault(); if (st.v === 'c' || st.empty) create('ask'); else create(); return; }
      if (ev.key === 'Enter' && ev.target.dataset.f === 'name' && st.v !== 'c' && canCreate(st)) { ev.preventDefault(); create(); }
    });
    document.addEventListener('keydown', (ev) => { if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); st.searching = true; focusSel = '[data-q]'; paint(); } });
    if (o.emptyDemo) { GROUPS.splice(3, 0, { key: 'docs-site', name: 'docs-site', branch: 'main', path: '~/Coding/docs-site' }); }
    if (o.after) {
      // Frozen after-Enter state: send this prompt as if the person typed it in the composer and hit Enter.
      Object.assign(st, { prompt: o.after.prompt, kind: o.after.kind || 'auto', atKind: o.after.kind || null, where: defaultWhere(st) });
      create('ask');
      clearTimeout(st._tt);
      if (!o.after.toast) st.toast = null;
      paint();
      // The reveal artboard replays it on a loop so it can be watched on the canvas.
      if (o.after.reveal) { const go = () => { st.made[st.sel].reveal = Date.now(); paint(true); }; go(); setInterval(go, 4400); }
    } else if (o.open) openNew(o.open === true ? undefined : o.open); else paint(true);
  }

  window.NX = { live, KINDS, AGENTS };
})();
