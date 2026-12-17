// The Markdown page editor: a Page you type straight into, saved back to its Markdown file,
// with Google Docs style comments on any text you drag across.
//
// Runs in the exhibit frame (sandboxed, no same-origin), so it never talks to the viewer's API:
// it posts { arteffect: 1, type: 'page-…' } messages to the viewer, which saves and comments.
// Bundled by page-editor-build.ts; served at /__arteffect/vendor/page-editor/editor.js.
//
//   frame -> viewer   page-ready { blank }, page-text { text }, page-flush, page-comment { anchor, body },
//                     page-reply { id, body }, page-resolve { id }, page-open { id }, page-key { key }
//   viewer -> frame   page-threads { threads, agent }, page-show { id }, page-focus
import { Editor, Extension, InputRule } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { TableKit } from '@tiptap/extension-table';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import CodeBlock from '@tiptap/extension-code-block';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { splitFrontMatter, spliceMarkdown } from '../page-splice.ts';
import { commentMarkdown } from '../comment-md.ts';

const data = JSON.parse(document.getElementById('pe-data').textContent);
const post = (m) => parent.postMessage(Object.assign({ arteffect: 1 }, m), '*');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const $ = (s, r = document) => r.querySelector(s);
const col = $('#pe-col'), rail = $('#pe-rail'), wrap = $('#pe-wrap');

const ICON = {
  bold: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 3h4.2a2.4 2.4 0 0 1 0 4.8H4.5zM4.5 7.8h5a2.6 2.6 0 0 1 0 5.2h-5z"/></svg>',
  italic: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M10 3H6.5M9.5 13H6M8.7 3 7.3 13"/></svg>',
  strike: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 8h11M10.8 4.6c-.4-1-1.5-1.6-2.8-1.6-1.6 0-2.8.8-2.8 2.1 0 .9.5 1.5 1.5 1.9M5 11.3c.4 1.1 1.5 1.7 3 1.7 1.7 0 3-.8 3-2.2 0-.4-.1-.8-.3-1.1"/></svg>',
  code: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"/></svg>',
  link: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M6.8 9.2a3 3 0 0 0 4.3 0l2-2a3 3 0 0 0-4.3-4.3l-.7.7M9.2 6.8a3 3 0 0 0-4.3 0l-2 2a3 3 0 0 0 4.3 4.3l.7-.7"/></svg>',
  comment: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2.5 4.2c0-1 .8-1.7 1.7-1.7h7.6c1 0 1.7.8 1.7 1.7v5.1c0 1-.8 1.7-1.7 1.7H7l-3 2.5V11h0c-.8 0-1.5-.8-1.5-1.7z"/></svg>',
  h: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 3v10M11 3v10M3 8h8"/></svg>',
  up: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V3.5M3.8 7.5 8 3.3l4.2 4.2"/></svg>',
  check: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m3.2 8.4 3 3 6.6-6.8"/></svg>',
};

// ---------------------------------------------------------------- the editor's extra pieces
/** "- [ ] " in a bullet list makes it a to-do list, as it does in Obsidian. */
const DashTodo = Extension.create({
  name: 'dashTodo',
  addInputRules() {
    return [new InputRule({
      find: /^\[([ xX])?\]\s$/,
      handler: ({ state, range, chain }) => {
        const $from = state.doc.resolve(range.from);
        if ($from.depth < 2 || $from.node(-1).type.name !== 'listItem') return null;
        chain().deleteRange(range).toggleTaskList().run();
      },
    })];
  },
});

/** Loads mermaid once, from the viewer's own copy. */
let mermaidLoad = null;
function mermaid() {
  mermaidLoad ??= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = '/__arteffect/vendor/mermaid/mermaid.min.js';
    s.onload = () => { window.mermaid.initialize({ startOnLoad: false, theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'default' }); ok(window.mermaid); };
    s.onerror = fail;
    document.head.appendChild(s);
  });
  return mermaidLoad;
}
let diagramSeq = 0;
const codeViews = new Set();
/** Code blocks show their language; a mermaid block shows its diagram, and its code while you edit it. */
const Code = CodeBlock.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'pe-code';
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      pre.appendChild(code);
      const lang = document.createElement('span');
      lang.className = 'pe-lang';
      lang.contentEditable = 'false';
      const pic = document.createElement('div');
      pic.className = 'pe-diagram';
      pic.contentEditable = 'false';
      dom.append(lang, pre, pic);
      let cur = node, drawn = null, timer = 0;
      const draw = () => {
        if (cur.attrs.language !== 'mermaid' || drawn === cur.textContent) return;
        drawn = cur.textContent;
        clearTimeout(timer);
        timer = setTimeout(() => mermaid().then(async (m) => {
          try { const { svg } = await m.render('pe-d' + ++diagramSeq, drawn); pic.innerHTML = svg; pic.classList.remove('bad'); }
          catch { pic.classList.add('bad'); }
        }).catch(() => {}), 250);
      };
      const paint = () => {
        const isM = cur.attrs.language === 'mermaid';
        dom.classList.toggle('mermaid', isM);
        lang.textContent = cur.attrs.language || '';
        if (isM) draw();
      };
      const view = {
        dom, contentDOM: code,
        update(n) { if (n.type !== cur.type) return false; cur = n; paint(); return true; },
        ignoreMutation: (m) => pic.contains(m.target) || lang.contains(m.target),
        stopEvent: (e) => pic.contains(e.target) && e.type !== 'mousedown',
        destroy() { codeViews.delete(view); },
        /** Shows the code while the caret is in a diagram. */
        caret(sel) {
          const pos = typeof getPos === 'function' ? getPos() : -1;
          dom.classList.toggle('editing', pos >= 0 && sel.from > pos && sel.to < pos + cur.nodeSize);
        },
      };
      pic.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const pos = getPos();
        if (typeof pos === 'number') editor.chain().focus().setTextSelection(pos + 1).run();
      });
      codeViews.add(view);
      paint();
      return view;
    };
  },
});

/** Highlights for comment threads: decorations only, never in the document or the Markdown. */
const commentsKey = new PluginKey('peComments');
const Comments = Extension.create({
  name: 'peComments',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: commentsKey,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, set) => tr.getMeta(commentsKey) || set.map(tr.mapping, tr.doc),
      },
      props: { decorations: (state) => commentsKey.getState(state) },
    })];
  },
});

// ---------------------------------------------------------------- loading the page
const { front, body } = splitFrontMatter(data.source || '');
const empty = !body.trim();
const ed = new Editor({
  element: col,
  extensions: [
    StarterKit.configure({ codeBlock: false, link: { openOnClick: false, autolink: true }, heading: { levels: [1, 2, 3, 4, 5, 6] } }),
    Code,
    Markdown,
    TableKit.configure({ table: { resizable: false } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Highlight,
    Image,
    DashTodo,
    Comments,
    Placeholder.configure({
      placeholder: ({ node, editor }) => (node.type.name === 'heading' && editor.state.doc.firstChild === node ? 'Untitled' : 'Write, or press / for blocks'),
      showOnlyCurrent: true,
      includeChildren: false,
    }),
  ],
  editable: !!data.writable,
  editorProps: { attributes: { class: 'pe-doc', spellcheck: 'true' } },
});
// The server drew the page while the editor loaded: swap that for the editor.
for (const n of [...col.children]) if (!n.classList.contains('tiptap')) n.remove();

const md = ed.markdown;
function blockKeys(raw) {
  try { return (md.parse(raw.replace(/\s+$/, '')).content || []).filter((n) => n).map((n) => md.serialize({ type: 'doc', content: [n] })); }
  catch { return []; }
}
const original = empty ? [] : md.instance.lexer(body).filter((t) => t.type !== 'space').map((t) => ({ raw: t.raw, keys: blockKeys(t.raw) }));
if (empty) ed.commands.setContent({ type: 'doc', content: [{ type: 'heading', attrs: { level: 1 } }, { type: 'paragraph' }] }, { emitUpdate: false });
else ed.commands.setContent(md.parse(body), { emitUpdate: false });

/** The page as Markdown: untouched blocks keep their exact text. */
function markdownNow() {
  const nodes = [];
  ed.state.doc.forEach((n) => nodes.push(md.serialize({ type: 'doc', content: [n.toJSON()] })));
  const text = spliceMarkdown(original, nodes);
  return front + text;
}

// ---------------------------------------------------------------- saving
let sent = data.source || '', textTimer = 0;
function sendText(now) {
  clearTimeout(textTimer);
  const go = () => {
    const text = markdownNow();
    if (text === sent) return;
    sent = text;
    post({ type: 'page-text', text });
  };
  if (now) go(); else textTimer = setTimeout(go, 300);
}
ed.on('update', ({ transaction }) => {
  if (transaction.docChanged) sendText(false);
  slashCheck();
  requestAnimationFrame(layout);
});
window.addEventListener('pagehide', () => sendText(true));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') sendText(true); });

// ---------------------------------------------------------------- comment threads
let threads = [], agent = '', active = null, pending = null; // pending: { from, to } while writing a new comment
const ranges = new Map(); // thread id -> { from, to } in the document, or a block element

/** The page's text, with a newline between blocks, and the document position of each character. */
function textMap() {
  let text = '';
  const at = [];
  ed.state.doc.descendants((node, pos) => {
    if (node.isTextblock) {
      if (text) { text += '\n'; at.push(-1); }
      node.descendants((n, p) => {
        if (n.isText) for (let i = 0; i < n.text.length; i++) { text += n.text[i]; at.push(pos + 1 + p + i); }
        else if (n.isLeaf) { text += ' '; at.push(pos + 1 + p); }
      });
      return false;
    }
    return true;
  });
  return { text, at };
}
/** Where a quote is now: the copy whose surroundings match best. */
function findQuote(q, map) {
  if (!q || !q.exact) return null;
  const { text, at } = map;
  let best = null, bestScore = -1;
  for (let i = text.indexOf(q.exact); i >= 0; i = text.indexOf(q.exact, i + 1)) {
    let score = 0;
    const pre = text.slice(Math.max(0, i - 32), i), suf = text.slice(i + q.exact.length, i + q.exact.length + 32);
    if (q.prefix) for (let k = 1; k <= q.prefix.length && pre.endsWith(q.prefix.slice(-k)); k++) score++;
    if (q.suffix) for (let k = 1; k <= q.suffix.length && suf.startsWith(q.suffix.slice(0, k)); k++) score++;
    if (score > bestScore) { best = i; bestScore = score; }
  }
  if (best === null) return null;
  let a = best, b = best + q.exact.length - 1;
  while (a < b && at[a] < 0) a++;
  while (b > a && at[b] < 0) b--;
  return { from: at[a], to: at[b] + 1 };
}
/** The top-level element an agent's selector (written against the rendered page) points at. */
function blockFor(selector) {
  const m = /^body\s*>\s*([a-z0-9]+)(?::nth-of-type\((\d+)\))?/i.exec(selector || '');
  if (!m) return null;
  const root = ed.view.dom;
  const same = [...root.children].filter((c) => c.tagName.toLowerCase() === m[1].toLowerCase());
  return same[(Number(m[2]) || 1) - 1] || null;
}
function decorate() {
  const map = textMap();
  const decos = [];
  ranges.clear();
  for (const t of threads) {
    const r = t.quote ? findQuote(t.quote, map) : null;
    if (r) {
      ranges.set(t.id, r);
      decos.push(Decoration.inline(r.from, r.to, { class: 'pe-cm' + (t.id === active ? ' on' : ''), 'data-c': t.id }));
    } else {
      const el = t.selector ? blockFor(t.selector) : null;
      if (el) {
        ranges.set(t.id, { el });
        // A comment on a whole block (an agent's, by selector) tints the block.
        try {
          const pos = ed.state.doc.resolve(ed.view.posAtDOM(el, 0)).before(1);
          const node = ed.state.doc.nodeAt(pos);
          if (node) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'pe-cmb' + (t.id === active ? ' on' : ''), 'data-c': t.id }));
        } catch { /* not in the document */ }
      }
    }
  }
  if (pending && pending.to > pending.from) decos.push(Decoration.inline(pending.from, pending.to, { class: 'pe-cm on', 'data-c': 'new' }));
  ed.view.dispatch(ed.state.tr.setMeta(commentsKey, DecorationSet.create(ed.state.doc, decos)).setMeta('addToHistory', false));
}
// Keep a new comment's range where its text goes while you type elsewhere.
ed.on('transaction', ({ transaction }) => {
  if (pending && transaction.docChanged) pending = { from: transaction.mapping.map(pending.from), to: transaction.mapping.map(pending.to, -1) };
});

function msgHtml(m, mid) {
  const av = m.agent
    ? '<span class="av ag">' + (m.logo ? '<img src="' + esc(m.logo) + '" alt="">' : esc(m.initial || '?')) + '</span>'
    : '<span class="av" style="background:' + esc(m.color || '#3d7be0') + '">' + esc(m.initial || '?') + '</span>';
  return '<div class="msg' + (mid ? ' mid' : '') + '"><div class="who">' + av + '<b>' + esc(m.name) + '</b><time>' + esc(m.ago || '') + '</time></div><div class="mt">' + commentMarkdown(m.body) + '</div></div>';
}
function cardHtml(t) {
  const hidden = Math.max(0, t.messages.length - 2);
  return '<div class="pe-thread' + (t.id === active ? ' on' : '') + (t.ask ? ' ask' : '') + '" data-id="' + esc(t.id) + '">' +
    '<div class="acts"><button data-resolve aria-label="Resolve" title="Resolve">' + ICON.check + '</button></div>' +
    t.messages.map((m, i) => msgHtml(m, i > 0 && i < t.messages.length - 1)).join('') +
    '<div class="more' + (hidden ? ' has' : '') + '">' + hidden + ' more ' + (hidden === 1 ? 'reply' : 'replies') + '</div>' +
    (t.work ? '<div class="working"><i></i><i></i><i></i><span>' + esc(t.work) + '</span></div>' : '') +
    '<div class="reply"><div class="box"><textarea rows="1" placeholder="Reply"></textarea><button class="send" aria-label="Send">' + ICON.up + '</button></div></div></div>';
}
function newCardHtml() {
  return '<div class="pe-thread on new" data-id="new"><div class="reply"><div class="box"><textarea rows="1" placeholder="Add a comment"></textarea><button class="send" aria-label="Send">' + ICON.up + '</button></div>' +
    (agent ? '<div class="to">Goes to <b>' + esc(agent) + '</b></div>' : '') + '</div></div>';
}
function paintRail() {
  // Keep what's being typed in a reply box across repaints.
  const drafts = {};
  let focused = null;
  for (const ta of rail.querySelectorAll('textarea')) {
    const id = ta.closest('.pe-thread').dataset.id;
    if (ta.value) drafts[id] = ta.value;
    if (document.activeElement === ta) focused = { id, s: ta.selectionStart, e: ta.selectionEnd };
  }
  const shown = threads.filter((t) => ranges.has(t.id));
  rail.innerHTML = shown.map(cardHtml).join('') + (pending ? newCardHtml() : '');
  for (const [id, v] of Object.entries(drafts)) {
    const ta = rail.querySelector('.pe-thread[data-id="' + CSS.escape(id) + '"] textarea');
    if (ta) { ta.value = v; grow(ta); }
  }
  if (focused) {
    const ta = rail.querySelector('.pe-thread[data-id="' + CSS.escape(focused.id) + '"] textarea');
    if (ta) { ta.focus({ preventScroll: true }); ta.setSelectionRange(focused.s, focused.e); }
  }
  document.body.classList.toggle('pe-railed', shown.length > 0 || !!pending);
  layout();
}
function topOf(id) {
  if (id === 'new') return pending ? ed.view.coordsAtPos(pending.from).top : null;
  const r = ranges.get(id);
  if (!r) return null;
  if (r.el) return r.el.getBoundingClientRect().top;
  try { return ed.view.coordsAtPos(r.from).top; } catch { return null; }
}
// Each card sits level with its text. When cards would overlap, the open one stays put and
// the others move out of its way, as in Google Docs.
function layout() {
  const c = col.getBoundingClientRect();
  const w = document.documentElement.clientWidth;
  const left = Math.min(c.right + 48, w - 280);
  rail.style.left = Math.max(16, left) + 'px';
  rail.classList.toggle('over', c.right + 48 > w - 280);
  const base = rail.getBoundingClientRect().top;
  const cards = [...rail.querySelectorAll('.pe-thread')].map((el) => ({ el, want: (topOf(el.dataset.id) ?? base) - base - 8, h: el.offsetHeight })).sort((a, b) => a.want - b.want);
  if (!cards.length) return;
  let i = cards.findIndex((x) => x.el.dataset.id === (pending ? 'new' : active));
  if (i < 0) i = 0;
  cards[i].top = cards[i].want;
  for (let k = i + 1; k < cards.length; k++) cards[k].top = Math.max(cards[k].want, cards[k - 1].top + cards[k - 1].h + 10);
  for (let k = i - 1; k >= 0; k--) cards[k].top = Math.min(cards[k].want, cards[k + 1].top - cards[k].h - 10);
  for (const x of cards) x.el.style.top = x.top + 'px';
}
function activate(id, scroll) {
  active = id;
  decorate();
  paintRail();
  if (scroll) {
    const top = topOf(id);
    if (top != null && (top < 60 || top > innerHeight - 120)) scrollBy({ top: top - innerHeight / 3, behavior: 'smooth' });
  }
}
function grow(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; }

/** The block the selection starts in, named the way the rendered page names it, and the words picked. */
function anchorFor(from, to) {
  const doc = ed.state.doc;
  const $from = doc.resolve(from);
  const top = $from.node(1);
  const index = $from.index(0);
  const dom = ed.view.dom.children[index];
  let selector = 'body', tag = 'page';
  if (dom) {
    const name = dom.tagName.toLowerCase();
    const same = [...ed.view.dom.children].filter((c) => c.tagName === dom.tagName);
    selector = 'body > ' + name + (same.length > 1 ? ':nth-of-type(' + (same.indexOf(dom) + 1) + ')' : '');
    tag = name;
  }
  const exact = doc.textBetween(from, to, '\n', ' ');
  const map = textMap();
  // Context from the same text the quote is searched in later.
  const r0 = map.at.indexOf(from), r1 = map.at.lastIndexOf(to - 1);
  const prefix = r0 > 0 ? map.text.slice(Math.max(0, r0 - 32), r0) : '';
  const suffix = r1 >= 0 ? map.text.slice(r1 + 1, r1 + 33) : '';
  return { selector, tag, text: (top ? top.textContent : '').trim().slice(0, 200), file: data.entry, quote: { exact: exact.slice(0, 2000), ...(prefix ? { prefix } : {}), ...(suffix ? { suffix } : {}) } };
}
function startComment() {
  const { from, to, empty: none } = ed.state.selection;
  if (none) return;
  pending = { from, to };
  active = null;
  hideBubble();
  decorate();
  paintRail();
  requestAnimationFrame(() => { const ta = rail.querySelector('.pe-thread.new textarea'); if (ta) ta.focus({ preventScroll: true }); });
}
function cancelPending() {
  if (!pending) return;
  pending = null;
  decorate();
  paintRail();
}
function send(card) {
  const ta = card.querySelector('textarea');
  const body = ta.value.trim();
  if (!body) return;
  const id = card.dataset.id;
  if (id === 'new') {
    if (!pending) return;
    sendText(true); // the comment is about the page as it is now
    post({ type: 'page-comment', anchor: anchorFor(pending.from, pending.to), body });
    // Shown at once as a card with your words; the viewer's next list replaces it.
    const a = anchorFor(pending.from, pending.to);
    threads.push({ id: 'local' + Date.now(), quote: a.quote, messages: [{ name: data.me || 'You', initial: (data.me || 'Y').charAt(0).toUpperCase(), body, ago: 'now' }], work: agent ? agent + ' is reading' : '' });
    active = threads[threads.length - 1].id;
    pending = null;
    decorate();
    paintRail();
    return;
  }
  post({ type: 'page-reply', id, body });
  ta.value = '';
  const t = threads.find((x) => x.id === id);
  if (t) { t.messages.push({ name: data.me || 'You', initial: (data.me || 'Y').charAt(0).toUpperCase(), body, ago: 'now' }); paintRail(); }
}
rail.addEventListener('click', (e) => {
  const card = e.target.closest('.pe-thread');
  if (!card) return;
  const id = card.dataset.id;
  if (e.target.closest('[data-resolve]')) {
    card.classList.add('gone');
    post({ type: 'page-resolve', id });
    setTimeout(() => { threads = threads.filter((t) => t.id !== id); if (active === id) active = null; decorate(); paintRail(); }, 180);
    return;
  }
  if (e.target.closest('.send')) return send(card);
  if (id !== 'new' && active !== id) {
    activate(id);
    post({ type: 'page-open', id });
    if (!e.target.closest('textarea')) { const ta = rail.querySelector('.pe-thread[data-id="' + CSS.escape(id) + '"] textarea'); if (ta) ta.focus({ preventScroll: true }); }
  }
});
rail.addEventListener('input', (e) => {
  const ta = e.target.closest('textarea');
  if (!ta) return;
  grow(ta);
  ta.closest('.box').querySelector('.send').classList.toggle('ready', !!ta.value.trim());
  layout();
});
rail.addEventListener('keydown', (e) => {
  const ta = e.target.closest('textarea');
  if (!ta) return;
  const card = ta.closest('.pe-thread');
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(card); }
  if (e.key === 'Escape') {
    e.preventDefault();
    if (card.dataset.id === 'new') cancelPending();
    else { active = null; decorate(); paintRail(); }
    ed.commands.focus();
  }
});
rail.addEventListener('focusout', () => setTimeout(() => {
  if (!pending || rail.contains(document.activeElement)) return;
  const ta = rail.querySelector('.pe-thread.new textarea');
  if (ta && !ta.value.trim()) cancelPending();
}, 150));
col.addEventListener('click', (e) => {
  const hit = e.target.closest && e.target.closest('.pe-cm, .pe-cmb');
  if (hit && hit.dataset.c !== 'new' && ed.state.selection.empty) { activate(hit.dataset.c); post({ type: 'page-open', id: hit.dataset.c }); }
  else if (!hit && active && !pending) { active = null; decorate(); paintRail(); }
  // A link opens with ⌘ (Ctrl) held; a plain click puts the caret in it.
  const a = e.target.closest && e.target.closest('a[href]');
  if (a && (e.metaKey || e.ctrlKey)) { e.preventDefault(); window.open(a.href, '_blank', 'noopener'); }
});
// Clicking the empty space under the page puts the caret at its end.
document.addEventListener('mousedown', (e) => {
  if (!data.writable || e.button !== 0) return;
  if (e.target === document.body || e.target === wrap || e.target === document.documentElement) {
    const last = ed.view.dom.getBoundingClientRect();
    if (e.clientY > last.bottom) { e.preventDefault(); ed.commands.focus('end'); }
  }
});

window.addEventListener('message', (e) => {
  if (e.source !== parent || !e.data || e.data.arteffect !== 1) return;
  const m = e.data;
  if (m.type === 'page-focus') { takeFocus(); return; }
  if (m.type === 'page-threads' && Array.isArray(m.threads)) {
    threads = m.threads.filter((t) => t && typeof t.id === 'string' && Array.isArray(t.messages));
    agent = typeof m.agent === 'string' ? m.agent : '';
    if (typeof m.me === 'string') data.me = m.me;
    if (active && !threads.some((t) => t.id === active)) {
      // A comment just sent comes back with its real id: keep it open.
      const fresh = m.opened && threads.find((t) => t.id === m.opened);
      active = fresh ? fresh.id : null;
    }
    decorate();
    paintRail();
  }
  if (m.type === 'page-show' && typeof m.id === 'string') activate(m.id, true);
  if (m.type === 'page-flush') sendText(true);
});

// ---------------------------------------------------------------- the selection bubble
const bubble = document.createElement('div');
bubble.className = 'pe-bubble';
bubble.innerHTML =
  '<button class="cmt" data-act="comment">' + ICON.comment + '<span>Comment</span></button>' +
  (data.writable ? '<span class="sep"></span>' +
  '<button data-mark="bold" aria-label="Bold">' + ICON.bold + '</button>' +
  '<button data-mark="italic" aria-label="Italic">' + ICON.italic + '</button>' +
  '<button data-mark="strike" aria-label="Strikethrough">' + ICON.strike + '</button>' +
  '<button data-mark="code" aria-label="Code">' + ICON.code + '</button>' +
  '<button data-mark="link" aria-label="Link">' + ICON.link + '</button>' +
  '<button data-act="heading" aria-label="Heading">' + ICON.h + '</button>' : '');
wrap.appendChild(bubble);
function placeBubble() {
  const { from, to, empty: none } = ed.state.selection;
  if (none || ed.state.selection.node || (!ed.isFocused && !bubble.contains(document.activeElement)) || pending) return hideBubble();
  if (ed.state.doc.textBetween(from, to, ' ').trim() === '') return hideBubble();
  const a = ed.view.coordsAtPos(from), b = ed.view.coordsAtPos(to, -1);
  const box = wrap.getBoundingClientRect();
  const x = a.top === b.top ? (a.left + b.right) / 2 : a.left + 120;
  bubble.style.left = Math.max(box.left < 0 ? 0 : 150, Math.min(x - box.left, box.width - 150)) + 'px';
  // Flip below the selection when the page title sits right above it, or
  // when there's no room above it in the frame, so the bubble never covers
  // the title or gets cut off at the top.
  const $from = ed.state.selection.$from;
  const i = $from.index(0);
  const prev = i > 0 ? ed.state.doc.child(i - 1) : null;
  const underTitle = !!prev && prev.type.name === 'heading' && prev.attrs.level === 1 &&
    a.top - ed.view.nodeDOM($from.before(1) - prev.nodeSize).getBoundingClientRect().bottom < 56;
  const below = a.top < 64 || underTitle;
  bubble.classList.toggle('below', below);
  bubble.style.top = (below ? b.bottom - box.top + 10 : a.top - box.top - 10) + 'px';
  for (const btn of bubble.querySelectorAll('[data-mark]')) btn.classList.toggle('on', ed.isActive(btn.dataset.mark));
  bubble.classList.add('open');
}
function hideBubble() { bubble.classList.remove('open'); }
bubble.addEventListener('mousedown', (e) => e.preventDefault());
bubble.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.act === 'comment') return startComment();
  const c = ed.chain().focus();
  if (b.dataset.mark === 'bold') c.toggleBold().run();
  else if (b.dataset.mark === 'italic') c.toggleItalic().run();
  else if (b.dataset.mark === 'strike') c.toggleStrike().run();
  else if (b.dataset.mark === 'code') c.toggleCode().run();
  else if (b.dataset.mark === 'link') {
    if (ed.isActive('link')) c.unsetLink().run();
    else { const href = linkHref(); if (href) c.setLink({ href }).run(); else c.run(); }
  } else if (b.dataset.act === 'heading') c.toggleHeading({ level: 2 }).run();
  placeBubble();
});
/** A link's address: the selected text when it looks like one, else what's on the clipboard. */
function linkHref() {
  const { from, to } = ed.state.selection;
  const t = ed.state.doc.textBetween(from, to, ' ').trim();
  if (/^(https?:\/\/|mailto:)\S+$/i.test(t)) return t;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t)) return 'https://' + t;
  return 'https://';
}
ed.on('selectionUpdate', () => {
  placeBubble();
  const sel = ed.state.selection;
  for (const v of codeViews) v.caret(sel);
});
ed.on('blur', () => setTimeout(() => { if (!bubble.contains(document.activeElement)) hideBubble(); }, 120));
ed.on('focus', placeBubble);
addEventListener('scroll', () => { if (bubble.classList.contains('open')) placeBubble(); }, { passive: true });

// ---------------------------------------------------------------- / for blocks
const BLOCKS = [
  { k: 'Heading 1', ic: 'H1', md: '#', run: (c) => c.setHeading({ level: 1 }) },
  { k: 'Heading 2', ic: 'H2', md: '##', run: (c) => c.setHeading({ level: 2 }) },
  { k: 'Heading 3', ic: 'H3', md: '###', run: (c) => c.setHeading({ level: 3 }) },
  { k: 'Bulleted list', ic: '•', md: '-', run: (c) => c.toggleBulletList() },
  { k: 'Numbered list', ic: '1.', md: '1.', run: (c) => c.toggleOrderedList() },
  { k: 'To-do list', ic: '☐', md: '- [ ]', run: (c) => c.toggleTaskList() },
  { k: 'Quote', ic: '“', md: '>', run: (c) => c.toggleBlockquote() },
  { k: 'Code block', ic: ICON.code, md: '```', run: (c) => c.toggleCodeBlock() },
  { k: 'Diagram', ic: '◇', md: 'mermaid', run: (c) => c.setCodeBlock({ language: 'mermaid' }).insertContent('flowchart LR\n  A --> B') },
  { k: 'Table', ic: '▦', md: '', run: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
  { k: 'Divider', ic: '—', md: '---', run: (c) => c.setHorizontalRule() },
];
const slash = document.createElement('div');
slash.className = 'pe-slash';
wrap.appendChild(slash);
let slashState = null;
function slashCheck() {
  if (!data.writable) return;
  const { $from, empty: none } = ed.state.selection;
  const text = $from.parent.textContent;
  if (!none || $from.parent.type.name !== 'paragraph' || !text.startsWith('/') || $from.parentOffset !== text.length || text.length > 24) return closeSlash();
  const q = text.slice(1).toLowerCase();
  const items = BLOCKS.filter((b) => b.k.toLowerCase().includes(q));
  slashState = { items, i: slashState ? Math.min(slashState.i, Math.max(0, items.length - 1)) : 0, start: $from.start(), end: $from.pos };
  const c = ed.view.coordsAtPos($from.pos), box = wrap.getBoundingClientRect();
  slash.style.left = (c.left - box.left - 4) + 'px';
  slash.style.top = (c.bottom - box.top + 8) + 'px';
  paintSlash();
  slash.classList.add('open');
}
function paintSlash() {
  const s = slashState;
  slash.innerHTML = s.items.length
    ? s.items.map((b, i) => '<button data-i="' + i + '" class="' + (i === s.i ? 'on' : '') + '"><span class="ic">' + b.ic + '</span>' + esc(b.k) + '<small>' + esc(b.md) + '</small></button>').join('')
    : '<div class="none">No blocks match</div>';
}
function closeSlash() { slashState = null; slash.classList.remove('open'); }
function applySlash(i) {
  const s = slashState, b = s && s.items[i];
  closeSlash();
  if (b) b.run(ed.chain().focus().deleteRange({ from: s.start, to: s.end })).run();
}
slash.addEventListener('mousedown', (e) => e.preventDefault());
slash.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) applySlash(Number(b.dataset.i)); });
col.addEventListener('keydown', (e) => {
  if (slashState) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      const n = slashState.items.length;
      if (n) { slashState.i = (slashState.i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; paintSlash(); }
    } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); applySlash(slashState.i); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSlash(); }
    return;
  }
  // ⌘⌥M comments on the selection, as in Google Docs.
  if ((e.metaKey || e.ctrlKey) && e.altKey && e.code === 'KeyM') { e.preventDefault(); startComment(); }
  // ⌘S saves now (it saves on its own anyway).
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); sendText(true); post({ type: 'page-flush' }); }
}, true);
// The viewer's own shortcuts (⌘1–9, ⌘K) still work while typing here.
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); post({ type: 'key', key: 'find' }); }
}, true);

new ResizeObserver(() => layout()).observe(col);
addEventListener('resize', layout);
// A new blank page: the caret waits in the title, ready to type. A frame can't take focus on
// its own, so the viewer focuses it and answers page-focus.
const blank = !!data.writable && !ed.state.doc.textContent.trim();
// WebKit can hand focus to this frame late, or to its <body> and not the editor, when it's
// nested in panes; so keep trying for a moment, and a key typed on the body still lands.
function takeFocus(tries = 12) {
  try { window.focus(); } catch {}
  ed.commands.focus('start');
  if (tries > 0 && document.activeElement !== ed.view.dom) setTimeout(() => takeFocus(tries - 1), 120);
}
if (blank) {
  takeFocus();
  addEventListener('keydown', function first(e) {
    if (ed.view.dom.contains(document.activeElement) || e.target !== document.body) return;
    removeEventListener('keydown', first, true);
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    ed.commands.focus('start');
    if (e.key.length === 1) ed.commands.insertContent(e.key);
  }, true);
}
post({ type: 'page-ready', blank });
window.__pe = { editor: ed, markdownNow, startComment };
