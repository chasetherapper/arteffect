/**
 * Runs inside an exhibit's sandboxed frame when the viewer asks for it
 * (?inspect=1). In comment mode it highlights the element under the pointer
 * and, on click, tells the viewer which element was picked so a comment can
 * be pinned to it. It is idle otherwise, and never reads anything outside the
 * exhibit's own page.
 */
export const INSPECT_JS = String.raw`(() => {
  if (window.top === window || window.__arteffectInspect) return;
  window.__arteffectInspect = true;
  let on = false, wheel = false, box = null, label = null, style = null, last = null;
  const post = (m) => window.parent.postMessage(Object.assign({ arteffect: 1 }, m), '*');
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const ours = (el) => el && el.closest && el.closest('[data-arteffect-ui]');

  function ensure() {
    if (box) return;
    box = document.createElement('div');
    box.setAttribute('data-arteffect-ui', '');
    box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #4f5bd5;background:rgba(79,91,213,.08);border-radius:3px;display:none;box-sizing:border-box';
    label = document.createElement('div');
    label.style.cssText = 'position:absolute;left:-2px;bottom:100%;margin-bottom:2px;padding:1px 6px;border-radius:4px;background:#4f5bd5;color:#fff;font:600 11px/16px system-ui,sans-serif;white-space:nowrap;max-width:280px;overflow:hidden;text-overflow:ellipsis';
    box.appendChild(label);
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
    const html = el.outerHTML || '';
    if (html.length <= 600) return html;
    const open = html.slice(0, html.indexOf('>') + 1);
    return clip(open, 300) + clip(el.innerText || el.textContent, 200) + '…';
  }

  function at(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    return !el || ours(el) ? null : el;
  }

  function show(el) {
    last = el;
    if (!el) { box.style.display = 'none'; return; }
    const whole = el === document.body || el === document.documentElement;
    const r = whole ? { left: 0, top: 0, width: innerWidth, height: innerHeight } : el.getBoundingClientRect();
    box.style.display = 'block';
    box.style.left = r.left + 'px';
    box.style.top = r.top + 'px';
    box.style.width = r.width + 'px';
    box.style.height = r.height + 'px';
    label.textContent = name(el);
    label.style.bottom = r.top < 20 ? 'auto' : '100%';
    label.style.top = r.top < 20 ? '2px' : 'auto';
    label.style.left = r.top < 20 ? '2px' : '-2px';
  }

  function setMode(next, fwd) {
    on = !!next;
    wheel = !!fwd;
    ensure();
    if (on) { document.documentElement.appendChild(box); document.head ? document.head.appendChild(style) : document.documentElement.appendChild(style); }
    else { box.remove(); style.remove(); last = null; }
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data || e.data.arteffect !== 1) return;
    if (e.data.type === 'mode') setMode(e.data.comment, e.data.wheel);
  });

  const block = (e) => { if (!on || ours(e.target)) return; e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick', 'submit', 'contextmenu', 'touchstart']) window.addEventListener(t, block, true);
  window.addEventListener('mousemove', (e) => { if (on) show(at(e)); }, true);
  window.addEventListener('mouseleave', () => { if (on) show(null); }, true);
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
  window.addEventListener('wheel', (e) => {
    if (!on || !wheel) return;
    e.preventDefault();
    post({ type: 'wheel', dx: e.deltaX, dy: e.deltaY, zoom: e.ctrlKey || e.metaKey, x: e.clientX / innerWidth, y: e.clientY / innerHeight });
  }, { capture: true, passive: false });
  window.addEventListener('keydown', (e) => {
    if (!on) return;
    const k = e.key.toLowerCase();
    if (k === 'escape' || ((k === 'v' || k === 'c') && !e.metaKey && !e.ctrlKey && !e.altKey)) { e.preventDefault(); post({ type: 'key', key: k }); }
  }, true);
  post({ type: 'ready' });
})();`;
