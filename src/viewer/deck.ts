/**
 * Decks: slides people step through one at a time, see all at once, and present.
 *
 * A deck is one file. slides.md is Markdown with a line of --- between slides; a line that
 * starts with "Note:" begins that slide's speaker notes, and a comment like <!-- .title .ink -->
 * at the top of a slide gives it layout classes. slides.html is the agent's own design, one
 * top-level <section> per slide with notes in <aside class="notes">.
 *
 * Either way the page that reaches the frame is plain HTML with a <section> per slide, plus
 * DECK_RUNTIME, which lays every slide out at 1920 x 1080 and scales it to fit: one slide with
 * a filmstrip (slide), every slide in a grid (grid), or one slide on black (present). Slides
 * stay where the author put them in the document, so comment selectors stay the same in
 * every mode. The runtime tells the viewer the slide count and the slide shown ('pages',
 * like a PDF) and takes 'view' { page } and 'deck' { mode, counts } back.
 */
import { marked } from 'marked';

export interface DeckSlide {
  classes: string[];
  body: string;
  notes: string;
}

/** Splits slides.md into slides: --- lines outside code fences, Note: for notes, <!-- .class --> hints. */
export function splitMarkdownDeck(source: string): DeckSlide[] {
  const chunks: string[][] = [[]];
  let fence = '';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  // Front matter at the very top (--- ... ---) is not a slide break.
  let start = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
    if (end > 0 && lines.slice(1, end).every((l) => /^\s*[\w-]+\s*:/.test(l) || !l.trim())) start = end + 1;
  }
  for (const line of lines.slice(start)) {
    const f = line.match(/^\s*(`{3,}|~{3,})/);
    if (f) fence = fence ? (line.trim().startsWith(fence) ? '' : fence) : f[1];
    if (!fence && /^\s*---\s*$/.test(line)) { chunks.push([]); continue; }
    chunks[chunks.length - 1].push(line);
  }
  return chunks
    .map((c) => c.join('\n'))
    .filter((c, i, all) => c.trim() || all.length === 1)
    .map((text) => {
      const classes: string[] = [];
      const body = text.replace(/<!--\s*((?:\.[A-Za-z][\w-]*\s*)+)-->\s*\n?/g, (_m, cls: string) => {
        for (const c of cls.trim().split(/\s+/)) classes.push(c.slice(1));
        return '';
      });
      const at = body.search(/^Note:\s?/im);
      return at < 0 ? { classes, body, notes: '' } : { classes, body: body.slice(0, at), notes: body.slice(at).replace(/^Note:\s?/i, '') };
    });
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The default look of a Markdown deck, at 1920 x 1080. theme.css next to the entry loads after it. */
export const DECK_THEME = `
section.slide { --accent: #4f5bd5; --ink: #15161a; --soft: #4a4e57; --faint: #9aa0ab; --line: #e6e8ec;
  box-sizing: border-box; padding: 120px 150px; background: #fff; color: var(--ink); display: flex; flex-direction: column; justify-content: center;
  font: 40px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; -webkit-font-smoothing: antialiased; }
section.slide > :first-child { margin-top: 0; }
section.slide > :last-child { margin-bottom: 0; }
section.slide h1 { font-size: 120px; line-height: 1.04; letter-spacing: -.025em; font-weight: 650; margin: 0 0 .3em; }
section.slide h2 { font-size: 76px; line-height: 1.1; letter-spacing: -.02em; font-weight: 640; margin: 0 0 .55em; }
section.slide h3 { font-size: 48px; line-height: 1.2; font-weight: 600; margin: 0 0 .5em; }
section.slide p, section.slide li { color: var(--soft); }
section.slide p { margin: 0 0 .6em; }
section.slide ul, section.slide ol { margin: 0; padding-left: 1.15em; }
section.slide li { margin: .3em 0; padding-left: .15em; }
section.slide li::marker { color: var(--faint); }
section.slide strong { color: var(--ink); font-weight: 650; }
section.slide a { color: var(--accent); }
section.slide img, section.slide svg { max-width: 100%; max-height: 640px; object-fit: contain; }
section.slide code { font: .85em ui-monospace, "SF Mono", Menlo, monospace; background: #f1f2f5; padding: .1em .35em; border-radius: 8px; }
section.slide pre { font-size: 28px; line-height: 1.55; background: #15171c; color: #e6e6e4; padding: 36px 44px; border-radius: 18px; overflow: hidden; margin: 0 0 .6em; }
section.slide pre code { background: none; padding: 0; font-size: inherit; color: inherit; }
section.slide table { border-collapse: collapse; font-size: 34px; }
section.slide th, section.slide td { padding: .45em 1em .45em 0; border-bottom: 2px solid var(--line); text-align: left; }
section.slide th { color: var(--faint); font-weight: 600; font-size: .8em; text-transform: uppercase; letter-spacing: .05em; }
section.slide blockquote { margin: 0; font-size: 84px; line-height: 1.18; letter-spacing: -.02em; font-weight: 560; }
section.slide blockquote p { color: var(--ink); font-size: inherit; }
section.slide hr { border: 0; border-top: 2px solid var(--line); }
section.slide.title { justify-content: flex-end; }
section.slide.title h1 { font-size: 140px; }
section.slide.center { align-items: center; text-align: center; }
section.slide.big strong { display: block; font-size: 300px; line-height: 1; letter-spacing: -.045em; margin: .05em 0 .1em; }
section.slide.ink { background: #14161c; color: #f2f2f0; --ink: #f2f2f0; --soft: #b6bac4; --faint: #6c7180; --line: #2a2d35; --accent: #a5adff; }
section.slide.ink code { background: #23262e; }
`;

/** slides.md as a page with one <section class="slide"> per slide. */
export function markdownDeckHtml(title: string, source: string, hasTheme: boolean): string {
  const slides = splitMarkdownDeck(source).map((s, i) => {
    const body = marked.parse(s.body, { async: false }) as string;
    const notes = s.notes.trim() ? `<aside class="notes">${marked.parse(s.notes, { async: false }) as string}</aside>` : '';
    return `<section class="${['slide', ...s.classes.map(esc)].join(' ')}" data-slide="${i + 1}">${body}${notes}</section>`;
  });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${DECK_THEME}</style>${hasTheme ? '<link rel="stylesheet" href="theme.css">' : ''}</head><body>${slides.join('\n')}${DECK_RUNTIME}</body></html>`;
}

/** slides.html as written, with the runtime added before </body>. */
export function htmlDeckHtml(source: string): string {
  const at = source.search(/<\/body\s*>/i);
  return at < 0 ? source + DECK_RUNTIME : source.slice(0, at) + DECK_RUNTIME + source.slice(at);
}

const RUNTIME_STYLE = `
html.af-deck { --af-stage: #e9edf2; --af-isle: #fff; --af-isle-sh: 0 0 0 .5px rgb(0 0 0/8%), 0 1px 2px rgb(0 0 0/4%), 0 6px 20px rgb(0 0 0/6%); --af-acc: #4f5bd5; --af-muted: #5e6772; --af-hair: rgb(0 0 0/8%); }
@media (prefers-color-scheme: dark) { html.af-deck { --af-stage: #15181d; --af-isle: #22252c; --af-isle-sh: 0 0 0 .5px rgb(255 255 255/10%), 0 8px 24px rgb(0 0 0/40%); --af-acc: #8d96f0; --af-muted: #959cab; --af-hair: rgb(255 255 255/9%); } }
html.af-deck, html.af-deck body { margin: 0 !important; padding: 0 !important; width: 100% !important; height: 100% !important; overflow: hidden !important; background: var(--af-stage) !important; }
html.af-deck body { position: relative !important; min-width: 0 !important; max-width: none !important; }
html.af-deck.af-grid body { overflow-y: auto !important; }
html.af-deck.af-present, html.af-deck.af-present body { background: #000 !important; }
.af-pass { position: static !important; transform: none !important; margin: 0 !important; padding: 0 !important; max-width: none !important; overflow: visible !important; display: block !important; }
:where(.af-slide) { background: #fff; }
.af-slide { position: absolute !important; left: 0 !important; top: 0 !important; width: 1920px !important; height: 1080px !important; min-height: 0 !important; max-width: none !important; margin: 0 !important; box-sizing: border-box !important; overflow: hidden !important; transform: var(--af-t, none) !important; transform-origin: 0 0 !important; border-radius: 14px; box-shadow: 0 0 0 1.5px rgb(0 0 0/7%), 0 40px 120px -40px rgb(30 40 60/30%); }
@media screen { .af-slide:not(.af-on) { display: none !important; } }
@page { size: 1920px 1080px; margin: 0; }
@media print {
  html.af-deck, html.af-deck body { width: auto !important; height: auto !important; overflow: visible !important; background: #fff !important; }
  .af-slide { position: relative !important; transform: none !important; border-radius: 0 !important; box-shadow: none !important; break-after: page; page-break-after: always; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  #af-ui, #af-spacer { display: none !important; }
}
@media (prefers-color-scheme: dark) { html.af-deck:not(.af-present):not(.af-grid) .af-slide, html.af-grid .af-slide:not(.af-cur) { box-shadow: 0 0 0 calc(1px / var(--af-k, 1)) rgb(255 255 255/14%), 0 40px 120px -40px rgb(0 0 0/60%); } }
html.af-present .af-slide { border-radius: 0; box-shadow: none; }
html.af-textedit [data-af-edit] { outline: none; border-radius: 6px; cursor: text; transition: box-shadow 120ms; }
html.af-textedit [data-af-edit]:hover { box-shadow: 0 0 0 6px rgb(79 91 213/16%); }
html.af-textedit [data-af-edit]:focus { box-shadow: 0 0 0 6px rgb(79 91 213/42%); }
html.af-grid .af-slide { cursor: pointer; }
html.af-grid .af-slide.af-cur { box-shadow: 0 0 0 calc(2px / var(--af-k, .15)) var(--af-acc), 0 40px 120px -40px rgb(30 40 60/30%); }
.af-slide aside.notes { display: none !important; }
#af-ui, #af-ui * { box-sizing: border-box; }
#af-ui { font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }
#af-film { position: absolute; left: 50%; bottom: 64px; transform: translateX(-50%); display: flex; gap: 8px; padding: 8px; border-radius: 14px; background: var(--af-isle); box-shadow: var(--af-isle-sh); max-width: calc(100% - 32px); overflow-x: auto; scrollbar-width: none; z-index: 2147483000; }
#af-film::-webkit-scrollbar { display: none; }
#af-film button { all: unset; position: relative; flex: none; width: 64px; height: 36px; border-radius: 4px; overflow: hidden; cursor: pointer; box-shadow: 0 0 0 .5px var(--af-hair); background: #fff; }
#af-film button.on { box-shadow: 0 0 0 2px var(--af-acc); }
#af-film button:focus-visible { outline: 2px solid var(--af-acc); outline-offset: 2px; }
#af-film .af-th { position: absolute; left: 0; top: 0; pointer-events: none; transform-origin: 0 0; }
#af-film .af-th > section { position: absolute !important; left: 0 !important; top: 0 !important; width: 1920px !important; height: 1080px !important; margin: 0 !important; overflow: hidden !important; box-sizing: border-box !important; display: flex; }
#af-film .af-th > section:not(.slide) { display: block; }
#af-film .af-th aside.notes { display: none !important; }
.af-n { position: absolute; font: 500 12.5px/1 ui-sans-serif, system-ui, -apple-system, sans-serif; color: var(--af-muted); font-variant-numeric: tabular-nums; display: flex; gap: 8px; align-items: center; pointer-events: none; }
.af-c, #af-film .af-c { color: var(--af-acc); display: inline-flex; align-items: center; gap: 3px; }
#af-film .af-c { position: absolute; right: 2px; top: 2px; min-width: 16px; height: 16px; border-radius: 8px; background: var(--af-acc); color: #fff; font: 600 10px/16px ui-sans-serif, system-ui, sans-serif; text-align: center; padding: 0 4px; justify-content: center; }
#af-hint, #af-notes { position: absolute; left: 50%; transform: translateX(-50%); color: #d6d8de; background: rgb(28 30 36/82%); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); box-shadow: 0 0 0 .5px rgb(255 255 255/12%), 0 12px 32px rgb(0 0 0/50%); z-index: 2147483000; }
#af-hint { top: 18px; padding: 7px 14px; border-radius: 99px; font-size: 12.5px; color: #a3a8b3; transition: opacity .6s; }
#af-notes { bottom: 28px; width: min(760px, calc(100% - 48px)); padding: 16px 20px; border-radius: 14px; font-size: 17px; line-height: 1.55; max-height: 40%; overflow: auto; }
#af-notes p { margin: 0 0 .5em; } #af-notes p:last-child { margin: 0; }
#af-prog { position: absolute; left: 0; bottom: 0; height: 3px; background: #8d96f0; transition: width .25s; z-index: 2147483000; }
#af-spacer { position: absolute; left: 0; top: 0; width: 1px; pointer-events: none; }
`;

const RUNTIME_SCRIPT = String.raw`(() => {
  if (window.__arteffectDeck) return;
  window.__arteffectDeck = true;
  const W = 1920, H = 1080;
  const slides = Array.from(document.querySelectorAll('section')).filter((s) => !(s.parentElement && s.parentElement.closest('section')));
  const say = (m) => { try { parent.postMessage(Object.assign({ arteffect: 1 }, m), '*'); } catch {} };
  const root = document.documentElement;
  root.classList.add('af-deck');
  if (!slides.length) { document.body.insertAdjacentHTML('beforeend', '<p data-arteffect-ui style="font:15px system-ui;color:#777;padding:40px">No slides yet. Separate slides with a line of --- (Markdown) or put each in a &lt;section&gt; (HTML).</p>'); say({ type: 'pages', count: 0, current: 1 }); return; }
  for (const s of slides) for (let p = s.parentElement; p && p !== document.body; p = p.parentElement) p.classList.add('af-pass');
  slides.forEach((s) => s.classList.add('af-slide'));
  const notes = slides.map((s) => { const a = s.querySelector('aside.notes'); return a ? a.innerHTML : ''; });
  const q = new URLSearchParams(location.search);
  let mode = ['slide', 'grid', 'present'].includes(q.get('deck')) ? q.get('deck') : 'slide';
  let cur = Math.min(Math.max(parseInt(q.get('slide') || '1', 10) || 1, 1), slides.length);
  let counts = {}, showNotes = false;

  const ui = document.createElement('div');
  ui.id = 'af-ui';
  ui.setAttribute('data-arteffect-ui', '');
  const film = document.createElement('div');
  film.id = 'af-film';
  film.setAttribute('role', 'tablist');
  film.setAttribute('aria-label', 'Slides');
  const thumbs = slides.map((s, i) => {
    const b = document.createElement('button');
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-label', 'Slide ' + (i + 1));
    const holder = document.createElement('div');
    holder.className = 'af-th';
    holder.style.transform = 'scale(' + (64 / W) + ')';
    const c = s.cloneNode(true);
    c.classList.remove('af-slide', 'af-on', 'af-cur');
    c.removeAttribute('style');
    c.removeAttribute('id');
    c.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    c.querySelectorAll('script, iframe, video, audio').forEach((n) => n.remove());
    holder.append(c);
    b.append(holder);
    b.onclick = () => go(i + 1);
    film.append(b);
    return b;
  });
  const labels = slides.map((s, i) => { const d = document.createElement('div'); d.className = 'af-n'; ui.append(d); return d; });
  const spacer = document.createElement('div');
  spacer.id = 'af-spacer';
  const hint = document.createElement('div');
  hint.id = 'af-hint';
  hint.textContent = 'Esc to leave · ← → to move · N for notes';
  const notesBox = document.createElement('div');
  notesBox.id = 'af-notes';
  const prog = document.createElement('div');
  prog.id = 'af-prog';
  ui.append(film, hint, notesBox, prog);
  document.body.append(spacer, ui);

  const place = (s, x, y, k) => s.style.setProperty('--af-t', 'translate(' + x + 'px,' + y + 'px) scale(' + k + ')');
  function layout() {
    const vw = document.documentElement.clientWidth || innerWidth, vh = innerHeight;
    root.classList.toggle('af-grid', mode === 'grid');
    root.classList.toggle('af-present', mode === 'present');
    film.style.display = mode === 'slide' && slides.length > 1 ? '' : 'none';
    hint.style.display = notesBox.style.display = prog.style.display = 'none';
    labels.forEach((l) => (l.style.display = mode === 'grid' ? '' : 'none'));
    if (mode === 'grid') {
      const gap = 24, side = 28, top = 72, lab = 30;
      const cols = Math.max(1, Math.floor((vw - side * 2 + gap) / (240 + gap)));
      const tw = (vw - side * 2 - gap * (cols - 1)) / cols, th = tw * H / W, k = tw / W;
      root.style.setProperty('--af-k', String(k));
      slides.forEach((s, i) => {
        const x = side + (i % cols) * (tw + gap), y = top + Math.floor(i / cols) * (th + lab + gap);
        s.classList.add('af-on');
        s.classList.toggle('af-cur', i + 1 === cur);
        place(s, x, y, k);
        const l = labels[i];
        l.style.left = x + 'px'; l.style.top = (y + th + 9) + 'px'; l.style.width = tw + 'px';
        const t = (s.querySelector('h1, h2, h3') || s.querySelector('blockquote, p, li') || {}).textContent || '';
        l.innerHTML = '<b style="color:inherit;font-weight:600">' + (i + 1) + '</b><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">' + t.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;')) + '</span>' + (counts[i + 1] ? '<span class="af-c">' + counts[i + 1] + '</span>' : '');
      });
      spacer.style.height = (top + Math.ceil(slides.length / cols) * (th + lab + gap) + 72) + 'px';
      return;
    }
    spacer.style.height = '0';
    document.body.scrollTop = 0;
    const present = mode === 'present';
    const t = present ? 0 : 64, b = present ? 0 : slides.length > 1 ? 156 : 72, sx = present ? 0 : 40;
    const aw = vw - sx * 2, ah = vh - t - b;
    const k = Math.max(0.01, Math.min(aw / W, ah / H));
    slides.forEach((s, i) => {
      s.classList.remove('af-cur');
      s.classList.toggle('af-on', i + 1 === cur);
      if (i + 1 === cur) place(s, (vw - W * k) / 2, t + (ah - H * k) / 2, k);
    });
    thumbs.forEach((b, i) => { b.classList.toggle('on', i + 1 === cur); b.setAttribute('aria-selected', String(i + 1 === cur)); });
    const on = thumbs[cur - 1];
    if (on && film.style.display !== 'none') {
      const l = on.offsetLeft, r = l + on.offsetWidth;
      if (l < film.scrollLeft + 8) film.scrollLeft = l - 8;
      else if (r > film.scrollLeft + film.clientWidth - 8) film.scrollLeft = r - film.clientWidth + 8;
    }
    if (present) {
      prog.style.display = '';
      prog.style.width = (cur / slides.length * 100) + '%';
      if (showNotes) { notesBox.style.display = ''; notesBox.innerHTML = notes[cur - 1] || '<p style="color:#7d828e">No notes for this slide.</p>'; }
    }
  }
  function badges() {
    thumbs.forEach((b, i) => {
      let c = b.querySelector('.af-c');
      if (!counts[i + 1]) { if (c) c.remove(); return; }
      if (!c) { c = document.createElement('span'); c.className = 'af-c'; b.append(c); }
      c.textContent = counts[i + 1];
    });
  }
  function report() { say({ type: 'pages', count: slides.length, current: cur, deck: mode }); }
  function go(n) {
    n = Math.min(Math.max(n, 1), slides.length);
    if (n === cur && mode !== 'grid') return;
    cur = n;
    if (mode === 'grid') { mode = 'slide'; say({ type: 'deck-mode', mode }); }
    layout();
    report();
  }
  function setMode(m) {
    if (m === mode) return;
    mode = m;
    showNotes = false;
    layout();
    if (m === 'present') {
      hint.style.display = ''; hint.style.opacity = '1';
      setTimeout(() => (hint.style.opacity = '0'), 2200);
      setTimeout(() => { if (hint.style.opacity === '0') hint.style.display = 'none'; }, 3000);
    }
    report();
  }
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== window.parent || !m || typeof m !== 'object') return;
    if (m.type === 'view' && typeof m.page === 'number') go(m.page);
    if (m.type === 'deck') {
      if (m.counts && typeof m.counts === 'object') { counts = {}; for (const [k, v] of Object.entries(m.counts)) if (Number(v) > 0) counts[k] = Number(v); badges(); if (mode === 'grid') layout(); }
      if (typeof m.page === 'number') go(m.page);
      if (['slide', 'grid', 'present'].includes(m.mode)) setMode(m.mode);
    }
  });
  // Which slide a press in the grid landed on, so a comment made there belongs to it. This
  // runs before the viewer's comment picker (added after this script) can stop the event.
  window.addEventListener('pointerdown', (e) => {
    if (mode !== 'grid') return;
    const s = e.target.closest && e.target.closest('.af-slide');
    if (s) say({ type: 'deck-at', slide: slides.indexOf(s) + 1 });
  }, true);
  // In the grid a click opens that slide, unless the viewer's comment mode took it first.
  document.addEventListener('click', (e) => {
    if (mode !== 'grid' || e.defaultPrevented) return;
    const s = e.target.closest && e.target.closest('.af-slide');
    if (!s) return;
    e.preventDefault();
    e.stopPropagation();
    go(slides.indexOf(s) + 1);
  }, true);
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const k = e.key;
    if (mode === 'present' && k === 'Escape') { e.preventDefault(); return say({ type: 'deck-exit' }); }
    if (mode === 'present' && (k === 'n' || k === 'N')) { showNotes = !showNotes; return layout(); }
    if (mode === 'grid') return;
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || k === ' ') { e.preventDefault(); go(cur + 1); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') { e.preventDefault(); go(cur - 1); }
    else if (k === 'Home') { e.preventDefault(); go(1); }
    else if (k === 'End') { e.preventDefault(); go(slides.length); }
  });
  // Text editing (Edit text in the viewer, Markdown decks only): headings, paragraphs, list
  // items and table cells take typing; each change goes to the viewer with the text the
  // element showed, which the server finds again in slides.md.
  if (q.get('textedit') === '1' && slides.every((s) => s.hasAttribute('data-slide'))) {
    root.classList.add('af-textedit');
    const flat = (t) => t.replace(/\s+/g, ' ').trim();
    slides.forEach((s, i) => {
      const seen = {};
      for (const el of s.querySelectorAll('h1, h2, h3, h4, h5, h6, p, li, th, td')) {
        if (el.closest('aside.notes')) continue;
        if (el.tagName === 'LI' && el.querySelector('p, ul, ol, blockquote, pre, table')) {
          continue;
        }
        const was = flat(el.textContent || '');
        if (!was) continue;
        const nth = seen[was] = (seen[was] === undefined ? 0 : seen[was] + 1);
        try { el.contentEditable = 'plaintext-only'; } catch {}
        if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
        el.spellcheck = true;
        el.setAttribute('data-af-edit', '');
        el.addEventListener('input', () => say({ type: 'deck-text', slide: i + 1, old: was, nth, text: flat(el.textContent || '') }));
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); el.blur(); }
          if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); say({ type: 'deck-save' }); }
        });
        el.addEventListener('paste', (e) => {
          e.preventDefault();
          const t = (e.clipboardData && e.clipboardData.getData('text/plain') || '').replace(/\s+/g, ' ');
          document.execCommand('insertText', false, t);
        });
      }
    });
    window.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); say({ type: 'deck-save' }); }
      else if (e.key === 'Escape' && !(e.target && e.target.isContentEditable)) say({ type: 'deck-done' });
    });
  }
  addEventListener('resize', layout);
  layout();
  report();
  // Fonts and images can land after the first layout; nothing moves, but thumbnails repaint.
  addEventListener('load', layout);
})();`;

export const DECK_RUNTIME = `<style data-arteffect-ui>${RUNTIME_STYLE}</style><script>${RUNTIME_SCRIPT}</script>`;

/** One change made by typing on a slide: the text an element showed, which of the same-text elements on that slide it was, and its new text. */
export interface DeckTextEdit {
  slide: number;
  old: string;
  nth?: number;
  text: string;
}

/** A run of slides.md that shows as one editable piece of text (a heading, paragraph, list item or table cell). */
interface TextUnit { spans: [number, number][]; cell: boolean }
interface Ch { c: string; i: number }

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Where each slide's text (above its notes) sits in the source, matching splitMarkdownDeck. */
function slideBodies(source: string): [number, number][] {
  const lines = source.split('\n');
  const starts: number[] = [];
  let at = 0;
  for (const l of lines) { starts.push(at); at += l.length + 1; }
  let first = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
    if (end > 0 && lines.slice(1, end).every((l) => /^\s*[\w-]+\s*:/.test(l) || !l.trim())) first = end + 1;
  }
  const chunks: [number, number][] = [];
  let open = starts[first] ?? source.length, fence = '';
  for (let n = first; n < lines.length; n++) {
    const line = lines[n];
    const f = line.match(/^\s*(`{3,}|~{3,})/);
    if (f) fence = fence ? (line.trim().startsWith(fence) ? '' : fence) : f[1];
    if (!fence && /^\s*---\s*$/.test(line)) { chunks.push([open, starts[n]]); open = starts[n] + line.length + 1; }
  }
  chunks.push([open, source.length]);
  const kept = chunks.filter(([a, b], i, all) => source.slice(a, b).trim() || all.length === 1);
  return kept.map(([a, b]) => {
    const note = source.slice(a, b).search(/^Note:/im);
    return [a, note < 0 ? b : a + note];
  });
}

/** Cells of a table line, as source ranges (pipes escaped with \ stay in the cell). */
function cellSpans(line: string, base: number): [number, number][] {
  const cuts: number[] = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') { i++; continue; }
    if (line[i] === '|') cuts.push(i);
  }
  const bounds = [-1, ...cuts, line.length];
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < bounds.length; k++) {
    let a = bounds[k] + 1, b = bounds[k + 1];
    const raw = line.slice(a, b);
    if (!raw.trim() && (k === 0 || k === bounds.length - 2)) continue;
    while (a < b && /\s/.test(line[a])) a++;
    while (b > a && /\s/.test(line[b - 1])) b--;
    out.push([base + a, base + b]);
  }
  return out;
}

/** Every editable piece of text in one slide's body, in source order. */
function textUnits(source: string, from: number, to: number): TextUnit[] {
  const units: TextUnit[] = [];
  const body = source.slice(from, to);
  const tokens = marked.lexer(body);
  let cursor = 0;
  const locate = (raw: string, within: [number, number]) => {
    const at = body.indexOf(raw, Math.max(cursor, within[0]));
    return at < 0 || at > within[1] ? -1 : at;
  };
  const lineUnits = (a: number, b: number, strip: RegExp, cell = false) => {
    const spans: [number, number][] = [];
    let p = a;
    for (const line of body.slice(a, b).split('\n')) {
      const m = line.match(strip);
      let s = p + (m ? m[0].length : 0), e = p + line.length;
      while (e > s && /\s/.test(body[e - 1])) e--;
      if (e > s) spans.push([from + s, from + e]);
      p += line.length + 1;
    }
    if (spans.length) units.push({ spans, cell });
  };
  const walk = (list: any[], within: [number, number]) => {
    for (const t of list) {
      const at = locate(t.raw, within);
      if (at < 0) continue;
      const end = at + t.raw.length;
      if (t.type === 'heading') {
        const first = t.raw.split('\n')[0];
        const atx = first.match(/^ {0,3}#{1,6}[ \t]*/);
        let a = at + (atx ? atx[0].length : 0), b = at + first.length;
        const close = body.slice(a, b).match(/[ \t]+#+[ \t]*$|[ \t]+$/);
        if (close) b -= close[0].length;
        if (b > a) units.push({ spans: [[from + a, from + b]], cell: false });
      } else if (t.type === 'paragraph') {
        lineUnits(at, end, /^ {0,3}/);
      } else if (t.type === 'blockquote') {
        lineUnits(at, end, /^ {0,3}> ?/);
      } else if (t.type === 'list') {
        let c = at;
        for (const item of t.items) {
          const ia = body.indexOf(item.raw, c);
          if (ia < 0) continue;
          const ie = ia + item.raw.length;
          const marker = body.slice(ia, ie).match(/^ *([-*+]|\d{1,9}[.)])[ \t]+(\[[ xX]\][ \t]+)?/);
          const nested = (item.tokens || []).find((x: any) => x.type === 'list');
          const ne = nested ? body.indexOf(nested.raw, ia) : -1;
          lineUnits(ia + (marker ? marker[0].length : 0), ne > ia ? ne : ie, /^ */);
          if (nested && ne > ia) { cursor = ne; walk([nested], [ne, ie]); }
          c = ie;
        }
      } else if (t.type === 'table') {
        let p = at;
        t.raw.split('\n').forEach((line: string, n: number) => {
          if (n !== 1 && line.trim()) for (const s of cellSpans(line, from + p)) units.push({ spans: [s], cell: true });
          p += line.length + 1;
        });
      }
      cursor = end;
    }
  };
  walk(tokens, [0, body.length]);
  return units;
}

/** What a unit shows as text, with the source position of each character shown. */
function shown(source: string, u: TextUnit): Ch[] {
  const cs: Ch[] = [];
  u.spans.forEach(([a, b], n) => {
    if (n) cs.push({ c: '\n', i: a });
    for (let i = a; i < b; i++) cs.push({ c: source[i], i });
  });
  const out: Ch[] = [];
  const word = (x?: string) => !!x && /[\p{L}\p{N}]/u.test(x);
  const skipTo = new Map<number, number>();
  for (let k = 0; k < cs.length; k++) {
    const to = skipTo.get(k);
    if (to !== undefined) { k = to; continue; }
    const c = cs[k].c, rest = () => cs.slice(k).map((x) => x.c).join('');
    if (c === '\\' && k + 1 < cs.length && /[!-/:-@[-`{-~]/.test(cs[k + 1].c)) { out.push(cs[k + 1]); k++; continue; }
    if (c === '`') {
      let r = 1;
      while (cs[k + r]?.c === '`') r++;
      const tick = '`'.repeat(r), s = rest();
      const close = s.indexOf(tick, r);
      if (close > 0) { for (let j = k + r; j < k + close; j++) out.push(cs[j]); k += close + r - 1; continue; }
      for (let j = 0; j < r; j++) out.push(cs[k + j]);
      k += r - 1;
      continue;
    }
    if (c === '!' && cs[k + 1]?.c === '[') {
      const m = rest().match(/^!\[[^\]]*\]\([^)]*\)/);
      if (m) { k += m[0].length - 1; continue; }
    }
    if (c === '[') {
      const m = rest().match(/^\[((?:\\.|[^\]\\])*)\]\([^)]*\)/);
      if (m) { const close = k + 1 + m[1].length; skipTo.set(close, k + m[0].length - 1); continue; }
    }
    if (c === '<') {
      const m = rest().match(/^<\/?[A-Za-z][^>]*>/);
      if (m) { k += m[0].length - 1; continue; }
    }
    if (c === '&') {
      const m = rest().match(/^&(amp|lt|gt|quot|#39|nbsp);/);
      if (m) { out.push({ c: ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' } as Record<string, string>)[m[1]], i: cs[k].i }); k += m[0].length - 1; continue; }
    }
    if (c === '*' || (c === '~' && cs[k + 1]?.c === '~')) { while (cs[k + 1]?.c === c) k++; continue; }
    if (c === '_') {
      let e = k;
      while (cs[e + 1]?.c === '_') e++;
      if (word(cs[k - 1]?.c) && word(cs[e + 1]?.c)) { for (let j = k; j <= e; j++) out.push(cs[j]); }
      k = e;
      continue;
    }
    out.push(cs[k]);
  }
  // Collapse runs of space the way the page shows them, and trim the ends.
  const flat: Ch[] = [];
  for (const ch of out) {
    if (/\s/.test(ch.c)) { if (flat.length && flat[flat.length - 1].c !== ' ') flat.push({ c: ' ', i: ch.i }); continue; }
    flat.push(ch);
  }
  if (flat.length && flat[flat.length - 1].c === ' ') flat.pop();
  return flat;
}

/** Typed text as Markdown that shows exactly that text. */
function escapeTyped(s: string, cell: boolean): string {
  return s.replace(/\s+/g, ' ').replace(/[\\`*[\]<]|_(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])_/gu, (c) => '\\' + c).replace(/\|/g, cell ? '\\|' : '|');
}

/** The runs that differ between two texts, word by word: [where in the old text, how many characters go, what goes in]. */
function hunks(old: string, text: string): [number, number, string][] {
  const split = (s: string) => s.match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) || [];
  const x = split(old), y = split(text);
  if (x.length * y.length > 250000) return [[0, old.length, text]];
  const L = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: [number, number, string][] = [];
  let i = 0, j = 0, at = 0, cur: [number, number, string] | null = null;
  const flush = () => { if (cur) out.push(cur); cur = null; };
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { flush(); at += x[i].length; i++; j++; continue; }
    if (!cur) cur = [at, 0, ''];
    if (j < y.length && (i >= x.length || L[i][j + 1] >= L[i + 1][j])) { cur[2] += y[j]; j++; }
    else { cur[1] += x[i].length; at += x[i].length; i++; }
  }
  flush();
  return out;
}

/**
 * Writes text typed on a deck's slides back into slides.md. Each edit finds the heading,
 * paragraph, list item or table cell on its slide that showed the old text and changes only
 * the characters that differ, so bold, links and code around them stay as they were.
 */
export function editDeckText(source: string, edits: DeckTextEdit[]): string {
  let src = source.replace(/\r\n?/g, '\n');
  for (const e of edits) {
    const old = norm(e.old), text = norm(e.text);
    if (old === text) continue;
    const body = slideBodies(src)[e.slide - 1];
    if (!body) throw new Error(`There is no slide ${e.slide}`);
    const hits = textUnits(src, body[0], body[1]).map((u) => ({ u, ch: shown(src, u) })).filter((x) => x.ch.map((c) => c.c).join('') === old);
    const hit = hits[Math.min(e.nth ?? 0, hits.length - 1)];
    if (!hit) throw new Error(`Couldn't find "${old.slice(0, 60)}" on slide ${e.slide}; edit it in Source instead`);
    const ch = hit.ch;
    // Apply each changed run from the end, so earlier positions stay put.
    for (const [a, gone, put] of hunks(old, text).reverse()) {
      const start = gone > 0 ? ch[a].i : a > 0 ? ch[a - 1].i + 1 : ch.length ? ch[0].i : hit.u.spans[0][0];
      const end = gone > 0 ? ch[a + gone - 1].i + 1 : start;
      src = src.slice(0, start) + escapeTyped(put, hit.u.cell) + src.slice(end);
    }
  }
  return src;
}
