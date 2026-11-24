/* Slide decks design kit: one sample deck and the viewer chrome around it, so every
   direction on this board shows the same slides. SD.win draws a whole viewer window. */
(function () {
  const P = (d, s = 16) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const I = {
    folder: P('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
    search: P('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
    deck: P('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/>'),
    page: P('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>'),
    board: P('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
    picture: P('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>'),
    clock: P('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>'),
    down: P('<path d="m7 10 5 5 5-5"/>', 14),
    left: P('<path d="m15 6-6 6 6 6"/>'),
    right: P('<path d="m9 6 6 6-6 6"/>'),
    play: P('<path d="M7 5v14l12-7z" fill="currentColor" stroke="none"/>', 14),
    chat: P('<path d="M5 5h14v10H9l-4 4z"/>'),
    more: P('<circle cx="6" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18" cy="12" r="1"/>'),
    single: P('<rect x="3" y="6" width="18" height="12" rx="2"/>', 15),
    grid: P('<rect x="3" y="5" width="8" height="6" rx="1.2"/><rect x="13" y="5" width="8" height="6" rx="1.2"/><rect x="3" y="13" width="8" height="6" rx="1.2"/><rect x="13" y="13" width="8" height="6" rx="1.2"/>', 15),
    list: P('<rect x="6" y="3" width="12" height="7" rx="1.2"/><rect x="6" y="14" width="12" height="7" rx="1.2"/>', 15),
    pointer: P('<path d="m5 3 14 8-6 2-2 6z"/>'),
    hand: P('<path d="M8 13V5a1.5 1.5 0 0 1 3 0v6m0-1V4a1.5 1.5 0 0 1 3 0v6m0-1V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-14 0v-2a1.5 1.5 0 0 1 3 0"/>'),
    minus: P('<path d="M6 12h12"/>', 14), plus: P('<path d="M12 6v12M6 12h12"/>', 14),
    expand: P('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', 15),
    notes: P('<path d="M5 4h14v16H5z"/><path d="M9 9h6M9 13h6M9 17h3"/>'),
    x: P('<path d="M6 6l12 12M18 6 6 18"/>'),
    exit: P('<path d="M9 4H5v4M15 4h4v4M9 20H5v-4M15 20h4v-4"/>'),
    sliders: P('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
    pdf: P('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M12 11v6m-3-3 3 3 3-3"/>'),
    check: P('<path d="m5 12 4 4 10-10"/>', 14),
    claude: '<svg width="12" height="12" viewBox="0 0 24 24"><path fill="#fff" d="M12 2l1.6 6.4L20 6l-4.4 4.9L22 12l-6.4 1.1L20 18l-6.4-2.4L12 22l-1.6-6.4L4 18l4.4-4.9L2 12l6.4-1.1L4 6l6.4 2.4z"/></svg>',
  };

  const FOOT = (n) => `<div class="foot"><span>arteffect · Launch review</span><span>${n}</span></div>`;
  const SLIDES = [
    { t: 'Launch review', ink: true, html: `<div class="pad"><div class="eyebrow">November 2026</div><div style="margin-top:auto"><h1>Launch review</h1><p style="margin-top:18px;font-size:24px">arteffect 0.2: what shipped, what we learned, what's next</p></div></div>`,
      notes: 'Thank everyone for coming. Thirty minutes, questions at the end.' },
    { t: 'Agenda', html: `<div class="pad"><div class="eyebrow">Agenda</div><h2>Four things today</h2><ul><li><b>01</b>What shipped this month</li><li><b>02</b>Board load time</li><li><b>03</b>Exhibits per week</li><li><b>04</b>What's next</li></ul>${FOOT(2)}</div>`,
      notes: 'Keep this quick. The numbers are the story.' },
    { t: 'Board load time', html: `<div class="pad"><div class="eyebrow">Performance</div><h2>Boards open 33× faster</h2><div class="big">1.8s<small>was 59s for 36 boards</small></div>${FOOT(3)}</div>`,
      notes: 'Lazy frames plus one cached snapshot. Mention the perf dump command.' },
    { t: 'Exhibits per week', html: `<div class="pad"><div class="eyebrow">Usage</div><h2>Exhibits made per week</h2><div class="bars"><div style="height:22%"><span>W40</span></div><div style="height:31%"><span>W41</span></div><div style="height:28%"><span>W42</span></div><div style="height:46%"><span>W43</span></div><div style="height:58%"><span>W44</span></div><div style="height:71%"><span>W45</span></div><div class="hi" style="height:96%"><span>W46</span></div></div>${FOOT(4)}</div>`,
      notes: 'W46 is the week Boards landed. Most new exhibits were design explorations.' },
    { t: 'Shipped and next', html: `<div class="pad"><div class="eyebrow">Roadmap</div><h2>Shipped, and next</h2><div class="cols"><div><h4>Shipped</h4><p>Typed comments both ways</p><p>Wake stopped agents</p><p>Settings in sections</p></div><div><h4>Next</h4><p>Slide decks</p><p>Publish a link</p><p>Brand kit</p></div></div>${FOOT(5)}</div>`,
      notes: 'Slide decks is this deck. Point that out.' },
    { t: 'From a user', html: `<div class="pad"><div class="eyebrow">From a user</div><blockquote>“I stopped pasting screenshots into chat. I comment on the exhibit and the agent just fixes it.”<cite>Design lead, early tester</cite></blockquote>${FOOT(6)}</div>`,
      notes: 'Pause here.' },
    { t: 'Next steps', html: `<div class="pad"><div class="eyebrow">Next steps</div><h2>Before the next review</h2><ul><li><b>→</b>Publish to npm</li><li><b>→</b>Public docs site</li><li><b>→</b>Three teams on the beta</li></ul>${FOOT(7)}</div>`,
      notes: 'Owners for each: Chase on npm, docs thread, beta list.' },
    { t: 'Questions', ink: true, html: `<div class="pad"><div class="eyebrow">Thanks</div><div style="margin:auto 0"><h1>Questions?</h1></div></div>`,
      notes: '' },
  ];

  const slide = (i, w, extra = '', cls = '') => {
    const s = SLIDES[i], h = Math.round(w * 9 / 16);
    return `<div class="sd-slide ${cls}" style="width:${w}px;height:${h}px"><div class="sd-in dk-deck${s.ink ? ' ink' : ''}" style="transform:scale(${w / 960})">${s.html}</div>${extra}</div>`;
  };
  const pin = (x, y, n) => `<div class="sd-pin" style="left:${x}%;top:${y}%">${n}</div>`;

  function side(o) {
    const ex = [['deck', 'Launch review', true], ['board', 'Settings redesign'], ['board', 'Artboard toolbars'], ['page', 'Release notes'], ['picture', 'Auth flow diagram'], ['deck', 'Q1 planning'], ['page', 'Launch dashboard']];
    return `<div class="sd-side">
      <div class="sd-row">${I.folder}All exhibits</div><div class="sd-row">${I.search}Search</div>
      <div class="sd-grp"><span>arteffect</span><span style="color:var(--faint)">7</span></div>
      ${ex.map(([k, n, on]) => `<div class="sd-row${on ? ' on' : ''}">${I[k]}${n}</div>`).join('')}
      <div class="sd-foot"><span class="sd-av">C</span>Chase<span style="margin-left:auto;color:var(--muted)">${I.sliders}</span></div></div>`;
  }

  /* Every window and present mock on a board is a small live prototype: its state sits on
     the element, clicks carry data-* actions, and the arrow keys drive the last one touched. */
  const CMTS = [
    { i: 2, x: 31, y: 41, t: '2m', p: 'Can we say “33× faster” smaller and lead with the 1.8s?', rep: 'Claude Code is on it' },
    { i: 3, x: 88, y: 38, t: '14m', p: 'Label W46 as “Boards ship” so people know why it jumps.', rep: 'Claude Code replied · Done' },
    { i: 5, x: 40, y: 44, t: '1h', p: 'Swap in the quote from the beta survey.' },
  ];
  const counts = () => CMTS.reduce((c, x) => ((c[x.i] = (c[x.i] || 0) + 1), c), {});
  const pinsOn = (o, i) => o.comments ? CMTS.map((c, n) => (c.i === i ? `<div class="sd-pin${o.active === n ? ' on' : ''}" data-cmt="${n}" style="left:${c.x}%;top:${c.y}%">${n + 1}</div>` : '')).join('') : '';

  function topRight(o) {
    return `<div class="sd-isle sd-tr"><button class="b ink" data-act="present" title="Present (P)">${I.play}Present</button><span class="div"></span><button class="b${o.comments ? ' hl' : ''}" data-act="comments" title="Comments">${I.chat}<span>${CMTS.length}</span></button><button class="b ic">${I.more}</button></div>`;
  }

  function comments(o) {
    const mini = (i) => slide(i, 34, '', 'mini');
    return `<div class="sd-cpanel"><header>Comments<button class="x" data-act="comments" title="Close">${I.x}</button></header>
      ${CMTS.map((x, n) => `<div class="sd-cc${o.active === n ? ' on' : ''}" data-cmt="${n}"><div class="who"><span class="sd-av" style="width:20px;height:20px;font-size:10px">C</span>Chase<time>${x.t}</time></div>
        <span class="where">${mini(x.i)}Slide ${x.i + 1}</span><p>${x.p}</p>${x.rep ? `<div class="rep"><span class="sd-ag">${I.claude}</span>${x.rep}</div>` : ''}</div>`).join('')}
      <div class="sd-hintline">Click a comment to jump to its slide.</div></div>`;
  }

  /* Direction A: one slide at a time on a quiet stage, filmstrip island below, Slide | Grid switch. */
  function dirA(o, mw, mh) {
    const cur = o.cur, cnt = counts();
    const tl = `<div class="sd-isle sd-tl"><button class="b">${I.clock}v3<span style="color:var(--faint)">${I.down}</span></button><span class="div"></span><div class="sd-seg"><span class="${o.view === 'grid' ? '' : 'on'}" data-view="slide">${I.single}Slide</span><span class="${o.view === 'grid' ? 'on' : ''}" data-view="grid">${I.grid}Grid</span></div></div>`;
    if (o.view === 'grid') {
      const cols = mw > 820 ? 4 : 3, gw = Math.floor((mw - 56 - (cols - 1) * 22) / cols);
      return tl + topRight(o) + `<div class="sd-grid" style="grid-template-columns:repeat(${cols},${gw}px)">${SLIDES.map((s, i) => `<div class="sd-cell${i === cur ? ' on' : ''}" data-open="${i}">${slide(i, gw)}<div class="lab"><b>${i + 1}</b>${s.t}${cnt[i] ? `<span class="c">${I.chat}${cnt[i]}</span>` : ''}</div></div>`).join('')}</div>`;
    }
    const tw = Math.max(36, Math.min(64, Math.floor((mw - 210 - SLIDES.length * 8) / SLIDES.length))), film = SLIDES.map((s, i) => `<div class="th${i === cur ? ' on' : ''}" data-go="${i}">${slide(i, tw)}${cnt[i] ? `<span class="cm">${cnt[i]}</span>` : ''}</div>`).join('');
    const sw = Math.min(mw - 96, (mh - 64 - 104) * 16 / 9);
    return tl + topRight(o) + `<div class="sd-stage" style="bottom:${92}px;top:${52}px">${slide(cur, Math.round(sw), pinsOn(o, cur))}</div>
      <div class="sd-film"><button class="b" data-step="-1" style="color:var(--muted)">${I.left}</button><span class="pos" style="font-size:13px;font-variant-numeric:tabular-nums;min-width:38px;text-align:center">${cur + 1} <span style="color:var(--faint)">/ ${SLIDES.length}</span></span><button class="b" data-step="1" style="color:var(--muted)">${I.right}</button><span class="div"></span>${film}</div>`;
  }

  /* Direction B: a Board whose artboards are slides, laid out in reading order. */
  function dirB(o, mw, mh) {
    const z = o.zoom, aw = Math.round(196 * z / 0.42), gx = 28 * z / 0.42, gy = 50 * z / 0.42, x0 = 34, y0 = 86;
    const boards = SLIDES.map((s, i) => { const c = i % 4, r = Math.floor(i / 4);
      return `<div class="sd-ab${i === o.cur ? ' on' : ''}" data-go="${i}" style="left:${x0 + c * (aw + gx)}px;top:${y0 + r * (Math.round(aw * 9 / 16) + gy)}px"><div class="nm">${i + 1} · ${s.t}</div>${slide(i, aw, pinsOn(o, i))}</div>`; }).join('');
    return `<div class="sd-isle sd-tl"><button class="b">${I.clock}v3<span style="color:var(--faint)">${I.down}</span></button><span class="div"></span><button class="b">Slides <span class="cnt">8</span><span style="color:var(--faint)">${I.down}</span></button></div>` + topRight(o) +
      `<div class="sd-board">${boards}</div>
      <div class="sd-isle sd-bc"><button class="b hl">${I.pointer}</button><button class="b ic">${I.hand}</button><button class="b ic" data-act="comments">${I.chat}</button></div>
      <div class="sd-isle sd-br"><button class="b ic" data-zoom="-1">${I.minus}</button><span class="pos" style="font-size:13px;min-width:40px;text-align:center">${Math.round(z * 100)}%</span><button class="b ic" data-zoom="1">${I.plus}</button><span class="div"></span><button class="b ic" data-zoom="0">${I.expand}</button></div>`;
  }

  /* Direction C: a Page. Slides stack like a document you scroll; notes sit beside each. */
  function dirC(o, mw, mh) {
    const sw = Math.min(440, mw - 320);
    const items = SLIDES.map((s, i) => `<div class="it" data-go="${i}"><span class="n">${i + 1}</span>${slide(i, sw, pinsOn(o, i))}<div class="nt"><b>Notes</b>${s.notes || '<span style="color:var(--faint)">None</span>'}</div></div>`).join('');
    return `<div class="sd-isle sd-tl"><button class="b">${I.clock}v3<span style="color:var(--faint)">${I.down}</span></button><span class="div"></span><div class="sd-seg"><span class="on">Preview</span><span>Source</span></div></div>` + topRight(o) +
      `<div class="sd-doc"><div class="col">${items}</div></div>`;
  }

  /* Present, drawn inside the window it came from (a board can't go full screen). */
  function presentLayer(o, w, h) {
    const k = Math.min(w / 960, h / 540), sw = Math.round(960 * k);
    return `<div class="sd-pover">${slide(o.cur, sw)}
      ${o.hint ? '<div class="sd-hint">Esc to leave · ← → or space to move · N for notes</div>' : ''}
      ${o.notes ? `<div class="sd-pnotes">${SLIDES[o.cur].notes || '<span style="color:#7d828e">No notes for this slide.</span>'}</div>` : ''}
      <div class="sd-pbar"><button class="b" data-step="-1">${I.left}</button><span class="pos">${o.cur + 1} <i>/ ${SLIDES.length}</i></span><button class="b" data-step="1">${I.right}</button><span class="div"></span><button class="b${o.notes ? ' hl' : ''}" data-act="notes" title="Notes (N)">${I.notes}</button><span class="div"></span><button class="b" data-act="exit" title="Leave (Esc)">${I.exit}</button></div>
      <div class="sd-prog"><i style="width:${((o.cur + 1) / SLIDES.length) * 100}%"></i></div></div>`;
  }

  let active = null;
  function paint(el) {
    const o = el._sd;
    if (o.kind === 'present') return paintPresent(el);
    if (o.kind === 'presenter') return paintPresenter(el);
    const w = o.w, h = o.h;
    const mw = w - 232 - 8 - (o.comments ? 328 : 0), mh = h - 16;
    const body = o.dir === 'b' ? dirB(o, mw, mh) : o.dir === 'c' ? dirC(o, mw, mh) : dirA(o, mw, mh);
    const cls = o.dir === 'b' ? 'dots' : o.dir === 'c' ? 'page' : '';
    const keep = el.querySelector('.sd-doc') ? el.querySelector('.sd-doc').scrollTop : 0;
    el.innerHTML = `<div class="sd-win ${o.theme === 'dark' ? 'dk' : 'lt'}" style="width:${w}px;height:${h}px"><div class="sd-lights"><i></i><i></i><i></i></div>${side(o)}<div class="sd-main ${cls}">${body}</div>${o.comments ? comments(o) : ''}${o.presenting ? presentLayer(o, w, h) : ''}</div>`;
    const doc = el.querySelector('.sd-doc');
    if (doc) { const it = o.scrollIdx != null && doc.querySelector('.it[data-go="' + o.scrollIdx + '"]'); doc.scrollTop = it ? it.offsetTop - 76 : keep; }
    o.scrollIdx = null;
  }
  function paintPresent(el) {
    const o = el._sd;
    el.innerHTML = `<div class="sd-pres" style="width:${o.w}px;height:${o.h}px">${presentLayer(o, o.w, o.h)}</div>`;
  }
  function paintPresenter(el) {
    const o = el._sd, w = o.w, cur = o.cur;
    el.innerHTML = `<div class="sd-pv" style="width:${w}px">
      <div style="grid-row:1/3"><div class="lab">Now · ${cur + 1} of ${SLIDES.length}</div>${slide(cur, w - 340 - 18 - 44)}</div>
      <div><div class="lab">Next</div>${cur + 1 < SLIDES.length ? slide(cur + 1, 340) : '<div style="height:191px;border-radius:6px;background:#1a1c22;display:grid;place-items:center;color:#6d7280">End of deck</div>'}</div>
      <div><div class="lab">Notes</div><div class="nts">${SLIDES[cur].notes || '<span style="color:#6d7280">No notes.</span>'}</div></div>
      <div class="clock" style="grid-column:1/3"><button class="pvb" data-step="-1">${I.left}</button><button class="pvb" data-step="1">${I.right}</button><b style="margin-left:8px">04:12</b><span>elapsed</span><b style="margin-left:auto;font-size:22px;color:#9aa0ab">10:41</b></div></div>`;
  }

  function act(el, t) {
    const o = el._sd, n = SLIDES.length;
    const go = (i) => { o.cur = Math.max(0, Math.min(n - 1, i)); };
    const d = t.dataset;
    if (d.step) go(o.cur + Number(d.step));
    else if (d.go != null) { go(Number(d.go)); if (o.dir === 'c' && !o.presenting) return; }
    else if (d.open != null) { go(Number(d.open)); o.view = 'slide'; }
    else if (d.view) o.view = d.view;
    else if (d.zoom != null) o.zoom = d.zoom === '0' ? 0.42 : Math.max(0.25, Math.min(0.8, o.zoom + Number(d.zoom) * 0.1));
    else if (d.cmt != null) {
      const c = CMTS[Number(d.cmt)];
      o.comments = true; o.active = Number(d.cmt); go(c.i);
      if (o.view === 'grid') o.view = 'slide';
      if (o.dir === 'c') o.scrollIdx = c.i;
    } else if (d.act === 'present') { o.presenting = true; o.notes = false; o.hint = true; setTimeout(() => { if (o.hint) { o.hint = false; paint(el); } }, 2200); }
    else if (d.act === 'exit') { o.presenting = false; o.notes = false; if (o.kind === 'present') o.hint = true; }
    else if (d.act === 'notes') o.notes = !o.notes;
    else if (d.act === 'comments') { o.comments = !o.comments; if (!o.comments) o.active = null; }
    else return;
    paint(el);
  }

  function mount(el, o) {
    el._sd = Object.assign({ w: 1200, h: 760, cur: 2, view: 'slide', zoom: 0.42, comments: false, active: null, presenting: false, notes: false }, o);
    el.addEventListener('click', (e) => {
      active = el;
      const t = e.target.closest('[data-step],[data-go],[data-open],[data-view],[data-zoom],[data-cmt],[data-act]');
      if (t && el.contains(t)) act(el, t);
    });
    el.addEventListener('pointerenter', () => { active = el; });
    paint(el);
  }
  document.addEventListener('keydown', (e) => {
    if (!active || e.metaKey || e.ctrlKey || e.altKey) return;
    const o = active._sd, fake = (d) => { e.preventDefault(); act(active, { dataset: d }); };
    const k = e.key;
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || k === ' ') return fake({ step: '1' });
    if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') return fake({ step: '-1' });
    if (k === 'Home') return fake({ go: '0' });
    if (k === 'End') return fake({ go: String(SLIDES.length - 1) });
    if ((k === 'n' || k === 'N') && (o.presenting || o.kind === 'present')) return fake({ act: 'notes' });
    if ((k === 'p' || k === 'P') && o.kind === 'win' && !o.presenting) return fake({ act: 'present' });
    if (k === 'Escape' && o.presenting) return fake({ act: 'exit' });
  });

  const win = (el, o) => mount(el, Object.assign({ kind: 'win' }, o));
  const present = (el, o) => mount(el, Object.assign({ kind: 'present', w: 1200, h: 675, presenting: true }, o));
  const presenter = (el, o) => mount(el, Object.assign({ kind: 'presenter', w: 1200 }, o));

  window.SD = { win, present, presenter, slide, SLIDES, I };
})();
