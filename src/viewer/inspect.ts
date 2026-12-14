/**
 * Runs inside an exhibit's sandboxed frame when the viewer asks for it
 * (?inspect=1). In comment mode it highlights the element under the pointer
 * and, on click, tells the viewer which element was picked so a comment can
 * be pinned to it. It is idle otherwise, and never reads anything outside the
 * exhibit's own page.
 */
import { REPLAY_STEPS_JS } from '../live-steps.js';

export const INSPECT_JS = String.raw`(() => {
  if (window.top === window || window.__arteffectInspect) return;
  window.__arteffectInspect = true;
  let on = false, wheel = false, overlay = false, play = false, boards = {}, box = null, style = null, last = null, sent = '';
  const post = (m) => window.parent.postMessage(Object.assign({ arteffect: 1 }, m), '*');
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const ours = (el) => el && el.closest && el.closest('[data-arteffect-ui]');

  function ensure() {
    if (box) return;
    box = document.createElement('div');
    box.setAttribute('data-arteffect-ui', '');
    // Not position:fixed. WebKit gives a fixed element in a frame its own compositing
    // layer, and the frame then stops re-rendering at the canvas zoom, so boards went
    // blurry in comment mode. An absolute box is painted with the page instead.
    // (On the canvas the viewer draws the outline itself, at a constant width; see overlay.)
    box.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:2147483647;border:1.5px solid #4f5bd5;background:rgba(79,91,213,.06);border-radius:4px;display:none;box-sizing:border-box;transition:left 90ms ease-out,top 90ms ease-out,width 90ms ease-out,height 90ms ease-out';
    style = document.createElement('style');
    style.setAttribute('data-arteffect-ui', '');
    style.textContent = '*{cursor:crosshair!important}';
  }

  function name(el) {
    if (el === document.body || el === document.documentElement) return 'page';
    let n = el.tagName.toLowerCase();
    if (el.id) n += '#' + el.id;
    else if (typeof el.className === 'string' && el.className.trim()) n += '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.');
    return n;
  }

  function selector(el) {
    if (el === document.body || el === document.documentElement) return 'body';
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.body && parts.length < 8) {
      if (cur.id && document.querySelectorAll('#' + CSS.escape(cur.id)).length === 1) { parts.unshift('#' + CSS.escape(cur.id)); break; }
      // An SVG exhibit sits inline in the page: selectors start at its root svg element.
      if (cur.hasAttribute('data-arteffect-root')) { parts.unshift(cur.tagName.toLowerCase()); cur = null; break; }
      let part = cur.tagName.toLowerCase();
      const sibs = cur.parentElement ? Array.from(cur.parentElement.children).filter((c) => c.tagName === cur.tagName) : [];
      if (sibs.length > 1) part += ':nth-of-type(' + (sibs.indexOf(cur) + 1) + ')';
      parts.unshift(part);
      cur = cur.parentElement;
    }
    if (cur === document.body) parts.unshift('body');
    return parts.join(' > ');
  }

  function snippet(el) {
    if (el === document.body || el === document.documentElement) return '';
    // WebKit can leave an empty style attribute after the stroke test; it isn't in the file.
    const html = (el.outerHTML || '').replace(/ style=""/g, '');
    if (html.length <= 600) return html;
    const open = html.slice(0, html.indexOf('>') + 1);
    return clip(open, 300) + clip(el.innerText || el.textContent, 200) + '…';
  }

  // SVG: shapes inside <defs>, markers, clip paths, masks and patterns are drawn where they
  // are used, so the hit test can return them with the wrong box. Skip them.
  const HIDDEN = ['defs', 'marker', 'clippath', 'mask', 'pattern', 'symbol'];
  function hidden(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentNode) if (HIDDEN.includes(n.tagName.toLowerCase())) return true;
    return false;
  }
  const THIN = ['path', 'line', 'polyline'];
  const area = (el) => { const r = el.getBoundingClientRect(); return r.width * r.height; };
  function at(e) {
    let el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || ours(el)) return null;
    const root = el.closest && el.closest('[data-arteffect-root]');
    if (!root) return el;
    if (hidden(el)) el = root;
    // Thin lines are hard to hit. When the pointer is on the background (the root or a
    // shape nearly as big as it), take the topmost line or outline within 6px instead,
    // testing each against a widened stroke.
    if (el === root || area(el) > area(root) * 0.5) {
      let best = null;
      for (const c of root.querySelectorAll('path, line, polyline, polygon')) {
        if (hidden(c) || typeof c.isPointInStroke !== 'function' || area(c) > area(root) * 0.5) continue;
        const m = c.getScreenCTM();
        if (!m) continue;
        const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
        const scale = Math.hypot(m.a, m.b) || 1;
        const had = c.getAttribute('style');
        c.style.strokeWidth = String(12 / scale);
        const hit = c.isPointInStroke(pt);
        // Put the style back exactly, so the picked element's HTML stays as written.
        if (had === null) { c.removeAttribute('style'); if (c.hasAttribute('style')) c.removeAttribute('style'); }
        else c.setAttribute('style', had);
        if (hit) best = c;
      }
      if (best) return best;
    }
    return el;
  }

  function show(el) {
    last = el;
    if (overlay) return hover(el);
    if (!el) { box.style.display = 'none'; return; }
    const whole = el === document.body || el === document.documentElement;
    let r = whole ? { left: 0, top: 0, width: innerWidth, height: innerHeight } : el.getBoundingClientRect();
    // A straight line has no width or height; pad it so the outline shows. Otherwise sit
    // just outside the element so the line doesn't cover its edges.
    const padX = r.width < 6 ? (6 - r.width) / 2 : 2, padY = r.height < 6 ? (6 - r.height) / 2 : 2;
    r = { left: r.left - padX, top: r.top - padY, width: r.width + padX * 2, height: r.height + padY * 2 };
    // Slide between elements, but appear in place.
    box.style.transitionDuration = box.style.display === 'none' ? '0s' : '';
    box.style.display = 'block';
    // Absolute boxes are placed from the page's origin, wherever it is now scrolled to.
    box.style.left = '0px';
    box.style.top = '0px';
    const o = box.getBoundingClientRect();
    box.style.left = (r.left - o.left) + 'px';
    box.style.top = (r.top - o.top) + 'px';
    box.style.width = r.width + 'px';
    box.style.height = r.height + 'px';
  }

  // On the canvas the viewer draws the outline above the board, in screen pixels, so it
  // stays thin at any zoom. Tell it where the element is (page pixels = board pixels).
  function hover(el) {
    let r = null;
    // The page itself gets no outline: a tint over the whole board is just noise.
    if (el && el !== document.body && el !== document.documentElement) {
      const b = el.getBoundingClientRect();
      r = { x: b.left, y: b.top, w: b.width, h: b.height };
    }
    const key = JSON.stringify(r);
    if (key === sent) return;
    sent = key;
    post({ type: 'hover', r });
  }

  function setMode(next, fwd, over) {
    on = !!next;
    wheel = !!fwd;
    if (overlay && !over) hover(null);
    overlay = !!over;
    ensure();
    if (!on && overlay) hover(null);
    if (on) { if (!overlay) document.documentElement.appendChild(box); else box.remove(); document.head ? document.head.appendChild(style) : document.documentElement.appendChild(style); }
    else { box.remove(); style.remove(); last = null; }
  }

  // Where comments pinned to an element (by an agent, with a selector but no point) belong:
  // a spot just inside the element, as fractions of this page. Pages that build themselves
  // with script get a few seconds to do it.
  function locate(selectors, tries) {
    const at = {}, missing = [];
    for (const sel of selectors) {
      let el = null;
      try { el = document.querySelector(sel); } catch {}
      const r = el && el.getBoundingClientRect();
      if (!r || (!r.width && !r.height)) { missing.push(sel); continue; }
      const w = innerWidth || 1, h = innerHeight || 1;
      at[sel] = { x: Math.max(0, Math.min(1, (r.left + Math.min(r.width / 2, 18)) / w)), y: Math.max(0, Math.min(1, (r.top + Math.min(r.height / 2, 18)) / h)) };
    }
    if (Object.keys(at).length) post({ type: 'located', at });
    if (missing.length && tries > 0) setTimeout(() => locate(missing, tries - 1), 600);
  }

  // On a page (not a Board), the viewer draws comment pins over this frame: it keeps asking
  // where the commented elements are, in fractions of this window, as the page scrolls.
  let tracked = [], tracking = 0, tries = 0, lastTracked = '', watching = 0;
  // While a thread is open beside its element, keep checking where it is: WebKit can deliver a
  // frame's scroll events (and animation frames) late, which left the pin and card trailing.
  function watch(on) {
    clearInterval(watching);
    watching = on ? setInterval(trackNow, 40) : 0;
  }
  function trackNow() {
    tracking = 0;
    const at = {};
    let missing = 0;
    for (const sel of tracked) {
      let el = null;
      try { el = document.querySelector(sel); } catch {}
      const r = el && el.getBoundingClientRect();
      if (!r || (!r.width && !r.height)) { missing++; continue; }
      const w = innerWidth || 1, h = innerHeight || 1;
      at[sel] = { x: r.left / w, y: r.top / h, w: r.width / w, h: r.height / h };
    }
    const key = JSON.stringify(at);
    if (key !== lastTracked) { lastTracked = key; post({ type: 'tracked', at }); }
    // Pages that build themselves with script get a few seconds to do it.
    if (missing && tries-- > 0) setTimeout(track, 600);
  }
  function track() { if (tracked.length && !tracking) tracking = requestAnimationFrame(trackNow); }
  // Scrolling reports right away, not on the next frame: WebKit can hold back animation frames
  // in a frame, which left the pins and the open thread trailing the page by half a second.
  window.addEventListener('scroll', () => { if (tracked.length) { cancelAnimationFrame(tracking); trackNow(); } }, { capture: true, passive: true });
  window.addEventListener('resize', track);
  window.addEventListener('load', track);

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data || e.data.arteffect !== 1) return;
    if (e.data.type === 'track' && Array.isArray(e.data.selectors)) {
      tracked = e.data.selectors.filter((x) => typeof x === 'string').slice(0, 200);
      tries = 5;
      lastTracked = '';
      watch(!!e.data.watch && tracked.length > 0);
      // Opening a thread from the list brings its element into view.
      if (typeof e.data.reveal === 'string') {
        let el = null;
        try { el = document.querySelector(e.data.reveal); } catch {}
        const r = el && el.getBoundingClientRect();
        if (r && (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth)) el.scrollIntoView({ block: 'center', inline: 'nearest' });
      }
      if (!tracked.length) post({ type: 'tracked', at: {} });
      return track();
    }
    if (e.data.type === 'locate' && Array.isArray(e.data.selectors)) {
      const sels = e.data.selectors.filter((x) => typeof x === 'string').slice(0, 200);
      if (document.readyState === 'complete') locate(sels, 5);
      else window.addEventListener('load', () => locate(sels, 5), { once: true });
      return;
    }
    // The viewer cleared this board's outline (the pointer is on another board or the
    // canvas). Forget what was last sent so coming back to the same element shows it again.
    if (e.data.type === 'unhover') { last = null; sent = JSON.stringify(null); if (box) box.style.display = 'none'; return; }
    // A live board's steps: clicks that take its page to where the board opens (a tab, a dialog).
    // Once per page load; a hot reload that keeps the page keeps where the clicks left it.
    if (e.data.type === 'steps' && Array.isArray(e.data.steps)) {
      if (window.__arteffectSteps) return;
      // Only on the board's own page: a click that led to another page doesn't start over there.
      const trim = (x) => String(x || '/').replace(/[?#].*$/, '').replace(/(.)\/$/, '$1');
      if (typeof e.data.path === 'string' && trim(e.data.path) !== trim(location.pathname)) return;
      window.__arteffectSteps = true;
      const steps = e.data.steps.slice(0, 20);
      const run = () => (${REPLAY_STEPS_JS})(steps).then((r) => post(Object.assign({ type: 'steps-done' }, r)), (err) => post({ type: 'steps-done', ok: false, failed: 0, text: String(err && err.message || err) }));
      if (document.readyState === 'complete') run();
      else window.addEventListener('load', run, { once: true });
      return;
    }
    if (e.data.type === 'control' && typeof e.data.id === 'string') return control(e.data.id, e.data.value);
    if (e.data.type === 'mode') { play = !!e.data.play; boards = e.data.boards && typeof e.data.boards === 'object' ? e.data.boards : {}; setMode(e.data.comment, e.data.wheel, e.data.overlay); }
  });

  const block = (e) => { if (!on || ours(e.target)) return; e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick', 'submit', 'contextmenu', 'touchstart']) window.addEventListener(t, block, true);
  window.addEventListener('mousemove', (e) => { if (on) show(at(e)); }, true);
  // Leaving the page clears its outline. mouseout with no element to go to is the
  // reliable signal; a fast move out of a frame can skip mouseleave.
  document.addEventListener('mouseout', (e) => { if (on && !e.relatedTarget) show(null); }, true);
  document.documentElement.addEventListener('mouseleave', () => { if (on) show(null); });
  window.addEventListener('scroll', () => { if (on && last) show(last); }, true);
  window.addEventListener('click', (e) => {
    if (!on || ours(e.target)) return;
    block(e);
    const el = at(e) || document.body;
    show(el);
    post({
      type: 'pick',
      x: e.clientX / innerWidth,
      y: e.clientY / innerHeight,
      element: { selector: selector(el), tag: name(el), text: clip(el === document.body ? '' : el.innerText || el.textContent || el.getAttribute('alt') || el.getAttribute('aria-label'), 200), html: snippet(el) },
    });
  }, true);
  // Prototype links: in the canvas's Interact tool, a link to another board's file (or to
  // #board:<id>) moves the canvas to that board instead of loading it inside this one.
  window.addEventListener('click', (e) => {
    if (!play || on || e.defaultPrevented || e.button !== 0) return;
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const raw = a.getAttribute('href') || '';
    let key = raw.startsWith('#board:') ? raw : '';
    if (!key) {
      // The exhibit's files are served under /a/<id>/<version>/; compare paths inside it.
      const root = location.pathname.split('/').slice(0, 4).join('/') + '/';
      try { const u = new URL(a.href); if (u.origin === location.origin && u.pathname.startsWith(root)) key = decodeURIComponent(u.pathname.slice(root.length)); } catch {}
    }
    const id = boards[key];
    if (!id) return;
    e.preventDefault();
    post({ type: 'goto', board: id });
  });
  window.addEventListener('wheel', (e) => {
    // Comment mode hands every wheel to the canvas; otherwise only pinch/⌘-scroll zooms the
    // canvas, and plain scrolling scrolls the board's own page.
    if (!wheel || (!on && !(e.ctrlKey || e.metaKey))) return;
    e.preventDefault();
    post({ type: 'wheel', dx: e.deltaX, dy: e.deltaY, zoom: e.ctrlKey || e.metaKey, x: e.clientX / innerWidth, y: e.clientY / innerHeight });
  }, { capture: true, passive: false });
  // Backspace outside a text field would go back in the viewer's history (WebKit), changing tabs.
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Backspace' && !(e.target.closest && e.target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'))) e.preventDefault();
  }, true);
  // ⌘1–⌘9 switch the viewer's tabs even while focus is inside the exhibit.
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); post({ type: 'key', key: 'tab' + e.key }); }
  }, true);
  // Esc the board didn't use for itself hands the canvas back (ends Interact or Expand).
  window.addEventListener('keydown', (e) => { if (!on && e.key === 'Escape' && !e.defaultPrevented) post({ type: 'key', key: 'board-escape' }); });
  window.addEventListener('keydown', (e) => {
    if (!on) return;
    const k = e.key.toLowerCase();
    if (k === 'escape' || ((k === 'v' || k === 'c') && !e.metaKey && !e.ctrlKey && !e.altKey)) { e.preventDefault(); post({ type: 'key', key: k }); }
    // ⌘K / Ctrl+K opens the viewer's exhibit search even while focus is inside the exhibit.
    else if (k === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey) { e.preventDefault(); post({ type: 'key', key: 'find' }); }
  }, true);
  // ---- artboard controls (see canvas.json "controls") --------------------------------
  // The viewer draws the controls; pressing one sends {type:"control", id, value} here.
  // Stock ones (replay, pause, theme) work with no code in the board. Custom ones, and a
  // board that wants to handle a stock one itself, go to window.arteffectControls[id], or
  // to handlers added with window.arteffect.on(id, fn).
  const handlers = {};
  window.arteffect = {
    on(id, fn) { if (typeof fn === 'function') handlers[id] = fn; },
    /** Tell the viewer about state the board changed itself, e.g. set('next', { disabled: true }). */
    set(id, s) { post(Object.assign({ type: 'control-state', id: String(id) }, s && typeof s === 'object' ? { value: s.value, disabled: s.disabled } : { value: s })); },
  };
  function handler(id) {
    const own = window.arteffectControls;
    if (own && typeof own[id] === 'function') return own[id].bind(own);
    return handlers[id] || null;
  }
  function call(fn, value) { try { fn(value); } catch (err) { console.error(err); } }
  function control(id, value) {
    const fn = handler(id);
    if (id === 'replay') { if (fn) call(fn); else location.reload(); return; }
    if (id === 'pause') pause(!!value);
    if (id === 'theme') theme(value === 'dark' || value === 'light' ? value : null);
    if (fn) call(fn, value);
  }

  // Pause: every CSS animation and transition, and video and audio. Script-driven animation
  // is the board's own (it gets the "pause" message). Only what we paused is resumed.
  let paused = null, freeze = null;
  function pause(on) {
    if (on && !paused) {
      paused = [];
      for (const a of document.getAnimations ? document.getAnimations() : []) if (a.playState === 'running') { a.pause(); paused.push(a); }
      for (const m of document.querySelectorAll('video, audio')) if (!m.paused) { m.pause(); paused.push(m); }
      freeze = document.createElement('style');
      freeze.setAttribute('data-arteffect-ui', '');
      freeze.textContent = '*,*::before,*::after{animation-play-state:paused!important}';
      (document.head || document.documentElement).appendChild(freeze);
    } else if (!on && paused) {
      freeze.remove();
      for (const a of paused) { try { a.play(); } catch {} }
      paused = null; freeze = null;
    }
  }

  // Theme: flip the board's own prefers-color-scheme rules (and <link media>), and set
  // color-scheme and data-theme on <html> for boards that style by attribute.
  const SCHEME = /\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/gi;
  const original = new Map();
  let want = null;
  const rewrite = (media, to) => (to ? media.replace(SCHEME, (_, s) => (s.toLowerCase() === to ? '(min-width: 0px)' : '(max-width: -1px)')) : media);
  function walk(rules, fn) {
    for (const r of rules) {
      if (r.media && r.cssRules) fn(r);
      if (r.cssRules) walk(r.cssRules, fn);
    }
  }
  function applyTheme() {
    for (const sheet of document.styleSheets) {
      let rules;
      try { rules = sheet.cssRules; } catch { continue; }
      walk(rules, (r) => {
        const was = original.has(r) ? original.get(r) : r.media.mediaText;
        if (!/prefers-color-scheme/i.test(was)) return;
        original.set(r, was);
        r.media.mediaText = rewrite(was, want);
      });
    }
    for (const el of document.querySelectorAll('link[media], source[media], style[media]')) {
      const was = el.hasAttribute('data-arteffect-media') ? el.getAttribute('data-arteffect-media') : el.getAttribute('media');
      if (!/prefers-color-scheme/i.test(was)) continue;
      el.setAttribute('data-arteffect-media', was);
      el.setAttribute('media', rewrite(was, want));
    }
    const root = document.documentElement;
    if (want) { root.style.colorScheme = want; root.setAttribute('data-theme', want); }
    else if (root.hasAttribute('data-theme')) { root.style.colorScheme = ''; root.removeAttribute('data-theme'); }
  }
  function theme(to) {
    if (to === want) return;
    want = to;
    applyTheme();
  }
  // Stylesheets that arrive later (a board that builds itself) are flipped too.
  window.addEventListener('load', () => { if (want) applyTheme(); });

  // Does the page take clicks or typing? Things a person can press or type into, shown on screen.
  // Click handlers added from script can't be seen, so a board that only has those should
  // declare "interactive": true. Unsure means no.
  const TAKES = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [contenteditable=""], [contenteditable="true"], [onclick], [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="switch"], [role="slider"], [role="menuitem"], [role="textbox"]';
  const takesInput = () => {
    try {
      for (const el of document.querySelectorAll(TAKES)) if (!ours(el) && !el.disabled && el.getClientRects().length) return true;
    } catch (e) {}
    return false;
  };
  let said = takesInput();
  const recheck = () => { const now = takesInput(); if (now !== said) { said = now; post({ type: 'interactive', value: now }); } };
  // A page that builds itself (React, a script) may add its buttons after this runs.
  window.addEventListener('load', () => { recheck(); setTimeout(recheck, 600); });
  setTimeout(recheck, 1500);

  post({ type: 'ready', dark: !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches), interactive: said });

  // A running app's own build error overlay (live boards): Vite's, or webpack dev server's.
  // The viewer shows "Build error" on the board's label and offers to ask an agent to fix it.
  let appError = '';
  const errorText = () => {
    try {
      const vite = document.querySelector('vite-error-overlay');
      if (vite) {
        const root = vite.shadowRoot || vite;
        const msg = root.querySelector('.message-body, .message');
        const file = root.querySelector('.file');
        return clip((msg ? msg.textContent : root.textContent) + (file && file.textContent ? ' (' + file.textContent.trim() + ')' : ''), 1500) || 'Build error';
      }
      const wp = document.getElementById('webpack-dev-server-client-overlay');
      if (wp) {
        let t = '';
        try { t = wp.contentDocument ? wp.contentDocument.body.innerText : wp.innerText; } catch (e) {}
        return clip(t, 1500) || 'Build error';
      }
    } catch (e) {}
    return '';
  };
  setInterval(() => { const now = errorText(); if (now !== appError) { appError = now; post({ type: 'app-error', text: now }); } }, 1000);
})();`;
