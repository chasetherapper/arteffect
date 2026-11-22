/* Artboard toolbars design kit: renders a mock of the viewer's canvas with boards whose
   toolbars are declared as data (the same shape proposed for canvas.json), and makes every
   control work, so each direction can be tried for real. */
(function () {
  const I = {
    replay: '<path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9"/><path d="M2.5 2.5v3h3"/>',
    pause: '<path d="M5.5 3.5v9M10.5 3.5v9"/>',
    play: '<path d="M5 3.2v9.6L12.5 8z" fill="currentColor" stroke-linejoin="round"/>',
    moon: '<path d="M13 9.6A5.5 5.5 0 0 1 6.4 3a5.5 5.5 0 1 0 6.6 6.6z"/>',
    sun: '<circle cx="8" cy="8" r="2.8"/><path d="M8 1.5v1.3M8 13.2v1.3M1.5 8h1.3M13.2 8h1.3M3.4 3.4l.9.9M11.7 11.7l.9.9M3.4 12.6l.9-.9M11.7 4.3l.9-.9"/>',
    more: '<circle cx="3.5" cy="8" r=".9" fill="currentColor"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><circle cx="12.5" cy="8" r=".9" fill="currentColor"/>',
    'arrow-right': '<path d="M3 8h10M9 4l4 4-4 4"/>',
    shuffle: '<path d="M2 4.5h2.5c3 0 4 7 7 7H14M2 11.5h2.5c1.2 0 2-1 2.7-2.3M9 6.8c.7-1.3 1.5-2.3 2.5-2.3H14"/><path d="M12 2.5l2 2-2 2M12 9.5l2 2-2 2"/>',
    grid: '<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/>',
    eye: '<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/>',
    layers: '<path d="M8 2l6 3.2-6 3.2-6-3.2z"/><path d="M2 8.2l6 3.2 6-3.2"/>',
    maximize: '<path d="M10 2.5h3.5V6M6 13.5H2.5V10M13.5 2.5 9.5 6.5M2.5 13.5l4-4"/>',
    check: '<path d="M3 8.5l3 3 7-7"/>',
    reset: '<path d="M3 3v4h4"/><path d="M3.3 7A5 5 0 1 1 4 10.5"/>',
  };
  const icon = (n) => '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + (I[n] || '') + '</svg>';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const STOCK = {
    replay: { id: 'replay', label: 'Replay', icon: 'replay', kind: 'button' },
    pause: { id: 'pause', label: 'Pause', icon: 'pause', kind: 'toggle' },
    theme: { id: 'theme', label: 'Dark', icon: 'moon', kind: 'toggle' },
  };
  const norm = (c) => (typeof c === 'string' ? Object.assign({}, STOCK[c]) : Object.assign({ kind: c.options ? 'choice' : 'button' }, c));

  // ---- board contents: the agent's own HTML, with no controls baked in ----
  const CONTENT = {
    onboard(s) {
      const rows = ['Create your workspace', 'Invite your team', 'Connect a repo', 'Ship your first exhibit'];
      return '<div class="pulse"></div><h4>Welcome to Loop</h4><div class="sub">Four steps and you are in.</div>' +
        rows.map((r, i) => '<div class="row' + (i < 2 ? ' done' : '') + '" style="animation-delay:' + (180 + i * 160) + 'ms"><i></i>' + r + '</div>').join('') +
        '<div class="bar"><b></b></div><div class="sub" style="margin:0">2 of 4 done</div>';
    },
    checkout(s) {
      const yearly = (s.choice && s.choice.billing) === 'Yearly';
      const step = s.step || 0;
      const titles = ['Pick a plan', 'Your details', 'Pay'];
      return '<div class="steps">' + titles.map((t, i) => '<span class="' + (i <= step ? 'on' : '') + '"></span>').join('') + '</div>' +
        '<h4>' + titles[step] + '</h4><div class="sub">Step ' + (step + 1) + ' of 3</div>' +
        '<div class="plan"><div style="font-weight:600">Team</div><div class="price">$' + (yearly ? '16' : '20') + '<small> / seat / mo' + (yearly ? ', billed yearly' : '') + '</small></div>' +
        '<div class="sub" style="margin:6px 0 0">Unlimited exhibits, history and review.</div><div class="cta">' + (step < 2 ? 'Continue' : 'Pay now') + '</div></div>';
    },
    chart(s) {
      let seed = s.seed || 7;
      const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
      const bars = Array.from({ length: 9 }, (_, i) => 30 + Math.round(rnd() * 110));
      return '<h4>Weekly reviews</h4><div class="sub">Exhibits reviewed per week</div><div class="chart">' +
        bars.map((h, i) => '<span style="height:' + h + 'px;animation-delay:' + i * 60 + 'ms"></span>').join('') +
        '</div><div class="legend"><span>● Approved</span><span>● Changes asked</span></div>';
    },
  };
  // What each demo board does when one of its own (custom) controls is pressed. In the real
  // thing this is the artboard's handler for the "control" message.
  const HANDLERS = {
    next: (s) => { s.step = ((s.step || 0) + 1) % 3; },
    shuffle: (s) => { s.seed = (s.seed || 7) + 13; },
  };

  function ctlHtml(c, s, dir) {
    if (c.kind === 'choice') {
      const val = (s.choice && s.choice[c.id]) || c.options[0];
      return '<span class="seg' + (val !== c.options[0] ? ' moved' : '') + '" role="group" aria-label="' + esc(c.label) + '">' +
        c.options.map((o) => '<button data-c="' + esc(c.id) + '" data-v="' + esc(o) + '" aria-pressed="' + (o === val) + '">' + esc(o) + '</button>').join('') + '</span>';
    }
    let ic = c.icon, label = c.label, on = false;
    if (c.id === 'pause') { on = !!s.paused; ic = s.paused ? 'play' : 'pause'; label = s.paused ? 'Play' : 'Pause'; }
    if (c.id === 'theme') { on = !!s.dark; ic = s.dark ? 'sun' : 'moon'; label = s.dark ? 'Light' : 'Dark'; }
    if (c.kind === 'toggle' && c.id !== 'pause' && c.id !== 'theme') on = !!(s.toggles && s.toggles[c.id]);
    const withText = dir === 'c' || !ic;
    return '<button class="tb' + (on ? ' on' : '') + (withText ? ' txt' : '') + '" data-c="' + esc(c.id) + '"' + (withText ? '' : ' data-tip="' + esc(label) + '"') + ' aria-label="' + esc(label) + '"' + (c.kind === 'toggle' ? ' aria-pressed="' + on + '"' : '') + '>' +
      (ic ? icon(ic) : '') + (withText ? '<span>' + esc(label) + '</span>' : '') + '</button>';
  }

  function barHtml(b, dir) {
    const ctls = (b.controls || []).map(norm);
    const max = dir === 'c' ? 4 : 5;
    // A board too small on screen to hold its controls folds them all into More.
    const cut = b.collapse ? 0 : ctls.length > max ? max - 1 : ctls.length;
    const shown = ctls.slice(0, cut);
    const rest = ctls.slice(cut);
    // Stock controls first, then the agent's own, with a hairline between them.
    let html = '', prevStock = null;
    for (const c of shown) {
      const stock = !!STOCK[c.id];
      if (prevStock === true && !stock) html += '<span class="tsep"></span>';
      prevStock = stock;
      html += ctlHtml(c, b.state, dir);
    }
    if (rest.length) {
      html += '<span style="position:relative"><button class="tb" data-more aria-label="More" data-tip="More">' + icon('more') + '</button><div class="menu">' +
        rest.map((c) => c.kind === 'choice' ? '<hr>' + c.options.map((o) => '<button data-c="' + esc(c.id) + '" data-v="' + esc(o) + '">' + (o === ((b.state.choice || {})[c.id] || c.options[0]) ? icon('check') : '<svg viewBox="0 0 16 16"></svg>') + esc(o) + '</button>').join('') : '<button data-c="' + esc(c.id) + '">' + icon(c.id === 'pause' && b.state.paused ? 'play' : c.id === 'theme' && b.state.dark ? 'sun' : c.icon || 'layers') + esc(c.id === 'pause' && b.state.paused ? 'Play' : c.id === 'theme' && b.state.dark ? 'Light' : c.label) + '</button>').join('') + '</div></span>';
    }
    return '<div class="tbar">' + html + '</div>';
  }

  function paintBoard(node, b, dir) {
    const s = b.state;
    const head = node.querySelector('.mhead');
    const bar = barHtml(b, dir);
    if (dir === 'c') head.innerHTML = '<div class="strip"><span class="mlabel">' + esc(b.name) + '</span><span class="spacer"></span>' + bar + '</div>';
    else head.innerHTML = '<span class="mlabel">' + esc(b.name) + '</span><span class="spacer"></span>' + (dir === 'a' ? bar : '');
    const isle = node.querySelector('.isle');
    if (isle) isle.innerHTML = dir === 'b' && (b.controls || []).length ? bar.replace('<div class="tbar">', '').replace(/<\/div>$/, '') : '';
    if (isle && !(b.controls || []).length) isle.style.display = 'none';
    const ac = node.querySelector('.ac');
    ac.classList.toggle('dark', !!s.dark);
    ac.classList.toggle('paused', !!s.paused);
  }

  function paintContent(node, b) {
    const ac = node.querySelector('.ac');
    ac.innerHTML = CONTENT[b.content](b.state);
  }

  function canvas(el, opts) {
    const dir = opts.dir || 'a';
    el.className = 'cvs dir-' + dir + ' ' + (opts.theme || 'lt');
    el.style.width = opts.w + 'px';
    el.style.height = opts.h + 'px';
    el.innerHTML = '<div class="dots"></div>';
    for (const b of opts.boards) {
      b.state = Object.assign({ paused: false, dark: false, step: 0, choice: {}, toggles: {} }, b.state || {});
      const node = document.createElement('div');
      node.className = 'mab' + (b.sel ? ' sel' : '') + (b.force ? ' force' : '');
      node.style.cssText = 'left:' + b.x + 'px;top:' + b.y + 'px;width:' + b.w + 'px;height:' + b.h + 'px';
      node.innerHTML = '<div class="mhead"></div><div class="mab-body"><div class="ac"></div></div>' + (dir === 'b' ? '<div class="isle"></div>' : '');
      el.appendChild(node);
      paintContent(node, b);
      paintBoard(node, b, dir);
      if (b.tip) setTimeout(() => { const t = node.querySelector('[data-c="' + b.tip + '"]'); if (t) t.classList.add('show-tip'); }, 0);
      if (b.menu) setTimeout(() => { const m = node.querySelector('.menu'); if (m) m.classList.add('open'); }, 0);
      node.addEventListener('click', (e) => {
        const more = e.target.closest('[data-more]');
        if (more) { more.nextElementSibling.classList.toggle('open'); return; }
        const t = e.target.closest('[data-c]');
        if (!t) return;
        const id = t.dataset.c, s = b.state;
        const c = (b.controls || []).map(norm).find((x) => x.id === id) || {};
        if (id === 'replay') { s.paused = false; s.step = 0; paintContent(node, b); }
        else if (id === 'pause') s.paused = !s.paused;
        else if (id === 'theme') s.dark = !s.dark;
        else if (c.kind === 'choice') { s.choice[id] = t.dataset.v; paintContent(node, b); }
        else if (c.kind === 'toggle') { s.toggles[id] = !s.toggles[id]; }
        else if (HANDLERS[id]) { HANDLERS[id](s); paintContent(node, b); }
        paintBoard(node, b, dir);
      });
    }
    return el;
  }

  // The three demo boards used on every page, with the controls an agent would declare.
  function demo(x0, y0, w, h, gap, extra) {
    const e = extra || {};
    return [
      Object.assign({ name: 'Onboarding, animated', content: 'onboard', controls: ['replay', 'pause', 'theme'], x: x0, y: y0, w, h }, e.a),
      Object.assign({ name: 'Checkout flow', content: 'checkout', controls: ['replay', 'theme', { id: 'next', label: 'Next step', icon: 'arrow-right' }, { id: 'billing', label: 'Billing', options: ['Monthly', 'Yearly'] }], x: x0 + w + gap, y: y0, w, h }, e.b),
      Object.assign({ name: 'Weekly reviews chart', content: 'chart', controls: ['replay', 'theme', { id: 'shuffle', label: 'Shuffle data', icon: 'shuffle' }], x: x0 + 2 * (w + gap), y: y0, w, h }, e.c),
    ];
  }

  window.TB = { canvas, demo, icon };
})();
