/* A small stand-in for the viewer's canvas, so each artboard in this exhibit can play the
   interaction: artboards, placeholders, pins, the comment popover, an agent cursor and a
   person's cursor. Everything lives in world coordinates and is counter-scaled with --inv,
   like the real canvas (src/viewer/app.ts). */
(function () {
  const root = document.documentElement;
  try {
    const t = new URLSearchParams(location.search).get('theme') || localStorage.getItem('aab.theme');
    if (t) root.dataset.theme = t;
    else if (matchMedia('(prefers-color-scheme: dark)').matches) root.dataset.theme = 'dark';
  } catch { /* storage can be blocked in a sandboxed frame */ }

  const AGENTS = {
    'claude-code': { name: 'Claude Code', color: '#D97757' },
    codex: { name: 'Codex', color: '#5b5fe6' },
    cursor: { name: 'Cursor', color: '#3a3a38' },
    opencode: { name: 'OpenCode', color: '#6b6b66' },
  };
  const logo = (k) => (window.LOGOS && window.LOGOS[k]) || '';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const STOP = Symbol('stop');
  function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ARROW = (c) => '<svg class="arrow" viewBox="0 0 20 20"><path d="M3 2.5 16.5 9.2 10.3 10.6 7.4 16.6Z" fill="' + c + '" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const PERSON = '<svg class="ptr" viewBox="0 0 18 18"><path d="M2.5 1.5v13.2l3.4-3.2 2.3 5 2.2-1-2.3-4.9h4.7Z" fill="#111" stroke="#fff" stroke-width="1.3" stroke-linejoin="round"/></svg>' +
    '<svg class="cmt" viewBox="0 0 18 18"><path d="M2 16V8a6 6 0 1 1 6 6H2Z" fill="#4f5bd5" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/><path d="M6 8h4M8 6v4" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/></svg>';
  const SPARK = '<svg viewBox="0 0 10 10"><path d="M5 0 6 4 10 5 6 6 5 10 4 6 0 5 4 4Z" fill="currentColor"/></svg>';
  const SEND = '<svg width="14" height="14" viewBox="0 0 16 16"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /* ---- timeline ---------------------------------------------------------- */
  class Clock {
    constructor() { this.gen = 0; this.ff = false; this.paused = false; }
    wait(ms) {
      const g = this.gen;
      if (this.ff) return Promise.resolve().then(() => { if (g !== this.gen) throw STOP; });
      return new Promise((res, rej) => {
        let left = ms, last = performance.now();
        const tick = () => {
          if (g !== this.gen) return rej(STOP);
          const now = performance.now();
          if (!this.paused && !document.hidden) left -= now - last;
          last = now;
          if (left <= 0) res(); else setTimeout(tick, Math.min(left, 100));
        };
        setTimeout(tick, Math.min(ms, 100));
      });
    }
    stop() { this.gen++; }
  }

  /* ---- canvas ------------------------------------------------------------ */
  class Canvas {
    constructor(host, opts = {}) {
      this.host = host; host.classList.add('mc');
      if (opts.dots) host.classList.add('dots');
      this.clock = opts.clock || new Clock();
      this.world = el('div', 'mc-world'); host.append(this.world);
      this.boards = new Map(); this.cam = { x: 0, y: 0, z: 1 };
      this.pad = opts.pad || { top: 72, right: 40, bottom: 88, left: 40 };
      this.agentCursors = new Map();
    }
    wait(ms) { return this.clock.wait(ms); }
    get w() { return this.host.clientWidth; }
    get h() { return this.host.clientHeight; }
    view(x, y, z, ms = 0) {
      this.cam = { x, y, z };
      const t = ms && !this.clock.ff ? ms : 0;
      this.world.style.transition = t ? 'transform ' + t + 'ms var(--move)' : 'none';
      this.host.style.transition = t ? '--inv ' + t + 'ms var(--move)' : 'none';
      this.world.style.transform = 'translate(' + (-x * z) + 'px,' + (-y * z) + 'px) scale(' + z + ')';
      this.host.style.setProperty('--inv', String(1 / z));
      return t ? this.wait(t) : Promise.resolve();
    }
    /** Frames a world rect inside the canvas, keeping room for the islands. */
    fit(r, ms = 0, maxZ = 1) {
      const p = this.pad, aw = this.w - p.left - p.right, ah = this.h - p.top - p.bottom;
      const z = Math.min(maxZ, aw / r.w, ah / r.h);
      const x = r.x - (p.left + (aw - r.w * z) / 2) / z, y = r.y - (p.top + (ah - r.h * z) / 2) / z;
      return this.view(x, y, z, ms);
    }
    toScreen(x, y) { return { x: (x - this.cam.x) * this.cam.z, y: (y - this.cam.y) * this.cam.z }; }
    toWorld(sx, sy) { return { x: sx / this.cam.z + this.cam.x, y: sy / this.cam.z + this.cam.y }; }

    board(o) { const b = new Board(this, o); this.boards.set(o.id, b); return b; }
    pin(x, y, n) { return new Pin(this, x, y, n); }
    agent(key) { const c = new AgentCursor(this, key); this.agentCursors.set(key, c); return c; }
    person() { return new PersonCursor(this); }
    ghost() { const g = el('div', 'ghost', '<div class="ghost-label"><span></span></div><div class="ghost-body"><div class="ghost-loom" aria-hidden="true"><i class="loom-orb o1"></i><i class="loom-orb o2"></i><i class="loom-orb o3"></i></div></div>'); this.world.append(g); return g; }
    toast(html) {
      const t = el('div', 'mc-toast', html); this.host.append(t);
      return { el: t, out: () => { t.classList.add('out'); setTimeout(() => t.remove(), 240); } };
    }
    clear() { this.world.innerHTML = ''; this.boards.clear(); this.agentCursors.clear(); this.host.querySelectorAll('.mc-toast').forEach((t) => t.remove()); }
    /** Fast-forwards a script to a named phase and stops there (for frozen snapshots). */
    async snapshot(script, phase) {
      this.clear(); this.clock.ff = true; this.host.classList.add('ff'); this.stopAt = phase;
      try { await script(this); } catch (e) { if (e !== STOP) console.error(e); }
    }
    async phase(name) {
      if (this.onPhase) this.onPhase(name);
      if (this.stopAt && this.stopAt === name) { this.clock.stop(); throw STOP; }
      if (this.resumeAt && this.resumeAt === name) {
        this.resumeAt = null; this.clock.ff = false;
        // Elements made while fast-forwarding must not play their entrance now.
        this.host.querySelectorAll('.mab').forEach((b) => { b.classList.remove('enter', 'pop'); b.querySelector('.scr').style.animation = 'none'; });
        this.host.querySelectorAll('.ring').forEach((r) => r.remove());
        this.host.querySelectorAll('.msg,.mpin,.mpop,.mc-toast').forEach((e) => { e.style.animation = 'none'; });
        void this.host.offsetWidth; this.host.classList.remove('ff');
      }
    }
    /** Plays a script on a loop; with from, the first run fast-forwards to that phase. */
    play(script, o = {}) {
      this.clock.stop(); this.stopAt = null;
      const hold = o.hold != null ? o.hold : 2600;
      let from = o.from;
      const g = this.clock.gen;
      const run = async () => {
        while (g === this.clock.gen) {
          this.clear();
          this.resumeAt = from || null; this.clock.ff = !!from; this.host.classList.toggle('ff', !!from); from = null;
          try { await script(this); await this.wait(hold); } catch (e) { if (e !== STOP) console.error(e); return; }
        }
      };
      run();
    }
  }

  class Board {
    constructor(cv, o) {
      this.cv = cv; this.o = Object.assign({}, o);
      const n = this.el = el('div', 'mab');
      n.innerHTML = '<div class="mab-label"><span class="nm"></span></div><div class="mab-body"><div class="scr"></div><div class="loom" aria-hidden="true"><i class="loom-orb o1"></i><i class="loom-orb o2"></i><i class="loom-orb o3"></i></div></div>';
      this.label = n.querySelector('.mab-label'); this.body = n.querySelector('.mab-body'); this.scr = n.querySelector('.scr');
      this.label.querySelector('.nm').textContent = o.name;
      this.place(o);
      if (o.owner) this.owner(o.owner);
      cv.world.prepend(n);
      if (o.html != null) this.scr.innerHTML = o.html;
      if (o.state) this.set(o.state, o);
    }
    place(r) { Object.assign(this.o, r); const s = this.el.style; s.left = this.o.x + 'px'; s.top = this.o.y + 'px'; s.width = this.o.w + 'px'; s.height = this.o.h + 'px'; }
    owner(key) {
      let w = this.label.querySelector('.who');
      if (!w) { w = el('span', 'who'); this.label.prepend(w); }
      w.innerHTML = logo(key);
    }
    rename(name) { this.label.querySelector('.nm').textContent = name; }
    tag(text) { let t = this.label.querySelector('.tag'); if (!t) { t = el('span', 'tag'); this.label.append(t); } t.textContent = text; }
    set(state, o = {}) {
      const c = this.el.classList;
      c.remove('plan', 'ph', 'ready', 'failed', 'enter', 'pop', 'stall');
      this.body.querySelectorAll('.fail,.spark,.ring').forEach((x) => x.remove());
      if (state === 'plan') c.add('plan');
      if (state === 'ph') {
        c.add('ph', 'enter');
        this.el.style.setProperty('--stagger', (o.stagger || 0) + 'ms');
        this.el.style.setProperty('--phase', (o.phase != null ? o.phase : (o.stagger || 0) * 2.2) + 'ms');
        this.scr.innerHTML = '';
        for (let i = 0; i < 3; i++) {
          const s = el('i', 'spark', SPARK);
          s.style.left = (14 + ((i * 37 + (o.seed || 0) * 23) % 72)) + '%';
          s.style.top = (18 + ((i * 29 + (o.seed || 0) * 41) % 64)) + '%';
          s.style.animationDelay = (i * 1070 + (o.seed || 0) * 310) + 'ms';
          this.body.append(s);
        }
      }
      if (state === 'ready') {
        if (o.html != null) this.scr.innerHTML = o.html;
        c.add('ready');
        if (o.pop !== false) { c.add('pop'); this.body.append(el('i', 'ring')); }
        this.label.querySelector('.tag')?.remove();
      }
      if (state === 'failed') {
        c.add('failed');
        this.scr.innerHTML = '';
        const f = el('div', 'fail', '<b>' + (o.title || 'Couldn’t draft this one') + '</b><span>' + (o.why || '') + '</span><div class="row"><button class="btn">Retry</button><button class="btn q">Remove</button></div>');
        this.body.append(f);
        this.tag(o.tag || 'Failed');
      }
      this.state = state;
    }
    stall(on) { this.el.classList.toggle('stall', on); }
    gone() { this.el.classList.add('gone'); setTimeout(() => this.el.remove(), 260); this.cv.boards.delete(this.o.id); }
    get center() { return { x: this.o.x + this.o.w / 2, y: this.o.y + this.o.h / 2 }; }
  }

  class Pin {
    constructor(cv, x, y, n) {
      this.cv = cv;
      this.el = el('div', 'mpinw'); this.el.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      this.in = el('div', 'in'); this.el.append(this.in);
      this.pin = el('div', 'mpin', String(n || 1)); this.in.append(this.pin);
      cv.world.append(this.el); this.x = x; this.y = y;
    }
    status(s) { this.pin.className = 'mpin' + (s ? ' ' + s : ''); }
    open() {
      if (this.pop) return this.pop;
      const p = this.pop = el('div', 'mpop');
      p.innerHTML = '<div class="thread"></div><div class="prog"></div>';
      this.thread = p.querySelector('.thread'); this.prog = p.querySelector('.prog');
      this.in.append(p); return p;
    }
    close() { if (!this.pop) return; const p = this.pop; p.classList.add('out'); this.pop = null; setTimeout(() => p.remove(), 180); }
    compose(o = {}) {
      this.open();
      const c = el('div', 'compose');
      c.innerHTML = (o.near ? '<div class="ctx"><span class="chip near">' + o.near + '</span></div>' : '') +
        '<div style="position:relative"><div class="ta caret" data-ph="' + (o.ph || 'Ask for new artboards, or leave a note') + '"></div><button class="send">' + SEND + '</button></div>' +
        (o.sug ? '<div class="ctx">' + o.sug.map((s) => '<button class="chip sug">' + s + '</button>').join('') + '</div>' : '');
      this.pop.append(c); this.composer = c;
      return c;
    }
    async type(text, cps = 26) {
      const ta = this.composer.querySelector('.ta'), send = this.composer.querySelector('.send');
      for (let i = 1; i <= text.length; i++) {
        ta.textContent = text.slice(0, i); send.classList.add('on');
        await this.cv.wait(1000 / cps * (text[i - 1] === ' ' ? 1.6 : 1) * (0.7 + ((i * 7) % 6) / 10));
      }
    }
    async send(author = 'C') {
      const ta = this.composer.querySelector('.ta'), b = this.composer.querySelector('.send');
      b.classList.add('press'); await this.cv.wait(120);
      const text = ta.textContent; this.composer.remove(); this.composer = null;
      this.say('person', text, author);
    }
    say(who, text, a) {
      this.open();
      const m = el('div', 'msg');
      const av = who === 'person' ? '<span class="av">' + (a || 'C') + '</span>' : '<span class="av ag">' + logo(who) + '</span>';
      const nm = who === 'person' ? 'Chase' : AGENTS[who].name;
      m.innerHTML = av + '<div class="bd"><div class="mh"><b>' + nm + '</b><span>now</span></div><p></p></div>';
      m.querySelector('p').textContent = text;
      this.thread.append(m);
    }
    progress(kind, html, stop) {
      this.open();
      this.prog.className = 'prog ' + (kind || '');
      this.prog.innerHTML = kind ? '<i></i><span class="' + (kind === 'working' ? 'st' : '') + '">' + html + '</span>' + (stop ? '<button class="x">Stop</button>' : '') : '';
    }
  }

  class AgentCursor {
    constructor(cv, key) {
      this.cv = cv; this.key = key; const a = AGENTS[key];
      const n = this.el = el('div', 'mcur gone');
      n.innerHTML = '<div class="in"><div class="bob">' + ARROW(a.color) + '<div class="pill"><span class="lg">' + logo(key) + '</span><b>' + a.name + '</b><span class="st"></span><button class="stop">Stop</button></div></div></div>';
      this.pill = n.querySelector('.pill'); this.st = n.querySelector('.st');
      cv.world.append(n); this.x = 0; this.y = 0;
    }
    jump(x, y) { this.el.style.transition = 'none'; this.at(x, y); void this.el.offsetWidth; this.el.style.transition = ''; }
    at(x, y) { this.x = x; this.y = y; this.el.style.transform = 'translate(' + x + 'px,' + y + 'px)'; }
    /** Glides there. Time grows with on-screen distance: 200ms + 0.45ms per px, between 380 and 950ms. */
    move(x, y, ms) {
      const d = Math.hypot(x - this.x, y - this.y) * this.cv.cam.z;
      const t = ms || clamp(200 + d * 0.45, 380, 950);
      this.el.style.transition = 'transform ' + t + 'ms var(--move), opacity 360ms var(--fade)';
      this.at(x, y);
      return this.cv.wait(t);
    }
    /** Comes in from just outside the nearest edge of the view. */
    async enter(x, y, status) {
      const cv = this.cv, s = cv.toScreen(x, y);
      const fromRight = s.x > cv.w / 2;
      const start = cv.toWorld(fromRight ? cv.w + 40 : -40, clamp(s.y - 60, 20, cv.h - 40));
      this.jump(start.x, start.y);
      if (status) this.say(status, true);
      this.el.classList.remove('gone');
      await this.move(x, y, 760);
    }
    say(text, now) {
      if (this.st.textContent === text) return;
      const p = this.pill;
      const set = (animate) => {
        const cur = p.offsetWidth;
        this.st.textContent = text;
        p.style.transition = 'none'; p.style.width = 'auto';
        const w = p.offsetWidth;
        if (animate) { p.style.width = cur + 'px'; void p.offsetWidth; }
        p.style.transition = ''; p.style.width = w + 'px';
        this.st.classList.remove('swap');
      };
      if (now || this.cv.clock.ff) { set(false); return; }
      this.st.classList.add('swap');
      setTimeout(() => set(true), 140);
    }
    async tap() { this.el.classList.add('tap'); await this.cv.wait(160); this.el.classList.remove('tap'); }
    idle(on) { this.el.classList.toggle('idle', on); }
    hover(on) { this.el.classList.toggle('hover', on); this.say(this.st.textContent, true); }
    async leave() {
      this.el.style.transition = 'transform 520ms var(--fade), opacity 420ms var(--fade)';
      this.at(this.x + 24 / this.cv.cam.z, this.y + 10 / this.cv.cam.z);
      this.el.classList.add('gone');
      await this.cv.wait(520);
    }
  }

  class PersonCursor {
    constructor(cv) {
      this.cv = cv; const n = this.el = el('div', 'hcur');
      n.innerHTML = '<div class="in">' + PERSON + '</div>';
      cv.world.append(n); this.x = 0; this.y = 0;
    }
    jump(x, y) { this.el.style.transition = 'none'; this.at(x, y); void this.el.offsetWidth; this.el.style.transition = ''; }
    at(x, y) { this.x = x; this.y = y; this.el.style.transform = 'translate(' + x + 'px,' + y + 'px)'; }
    move(x, y, ms) {
      const d = Math.hypot(x - this.x, y - this.y) * this.cv.cam.z;
      const t = ms || clamp(260 + d * 0.5, 420, 1000);
      this.el.style.transition = 'transform ' + t + 'ms cubic-bezier(.45,.05,.25,1), opacity 300ms';
      this.at(x, y); return this.cv.wait(t);
    }
    mode(m) { this.el.classList.toggle('comment', m === 'comment'); }
    async click() {
      this.el.classList.add('tap');
      const r = el('i', 'rip'); this.el.querySelector('.in').append(r);
      await this.cv.wait(110); this.el.classList.remove('tap');
      setTimeout(() => r.remove(), 450);
    }
    hide(on) { this.el.style.opacity = on ? '0' : '1'; }
  }

  /* ---- the thing being varied: pricing cards ----------------------------- */
  const VARIANTS = [
    { cls: '', c: '#4f5bd5' },
    { cls: 'left', c: '#0f766e', badge: 'Most popular' },
    { cls: 'dark', c: '#a78bfa' },
    { cls: 'outline', c: '#e11d48' },
    { cls: 'band', c: '#4f46e5' },
    { cls: '', c: '#0284c7', toggle: true },
    { cls: 'serif', c: '#1f1f1e' },
    { cls: 'two', c: '#ea580c' },
    { cls: 'min', c: '#16a34a' },
    { cls: 'dark', c: '#f59e0b', badge: 'Save 20%' },
  ];
  function card(i, x, y, opts = {}) {
    const v = VARIANTS[i % VARIANTS.length];
    const plan = '<div class="pl">Pro' + (v.badge ? '<span class="badge">' + v.badge + '</span>' : '') + '</div>';
    const price = '<div class="pr">$24<small> / month</small></div>';
    const feats = v.cls === 'min' ? '' : '<ul><li>Unlimited exhibits</li><li>Shared history</li><li>Agent wake</li>' + (v.cls === 'two' ? '' : '<li>Priority support</li>') + '</ul>';
    const tog = v.toggle ? '<div class="tog"><span>Monthly</span><span class="on">Yearly</span></div>' : '';
    const cta = '<div class="cta">Start free trial</div>';
    const vn = opts.n ? '<span class="vn">' + opts.n + '</span>' : '';
    let inner;
    if (v.cls === 'band') inner = '<div class="hd">' + plan + price + '</div>' + feats + cta;
    else if (v.cls === 'two') inner = '<div class="top">' + plan + price + '</div><div class="rest">' + feats + cta + '</div>';
    else inner = tog + plan + price + feats + cta;
    const sc = opts.scale ? 'transform:scale(' + opts.scale + ');transform-origin:0 0;' : '';
    return '<div class="pc ' + v.cls + '" style="--c:' + v.c + ';left:' + x + 'px;top:' + y + 'px;' + sc + '">' + vn + inner + '</div>';
  }
  /** An artboard holding two variations side by side (560 × 360). */
  const pair = (i) => card(i * 2, 28, 30, { n: String(i * 2 + 1) }) + card(i * 2 + 1, 292, 30, { n: String(i * 2 + 2) });
  const source = () => card(0, 60, 70);
  const wire = (c) => '<div class="wire" style="--c:' + c + '"><i class="h"></i><i class="b"></i><i></i><i class="s"></i><i></i><i class="s"></i><i class="btn"></i></div>';

  /** Five frames for "5 artboards" in a 3 + 2 grid starting at (x, y). */
  function grid(n, x, y, w, h, cols = 3, gap = 64) {
    const out = [];
    for (let i = 0; i < n; i++) out.push({ x: x + (i % cols) * (w + gap), y: y + Math.floor(i / cols) * (h + gap), w, h });
    return out;
  }

  /* ---- small helpers for boards ----------------------------------------- */
  function themeToggle(btn) {
    btn.addEventListener('click', () => {
      const d = root.dataset.theme === 'dark' ? 'light' : 'dark';
      root.dataset.theme = d;
      try { localStorage.setItem('aab.theme', d); } catch {}
    });
  }
  const ICON = {
    replay: '<svg viewBox="0 0 16 16"><path d="M3 8a5 5 0 1 0 1.6-3.7M3 2.5v2.8h2.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    pause: '<svg viewBox="0 0 16 16"><path d="M5.5 3.5v9M10.5 3.5v9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    play: '<svg viewBox="0 0 16 16"><path d="M5 3.2v9.6L12.5 8Z" fill="currentColor"/></svg>',
    theme: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 2.8a5.2 5.2 0 0 1 0 10.4Z" fill="currentColor"/></svg>',
    pointer: '<svg viewBox="0 0 18 18"><path d="M4 2.8v11.4l3-2.9 2 4.5 2-.9-2-4.4h4.2Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    comment: '<svg viewBox="0 0 18 18"><path d="M3 15V8.5a6 6 0 1 1 6 6H3Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    hand: '<svg viewBox="0 0 18 18"><path d="M6 9V4.5a1.2 1.2 0 0 1 2.4 0V8m0-4.6V3a1.2 1.2 0 0 1 2.4 0v5m0-3.5a1.2 1.2 0 0 1 2.4 0V11a5 5 0 0 1-5 5h-.4a5 5 0 0 1-4-2L2.4 11a1.2 1.2 0 0 1 1.9-1.5L6 11" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  window.AAB = { Canvas, Clock, AGENTS, logo, card, pair, source, wire, grid, themeToggle, ICON, STOP, reduce, el, clamp };
})();
