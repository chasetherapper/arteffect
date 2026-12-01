/* Settings redesign kit: one data set (every setting the viewer has today, plus the ones that
   live only in config.json) and one renderer for every direction. */
(function () {
  const sv = (p, s, w) => '<svg width="' + (s || 16) + '" height="' + (s || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 1.7) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
  const P = {
    general: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>',
    agents: '<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19c.8-3 3-4.6 5.5-4.6s4.7 1.6 5.5 4.6"/><path d="M16 6.2a3 3 0 0 1 0 5.6M17.5 14.6c1.6.6 2.6 2 3 4.4"/>',
    exhibits: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    notify: '<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    health: '<path d="M3 12h4l2.5-6 5 12 2.5-6h4"/>',
    labs: '<path d="M9 3h6M10 3v6.5L4.6 18.4A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.4-2.6L14 9.5V3"/><path d="M7.5 14h9"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    down: '<path d="M7 10l5 5 5-5"/>',
    updown: '<path d="M8 9l4-4 4 4M8 15l4 4 4-4"/>',
    back: '<path d="M15 6l-6 6 6 6"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    screen: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    reload: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
    file: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/>',
    msg: '<path d="M4 5h16v11H9l-5 4z"/>',
  };
  const I = (k, s, w) => sv(P[k], s, w);
  const LOGO = (id, sm) => '<span class="st-logo' + (sm ? ' sm' : '') + '"><img src="../kit/logos/' + id + '.svg" alt=""></span>';

  // ---- the data: every setting, where it lives today ----
  const AGENTS = [
    { id: 'claude-code', name: 'Claude Code', stat: 'Connected · 2 profiles', model: 'Opus', effort: 'High' },
    { id: 'codex', name: 'Codex', stat: 'Connected', model: 'Codex’s default', effort: 'Default', dim: true },
    { id: 'opencode', name: 'OpenCode', stat: 'Connected · v2.3', model: 'anthropic/claude-sonnet', effort: 'Medium' },
    { id: 'cursor', name: 'Cursor', stat: 'Connected', model: 'Picked in Cursor', effort: '', fixed: true },
  ];
  const FLAGS = [
    { id: 'wake-stopped', name: 'Wake stopped agents', stage: 'beta', on: true, since: 'Nov 20',
      ds: 'When someone comments and the agent’s session has ended, resume that session in the background so it can answer.' },
    { id: 'wake-window', name: 'Open a window on wake', stage: 'exp', on: false, since: 'Nov 20',
      ds: 'Show the woken session in your terminal instead of running it out of sight. Uses the terminal from Agents.' },
    { id: 'board-from-comment', name: 'Artboards from a comment', stage: 'grad', on: true, since: 'Nov 21',
      ds: 'Ask an agent for new artboards right from a Board comment. Turning on for everyone in the next release.' },
    { id: 'review-inbox', name: 'Review inbox', stage: 'new', on: false, since: 'Nov 23',
      ds: 'One list of every question and proposal agents are waiting on you for, across all exhibits.' },
    { id: 'tinted-nav', name: 'Tinted sidebar', stage: 'exp', on: false, since: 'Nov 23',
      ds: 'A cool, slightly blue background for the sidebar and top bar instead of gray.' },
  ];
  const STAGE = { exp: ['Experimental', ''], beta: ['Beta', 'beta'], grad: ['Graduating', 'grad'], new: ['New', 'new'] };
  const HEALTH = [
    ['Agent hooks and MCP', 'Claude Code (2 profiles), Codex, Cursor, OpenCode', true],
    ['OpenCode plugin', 'Loaded in the latest session', true],
    ['arteffect build', 'Hooks call the same build as this viewer', true],
    ['Comment leases', 'None stuck', true],
  ];

  // ---- small pieces ----
  const sw = (on, exp) => '<span class="st-sw' + (on ? ' on' : '') + (exp ? ' exp' : '') + '"></span>';
  const sel = (v, dim) => '<span class="st-sel' + (dim ? ' dim' : '') + '"><span>' + v + '</span>' + I('updown', 11, 2.2) + '</span>';
  const seg = (opts, on) => '<span class="st-seg">' + opts.map((o, i) => '<span' + (i === on ? ' class="on"' : '') + '>' + o + '</span>').join('') + '</span>';
  const row = (t, m, ctl, cls) => '<div class="st-row' + (cls ? ' ' + cls : '') + '"><span class="t"><span>' + t + '</span>' + (m ? '<span class="m">' + m + '</span>' : '') + '</span>' + (ctl || '') + '</div>';
  const group = (h, inner, raw) => '<div class="st-g">' + (h ? '<h4>' + h + '</h4>' : '') + (raw ? inner : '<div class="st-card">' + inner + '</div>') + '</div>';
  const badge = (st) => '<span class="st-exp-badge ' + STAGE[st][1] + '">' + STAGE[st][0] + '</span>';

  const tiles = (on) => '<div class="st-tiles">' +
    '<div class="st-tile' + (on === 0 ? ' on' : '') + '"><span class="mini"><span style="width:30%;display:flex;flex-direction:column;gap:3px"><i style="height:7px"></i><i style="height:7px"></i><i style="height:7px"></i></span><span class="p"></span></span><b>Sidebar</b></div>' +
    '<div class="st-tile' + (on === 1 ? ' on' : '') + '"><span class="mini h"><span style="display:flex;gap:3px;height:9px"><i style="width:26%;background:var(--panel)"></i><i style="width:20%"></i><i style="width:20%"></i></span><span class="p"></span></span><b>Tabs on top</b></div></div>';

  // ---- pages (shared by every direction) ----
  const PAGES = {
    general: { name: 'General', icon: 'general', sub: 'How the viewer looks.', body: (o) =>
      group('Appearance',
        row('Theme', '', seg([I('screen', 13) + 'System', I('sun', 13) + 'Light', I('moon', 13) + 'Dark'], 0)) +
        row('Exhibit list', o.narrow ? '' : 'Where open exhibits sit', seg(['Sidebar', 'Tabs on top'], 0))) +
      (o.tiles ? group('', tiles(0), true) : '') +
      group('About',
        row('arteffect 0.1.0', 'Build 26f3ac3 · up to date', '<span class="st-btn">Check for updates</span>') +
        row('Config file', '<span class="st-path">~/.config/arteffect/config.json</span>', '<span class="st-btn">Open</span>')) },

    agents: { name: 'Agents', icon: 'agents', sub: 'Who arteffect works with, and how it starts them when a comment wakes one or you reconnect.', body: (o) =>
      '<div class="st-g"><div class="st-card"><div class="st-agrid' + (o.narrow ? ' nar' : '') + '"><span class="hd">Agent</span><span class="hd">Model</span><span class="hd">Effort</span>' +
        AGENTS.map((a) => '<span class="st-acell" style="display:flex;align-items:center;gap:10px;padding:9px 0 9px 14px">' + LOGO(a.id) + '<span style="display:flex;flex-direction:column;min-width:0"><span>' + a.name + '</span>' + (o.narrow ? '' : '<span class="st-stat"><i></i>' + a.stat + '</span>') + '</span></span>' +
          (a.fixed ? '<span class="st-acell" style="grid-column:span 2;padding:9px 14px 9px 0;color:var(--faint);font-size:12px">Uses the model picked in Cursor</span>'
            : '<span class="st-acell" style="padding:9px 0">' + sel(a.model, a.dim) + '</span><span class="st-acell" style="padding:9px 14px 9px 0">' + sel(a.effort, a.dim) + '</span>')).join('') +
        '</div>' + row('<span class="st-link">Set up another agent or profile…</span>', '') + '</div></div>' +
      group('Reconnect', row('Terminal', o.narrow ? '' : 'Where Reconnect opens a session', sel('Ghostty'))) },

    exhibits: { name: 'Exhibits', icon: 'exhibits', sub: 'Where exhibits are saved and found.', body: () =>
      group('Saving',
        row('New exhibits go to', 'When an agent doesn’t say', seg(['The repo', 'Home'], 0)) +
        row('Home folder', '<span class="st-path">~/.arteffect</span> · for work outside a repo', '<span class="st-btn">Change…</span>')) +
      group('Library',
        row('Repo folders', '<span class="st-path">~/Coding</span> · 6 repos with exhibits', '<span class="st-btn">' + I('reload', 13) + 'Rescan</span>') +
        row('<span class="st-link">Add a folder…</span>', '')) +
      group('Comments',
        row('Keep comments on the branch', 'Writes exhibits/.comments/ so cloud agents see them', sel('Automatic'))) },

    notify: { name: 'Notifications', icon: 'notify', sub: 'Mac app only. While the window is in the background.', body: () =>
      group('', row('When an agent replies to a comment', '', sw(true)) + row('When an agent makes a new exhibit', 'Opens it when you come back', sw(true)) + row('Count on the dock icon', 'Clears when you focus the window', sw(true))) },

    health: { name: 'Health', icon: 'health', sub: 'Checks that agents can reach arteffect. Same as arteffect doctor.', body: (o) =>
      group('', (o.bad ? row('<span style="display:flex;gap:7px;align-items:center"><span class="st-bad">' + I('warn', 14) + '</span>OpenCode plugin is out of date</span>', 'OpenCode loads an older copy than this build', '<span class="st-btn pri">Fix</span>') : '') +
        HEALTH.filter((h, i) => !(o.bad && i === 1)).map((h) => row('<span style="display:flex;gap:7px;align-items:center"><span class="st-ok">' + I('check', 14, 2.2) + '</span>' + h[0] + '</span>', h[1])).join('')) +
      '<div style="display:flex;gap:8px"><span class="st-btn">' + I('reload', 13) + 'Check again</span><span class="st-btn">Copy report</span></div>' },

    labs: { name: 'Experimental', icon: 'labs', sub: 'Early features. Try them, tell us, and they may change or go away.', body: (o) =>
      (o.banner === false ? '' : '<div class="st-banner">' + I('labs', 15) + '<span>Experiments are off by default and only change this computer. Agents see which are on with <span class="st-path">arteffect experiments</span>.</span></div>') +
      group('', (o.flags || FLAGS).map((f) => '<div class="st-flag"><span class="t"><span class="nm">' + f.name + badge(f.stage) + '</span><span class="ds">' + f.ds + '</span>' +
        (o.narrow ? '' : '<span class="ft"><span>Since ' + f.since + '</span><a>' + 'Send feedback' + '</a></span>') + '</span>' + sw(f.on, true) + '</div>').join('')) +
      (o.narrow ? '' : '<div style="display:flex;gap:8px;align-items:center"><span class="st-btn">Turn all off</span><span style="color:var(--faint);font-size:12px">2 on</span></div>') },
  };
  const ORDER = ['general', 'agents', 'exhibits', 'notify', 'health'];

  // ---- frame ----
  function frame(el, theme, w, h, dlg) {
    el.innerHTML = '<div class="st-win ' + (theme === 'dark' ? 'dk' : 'lt') + '" style="width:' + w + 'px;height:' + h + 'px">' +
      '<div class="st-ghost"><div class="gs">' + '<i style="width:60%"></i><i></i><i style="width:80%"></i><i style="width:70%"></i><i style="width:85%"></i><i style="width:55%"></i>' + '</div><div class="gm"></div></div>' +
      '<div class="st-lights"><i></i><i></i><i></i></div><div class="st-scrim">' + dlg + '</div></div>';
  }

  // A: sidebar sections
  function dirA(o) {
    const pg = PAGES[o.page || 'general'];
    const item = (k) => {
      const p = PAGES[k];
      const extra = k === 'labs' ? '<span class="ct exp">2 on</span>' : k === 'health' && o.bad ? '<span class="dot"></span>' : '';
      return '<div class="st-ni' + (k === (o.page || 'general') ? ' on' : '') + '">' + I(p.icon, 15) + p.name + extra + '</div>';
    };
    return '<div class="st-dlg" style="width:' + (o.dw || 780) + 'px;height:' + (o.dh || 560) + 'px">' +
      '<nav class="st-nav"><div class="ttl">Settings</div><div class="st-find">' + I('search', 13) + 'Search settings</div>' +
      ORDER.map(item).join('') + '<div class="st-nsep"></div>' + item('labs') +
      '<div class="st-nfoot">arteffect 0.1.0</div></nav>' +
      '<div class="st-body"><h2>' + pg.name + '</h2><p class="sub">' + pg.sub + '</p>' + (o.body != null ? o.body : pg.body(o)) + '</div>' +
      '<span class="st-x">' + I('x', 14) + '</span></div>';
  }

  // B: one page, grouped, jump bar; Experimental folded at the end
  function dirB(o) {
    const parts = o.scrolled
      ? '<div style="margin-top:-' + (o.scrolled) + 'px">' + bBody(o) + '</div>'
      : bBody(o);
    return '<div class="st-dlg" style="width:' + (o.dw || 580) + 'px;height:' + (o.dh || 640) + 'px"><div class="st-one">' +
      '<header><h2>Settings</h2><span class="st-x" style="position:static">' + I('x', 14) + '</span></header>' +
      '<div class="st-jump">' + ['General', 'Agents', 'Exhibits', 'Notifications', 'Health'].map((n, i) => '<span' + (i === (o.jump || 0) ? ' class="on"' : '') + '>' + n + '</span>').join('') + '<span style="margin-left:auto;color:var(--exp)' + (o.jump === -1 ? ';background:var(--exp-soft)' : '') + '">' + I('labs', 13) + 'Labs</span></div>' +
      '<div class="st-scroll">' + parts + '</div></div></div>';
  }
  function bBody(o) {
    const n = { narrow: true };
    const sect = (k, inner) => '<div style="margin:0 0 6px"><div style="font-size:13px;font-weight:600;margin:0 0 8px">' + PAGES[k].name + '</div>' + inner + '</div>';
    return sect('general', PAGES.general.body(n).replace(/<div class="st-g"><h4>About[\s\S]*$/, '')) +
      sect('agents', PAGES.agents.body(n)) +
      sect('exhibits', PAGES.exhibits.body(n)) +
      sect('notify', PAGES.notify.body(n)) +
      sect('health', PAGES.health.body(n)) +
      '<div style="height:18px"></div>' +
      (o.labsOpen
        ? '<div style="margin:6px 0 0"><div style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;margin:0 0 8px"><span style="color:var(--exp)">' + I('labs', 15) + '</span>Experimental<span class="st-exp-badge">2 on</span><span style="margin-left:auto;transform:rotate(90deg);color:var(--faint)">' + I('chev', 14) + '</span></div>' + PAGES.labs.body({ narrow: true, banner: false }) + '</div>'
        : '<div class="st-disc"><span style="color:var(--exp)">' + I('labs', 16) + '</span><span style="flex:1"><b style="font-weight:600">Experimental</b><span style="display:block;color:var(--muted);font-size:12px">5 early features · 2 on</span></span><span style="color:var(--faint)">' + I('chev', 14) + '</span></div>');
  }

  // C: drill-in (one narrow column, rows push a page)
  const CCOL = { general: '#8c8c86', agents: '#4f5bd5', exhibits: '#d18a2b', notify: '#e5484d', health: '#1f9d55', labs: '#7a5af5' };
  const CSUM = { general: 'System · Sidebar', agents: '4 connected · Ghostty', exhibits: 'Repo · ~/Coding', notify: 'All on', health: 'All good', labs: '2 on' };
  function dirC(o) {
    const w = o.dw || 460, h = o.dh || 540;
    if (!o.page) {
      const r = (k) => '<div class="st-row' + (o.hot === k ? ' hot' : '') + '"><span class="st-ico" style="background:' + CCOL[k] + '">' + I(PAGES[k].icon, 15, 1.9) + '</span><span class="t"><span>' + PAGES[k].name + '</span></span><span class="v">' + CSUM[k] + '</span><span class="chev">' + I('chev', 14) + '</span></div>';
      return '<div class="st-dlg" style="width:' + w + 'px;height:' + h + 'px"><div class="st-push"><header><h2>Settings</h2><span class="st-x" style="position:static">' + I('x', 14) + '</span></header><div class="st-pbody">' +
        '<div class="st-find" style="margin:0 0 16px;background:var(--hover);box-shadow:none">' + I('search', 13) + 'Search settings</div>' +
        group('', ORDER.map(r).join('')) + group('', r('labs')) +
        '<p style="margin:4px 2px 0;color:var(--faint);font-size:12px">arteffect 0.1.0 · <span class="st-path" style="font-size:11.5px">~/.config/arteffect/config.json</span></p>' +
        '</div></div></div>';
    }
    const pg = PAGES[o.page];
    return '<div class="st-dlg" style="width:' + w + 'px;height:' + h + 'px"><div class="st-push"><header><span class="back">' + I('back', 16, 2) + 'Settings</span><h2 style="text-align:center;margin-right:64px">' + pg.name + '</h2><span class="st-x" style="position:static">' + I('x', 14) + '</span></header><div class="st-pbody">' +
      pg.body({ narrow: true }) + '</div></div></div>';
  }

  window.ST = {
    I, LOGO, FLAGS, PAGES, AGENTS, sw, sel, seg, row, group, badge, frame,
    a: (el, o) => frame(el, o.theme, o.w || 1000, o.h || 680, dirA(o)),
    b: (el, o) => frame(el, o.theme, o.w || 1000, o.h || 740, dirB(o)),
    c: (el, o) => frame(el, o.theme, o.w || 1000, o.h || 700, dirC(o)),
    dlgA: dirA,
  };
})();
