/**
 * How a Markdown Page looks: Inter at a reading size, quiet headings, soft code, rounded
 * tables, in light and dark. The same rules style the read-only page (marked's HTML straight
 * in <body>) and the editor (page-editor/editor.mjs), so a page looks the same either way.
 */

const FONTS = '/__arteffect/vendor/page-editor/fonts/';
/** Changes with each viewer start, so a rebuilt editor is never served from the browser's cache. */
const BOOT = Date.now().toString(36);

const FACES = `
@font-face { font-family: "AF Inter"; src: url(${FONTS}inter.woff2) format("woff2"); font-weight: 100 900; font-style: normal; font-display: swap; }
@font-face { font-family: "AF Inter"; src: url(${FONTS}inter-italic.woff2) format("woff2"); font-weight: 100 900; font-style: italic; font-display: swap; }
@font-face { font-family: "AF Mono"; src: url(${FONTS}mono.woff2) format("woff2"); font-weight: 100 800; font-display: swap; }`;

const VARS = `
:root { color-scheme: light dark;
  --pg-bg: #ffffff; --pg-fg: #1f1f1e; --pg-soft: #3d3d3a; --pg-muted: #8a8985; --pg-faint: #b9b8b3;
  --pg-hair: rgba(20,20,18,.09); --pg-hair2: rgba(20,20,18,.14); --pg-fill: rgba(20,20,18,.045); --pg-fill2: rgba(20,20,18,.08);
  --pg-accent: #6d5ef0; --pg-accent-soft: rgba(109,94,240,.12); --pg-link: #5b4be0;
  --pg-code-bg: rgba(20,20,18,.05); --pg-code-fg: #c2410c; --pg-pre: #f7f7f5; --pg-hl: rgba(250,230,80,.45);
  --pg-mark: rgba(109,94,240,.11); --pg-mark-on: rgba(109,94,240,.24); --pg-mark-line: rgba(109,94,240,.85);
  --pg-card: #ffffff; --pg-shadow: 0 1px 2px rgba(0,0,0,.05), 0 6px 20px -6px rgba(0,0,0,.14), 0 0 0 .5px rgba(0,0,0,.08); --pg-sel: rgba(109,94,240,.2); }
@media (prefers-color-scheme: dark) { :root {
  --pg-bg: #1c1c1e; --pg-fg: #e9e8e4; --pg-soft: #cfcdc7; --pg-muted: #8e8c86; --pg-faint: #5d5b57;
  --pg-hair: rgba(255,255,255,.08); --pg-hair2: rgba(255,255,255,.13); --pg-fill: rgba(255,255,255,.05); --pg-fill2: rgba(255,255,255,.09);
  --pg-accent: #a093ff; --pg-accent-soft: rgba(160,147,255,.16); --pg-link: #b2a8ff;
  --pg-code-bg: rgba(255,255,255,.07); --pg-code-fg: #fdba74; --pg-pre: #242426; --pg-hl: rgba(250,214,60,.26);
  --pg-mark: rgba(160,147,255,.14); --pg-mark-on: rgba(160,147,255,.3); --pg-mark-line: rgba(160,147,255,.9);
  --pg-card: #262628; --pg-shadow: 0 1px 2px rgba(0,0,0,.3), 0 10px 28px -8px rgba(0,0,0,.6), 0 0 0 .5px rgba(255,255,255,.1); --pg-sel: rgba(160,147,255,.3); } }
html { background: var(--pg-bg); }
body { margin: 0; background: var(--pg-bg); color: var(--pg-soft); font-family: "AF Inter", -apple-system, system-ui, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }
::selection { background: var(--pg-sel); }`;

/** The type: every rule under `s`, the element that holds the page's blocks. */
function docCss(s: string): string {
  return `
${s} { font-size: 16.5px; line-height: 1.72; color: var(--pg-soft); letter-spacing: -0.006em; font-feature-settings: "cv11", "ss01", "ss03"; overflow-wrap: break-word; }
${s} > * + * { margin-top: 0.9em; }
${s} p { margin: 0; }
${s} p + p { margin-top: 0.85em; }
${s} h1, ${s} h2, ${s} h3, ${s} h4, ${s} h5, ${s} h6 { color: var(--pg-fg); margin: 0; font-weight: 700; letter-spacing: -0.022em; border: 0; padding: 0; }
${s} h1 { font-size: 2.15em; line-height: 1.15; letter-spacing: -0.03em; margin-bottom: 0.35em; }
${s} > h1:first-child { margin-top: 0; }
${s} h2 { font-size: 1.5em; line-height: 1.3; margin-top: 1.7em; }
${s} h3 { font-size: 1.2em; line-height: 1.4; margin-top: 1.45em; font-weight: 650; }
${s} h4, ${s} h5, ${s} h6 { font-size: 1em; margin-top: 1.3em; font-weight: 650; }
${s} h5, ${s} h6 { color: var(--pg-muted); }
${s} h2 + *, ${s} h3 + *, ${s} h4 + * { margin-top: 0.5em; }
${s} strong { color: var(--pg-fg); font-weight: 650; }
${s} a { color: var(--pg-link); text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--pg-link) 35%, transparent); text-underline-offset: 3px; text-decoration-thickness: 1px; }
${s} a:hover { text-decoration-color: var(--pg-link); }
${s} code { font-family: "AF Mono", ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.84em; padding: 0.14em 0.36em; border-radius: 5px; background: var(--pg-code-bg); color: var(--pg-code-fg); font-variant-ligatures: none; }
${s} pre { margin: 1.2em 0; padding: 16px 18px; border-radius: 10px; background: var(--pg-pre); box-shadow: inset 0 0 0 .5px var(--pg-hair); overflow-x: auto; }
${s} pre code { padding: 0; background: none; color: var(--pg-fg); font-size: 13.5px; line-height: 1.65; white-space: pre; }
${s} pre.mermaid { background: none; box-shadow: none; text-align: center; }
${s} blockquote { margin: 1.1em 0; padding: 2px 0 2px 18px; border-left: 3px solid var(--pg-accent); color: var(--pg-soft); }
${s} mark { background: var(--pg-hl); color: inherit; border-radius: 3px; padding: 0 2px; }
${s} hr { border: 0; height: 1px; background: var(--pg-hair2); margin: 2.2em 0; }
${s} img { max-width: 100%; border-radius: 8px; }
${s} ul, ${s} ol { margin: 0.6em 0; padding-left: 1.5em; }
${s} li { padding-left: 0.2em; }
${s} li > p { margin: 0; }
${s} li + li { margin-top: 0.28em; }
${s} li > ul, ${s} li > ol { margin: 0.28em 0; }
${s} ul > li::marker { color: var(--pg-faint); }
${s} ol > li::marker { color: var(--pg-muted); font-variant-numeric: tabular-nums; font-size: 0.95em; }
${s} li:has(> input[type="checkbox"]) { list-style: none; margin-left: -1.3em; }
${s} li > input[type="checkbox"] { margin: 0 8px 0 0; vertical-align: -1px; accent-color: var(--pg-accent); }
${s} ul[data-type="taskList"] { list-style: none; padding-left: 0.15em; }
${s} ul[data-type="taskList"] li { display: flex; gap: 10px; align-items: flex-start; padding-left: 0; }
${s} ul[data-type="taskList"] li > label { flex: none; margin-top: 0.32em; user-select: none; }
${s} ul[data-type="taskList"] li > div { flex: 1; min-width: 0; }
${s} ul[data-type="taskList"] input { appearance: none; -webkit-appearance: none; width: 17px; height: 17px; margin: 0; border-radius: 5px; border: 1.5px solid var(--pg-faint); background: transparent; cursor: pointer; display: grid; place-items: center; transition: background .15s, border-color .15s; }
${s} ul[data-type="taskList"] input:hover { border-color: var(--pg-accent); }
${s} ul[data-type="taskList"] input:checked { background: var(--pg-accent); border-color: var(--pg-accent); }
${s} ul[data-type="taskList"] input:checked::after { content: ""; width: 8px; height: 4.5px; border: 2px solid #fff; border-top: 0; border-right: 0; transform: translateY(-1px) rotate(-45deg); }
${s} ul[data-type="taskList"] li[data-checked="true"] > div { color: var(--pg-muted); text-decoration: line-through; text-decoration-color: var(--pg-faint); }
${s} .tableWrapper { margin: 1.3em 0; overflow-x: auto; }
${s} table { border-collapse: separate; border-spacing: 0; width: 100%; font-size: 14.5px; line-height: 1.5; border-radius: 10px; box-shadow: 0 0 0 1px var(--pg-hair2); overflow: hidden; margin: 1.3em 0; }
${s} .tableWrapper table { margin: 0; }
${s} th, ${s} td { padding: 9px 14px; text-align: left; vertical-align: top; border: 0; border-bottom: 1px solid var(--pg-hair); border-right: 1px solid var(--pg-hair); position: relative; }
${s} tr > *:last-child { border-right: 0; }
${s} tr:last-child > td { border-bottom: 0; }
${s} th { background: var(--pg-fill); color: var(--pg-fg); font-weight: 600; font-size: 13.5px; }
${s} th p, ${s} td p { margin: 0; }`;
}

/** The read-only page: marked's HTML straight in <body>, so comment selectors stay as they were. */
export const PAGE_STYLE = FACES + VARS + `
body { max-width: 700px; margin: 0 auto; padding: 64px 32px 120px; }` + docCss('body');

/** The editor page: the document in .pe-doc, comment threads in the margin, a selection bubble, the / menu. */
export const EDITOR_STYLE = FACES + VARS + docCss('.pe-doc') + `
.pe-wrap { position: relative; min-height: 100vh; padding: 64px 0 40vh; box-sizing: border-box; }
.pe-col { width: min(700px, calc(100vw - 64px)); margin: 0 auto; }
body.pe-railed .pe-col { margin-left: max(32px, calc((100vw - 1016px) / 2)); }
@media (min-width: 1332px) { body.pe-railed .pe-col { margin-left: auto; } }
.pe-doc { outline: none; caret-color: var(--pg-accent); min-height: 40vh; }
.pe-doc a { cursor: text; }
.pe-doc p.is-empty::before, .pe-doc h1.is-empty::before, .pe-doc h2.is-empty::before, .pe-doc h3.is-empty::before { content: attr(data-placeholder); color: var(--pg-faint); pointer-events: none; float: left; height: 0; }
.pe-doc .selectedCell::after { content: ""; position: absolute; inset: 0; background: var(--pg-sel); pointer-events: none; }
.pe-doc img.ProseMirror-selectednode, .pe-doc hr.ProseMirror-selectednode { outline: 2px solid var(--pg-accent); outline-offset: 2px; }
.pe-doc .pe-cm { background: var(--pg-mark); border-bottom: 1.5px solid color-mix(in srgb, var(--pg-mark-line) 45%, transparent); border-radius: 2px; cursor: pointer; transition: background .15s; }
.pe-doc .pe-cm.on { background: var(--pg-mark-on); border-bottom-color: var(--pg-mark-line); }
.pe-doc .pe-cmb { position: relative; cursor: pointer; }
.pe-doc .pe-cmb::after { content: ""; position: absolute; left: -16px; top: 0.3em; bottom: 0.3em; width: 3px; border-radius: 2px; background: var(--pg-mark-line); opacity: .5; }
.pe-doc .pe-cmb.on::after { opacity: 1; }
.pe-doc .pe-cmb.on { background: var(--pg-mark); border-radius: 4px; box-shadow: 0 0 0 4px var(--pg-mark); }

.pe-code { position: relative; margin: 1.2em 0; }
.pe-code pre { margin: 0; }
.pe-lang { position: absolute; top: 8px; right: 12px; font: 11px/1 "AF Inter", system-ui, sans-serif; color: var(--pg-faint); user-select: none; pointer-events: none; }
.pe-diagram { display: none; }
.pe-code.mermaid .pe-diagram { display: block; text-align: center; padding: 8px 0; cursor: text; border-radius: 10px; }
.pe-code.mermaid .pe-diagram:hover { box-shadow: 0 0 0 1px var(--pg-hair2); }
.pe-code.mermaid .pe-diagram svg { max-width: 100%; height: auto; }
.pe-code.mermaid .pe-diagram.bad::before { content: "This diagram has a mistake. Click to edit it."; color: var(--pg-muted); font-size: 13px; }
.pe-code.mermaid .pe-diagram.bad svg { display: none; }
.pe-code.mermaid pre { display: none; }
.pe-code.mermaid.editing pre { display: block; }
.pe-code.mermaid.editing .pe-diagram { opacity: .55; }
.pe-code:not(.mermaid) .pe-lang:empty { display: none; }

.pe-bubble { position: absolute; z-index: 8; display: none; align-items: center; gap: 1px; padding: 4px; border-radius: 11px; background: var(--pg-card); box-shadow: var(--pg-shadow); transform: translate(-50%, -100%); font: 13px "AF Inter", system-ui, sans-serif; }
.pe-bubble.open { display: flex; animation: pe-bub .12s ease-out; }
.pe-bubble.below { transform: translate(-50%, 0); }
.pe-bubble.below.open { animation-name: pe-bub-down; }
@keyframes pe-bub { from { opacity: 0; transform: translate(-50%, calc(-100% + 4px)); } }
@keyframes pe-bub-down { from { opacity: 0; transform: translate(-50%, -4px); } }
.pe-bubble button { height: 30px; min-width: 30px; padding: 0 7px; display: flex; align-items: center; justify-content: center; gap: 6px; border: 0; border-radius: 7px; background: none; color: var(--pg-soft); font: inherit; cursor: pointer; }
.pe-bubble button:hover { background: var(--pg-fill); color: var(--pg-fg); }
.pe-bubble button.on { color: var(--pg-accent); background: var(--pg-accent-soft); }
.pe-bubble button svg { width: 16px; height: 16px; }
.pe-bubble button.cmt { font-weight: 500; color: var(--pg-fg); padding: 0 10px 0 8px; }
.pe-bubble .sep { width: 1px; height: 18px; background: var(--pg-hair2); margin: 0 3px; }

.pe-slash { position: absolute; z-index: 9; width: 250px; max-height: 330px; overflow: auto; padding: 5px; border-radius: 11px; background: var(--pg-card); box-shadow: var(--pg-shadow); display: none; font: 13.5px "AF Inter", system-ui, sans-serif; }
.pe-slash.open { display: block; animation: pe-pop .12s ease-out; }
@keyframes pe-pop { from { opacity: 0; transform: translateY(-3px); } }
.pe-slash button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 8px; border: 0; background: none; color: var(--pg-fg); font: inherit; text-align: left; border-radius: 7px; cursor: pointer; }
.pe-slash button .ic { width: 28px; height: 28px; border-radius: 7px; display: grid; place-items: center; background: var(--pg-fill); color: var(--pg-soft); font-size: 12.5px; font-weight: 600; }
.pe-slash button .ic svg { width: 15px; height: 15px; }
.pe-slash button small { margin-left: auto; color: var(--pg-faint); font: 12px "AF Mono", monospace; }
.pe-slash button.on { background: var(--pg-fill2); }
.pe-slash .none { padding: 8px 10px; color: var(--pg-muted); }

.pe-rail { position: absolute; top: 0; width: 268px; font: 13px "AF Inter", system-ui, sans-serif; }
.pe-rail:empty { display: none; }
.pe-thread { position: absolute; left: 0; width: 268px; box-sizing: border-box; padding: 12px 13px; border-radius: 12px; background: var(--pg-card); box-shadow: 0 0 0 .5px var(--pg-hair2); transition: top .22s cubic-bezier(.3,.7,.2,1), transform .22s, box-shadow .15s, opacity .18s; cursor: pointer; }
.pe-rail.over .pe-thread:not(.on) { opacity: .92; }
.pe-thread:hover { box-shadow: 0 0 0 .5px var(--pg-hair2), 0 2px 10px -4px rgba(0,0,0,.15); }
.pe-thread.on { box-shadow: var(--pg-shadow); transform: translateX(-10px); cursor: default; }
.pe-rail.over .pe-thread.on { transform: none; }
.pe-thread.gone { opacity: 0; transform: translateX(14px); }
.pe-thread.ask { box-shadow: 0 0 0 1px color-mix(in srgb, var(--pg-accent) 45%, transparent); }
.pe-thread .msg + .msg { margin-top: 11px; }
.pe-thread .who { display: flex; align-items: center; gap: 7px; font-size: 12.5px; padding-right: 28px; }
.pe-thread .who b { font-weight: 600; color: var(--pg-fg); }
.pe-thread .who time { color: var(--pg-faint); font-size: 11.5px; }
.pe-thread .av { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-size: 9.5px; font-weight: 700; color: #fff; flex: none; }
.pe-thread .av.ag { background: var(--pg-fill2); color: var(--pg-fg); }
.pe-thread .av img { width: 13px; height: 13px; }
.pe-thread .msg .mt { margin: 5px 0 0 27px; font-size: 13.5px; line-height: 1.5; color: var(--pg-soft); overflow-wrap: anywhere; }
.pe-thread .mt > :first-child { margin-top: 0; }
.pe-thread .mt > :last-child { margin-bottom: 0; }
.pe-thread .mt p, .pe-thread .mt ul, .pe-thread .mt ol, .pe-thread .mt pre, .pe-thread .mt blockquote, .pe-thread .mt .md-table { margin: 0 0 6px; }
.pe-thread .mt h1, .pe-thread .mt h2, .pe-thread .mt h3, .pe-thread .mt h4, .pe-thread .mt h5, .pe-thread .mt h6 { margin: 8px 0 4px; font-size: 1em; font-weight: 600; line-height: inherit; color: var(--pg-fg); }
.pe-thread .mt ul, .pe-thread .mt ol { padding-left: 18px; }
.pe-thread .mt li > ul, .pe-thread .mt li > ol { margin: 2px 0 0; }
.pe-thread .mt code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.88em; padding: 1px 4px; border-radius: 4px; background: var(--pg-code-bg); }
.pe-thread .mt pre { padding: 7px 9px; border-radius: 7px; background: var(--pg-pre); overflow-x: auto; white-space: pre; overflow-wrap: normal; line-height: 1.4; }
.pe-thread .mt pre code { padding: 0; background: none; font-size: 12px; }
.pe-thread .mt blockquote { padding-left: 9px; border-left: 2px solid var(--pg-hair2); }
.pe-thread .mt hr { margin: 8px 0; border: 0; border-top: 1px solid var(--pg-hair); }
.pe-thread .mt a { color: var(--pg-link); }
.pe-thread .mt .md-table { overflow-x: auto; }
.pe-thread .mt table { border-collapse: collapse; font-size: 0.93em; }
.pe-thread .mt th, .pe-thread .mt td { padding: 3px 8px; border: 1px solid var(--pg-hair2); text-align: left; vertical-align: top; }
.pe-thread:not(.on) .msg.mid { display: none; }
.pe-thread .more { display: none; margin: 8px 0 0 27px; font-size: 12px; color: var(--pg-muted); }
.pe-thread:not(.on) .more.has { display: block; }
.pe-thread .acts { position: absolute; top: 9px; right: 9px; display: flex; opacity: 0; transition: opacity .15s; }
.pe-thread:hover .acts, .pe-thread.on .acts { opacity: 1; }
.pe-thread .acts button { width: 26px; height: 26px; border: 0; border-radius: 7px; display: grid; place-items: center; background: none; color: var(--pg-muted); cursor: pointer; }
.pe-thread .acts button:hover { background: var(--pg-fill); color: var(--pg-fg); }
.pe-thread .acts svg { width: 15px; height: 15px; }
.pe-thread .working { display: flex; align-items: center; gap: 4px; margin: 10px 0 0 27px; font-size: 12.5px; color: var(--pg-muted); }
.pe-thread .working span { margin-left: 4px; }
.pe-thread .working i { width: 4px; height: 4px; border-radius: 50%; background: currentColor; animation: pe-dot 1.2s infinite; }
.pe-thread .working i:nth-child(2) { animation-delay: .15s; } .pe-thread .working i:nth-child(3) { animation-delay: .3s; }
@keyframes pe-dot { 30% { opacity: .2; } }
.pe-thread .reply { display: none; margin-top: 11px; }
.pe-thread.on .reply, .pe-thread.new .reply { display: block; }
.pe-thread.new .reply { margin-top: 0; }
.pe-thread .box { display: flex; align-items: flex-end; gap: 6px; padding: 6px 6px 6px 11px; border-radius: 10px; box-shadow: inset 0 0 0 1px var(--pg-hair2); background: var(--pg-bg); transition: box-shadow .15s; }
.pe-thread .box:focus-within { box-shadow: inset 0 0 0 1.5px var(--pg-accent); }
.pe-thread textarea { flex: 1; min-width: 0; border: 0; outline: 0; resize: none; background: none; color: var(--pg-fg); font: inherit; font-size: 13.5px; line-height: 1.45; padding: 3px 0; height: 23px; max-height: 160px; }
.pe-thread textarea::placeholder { color: var(--pg-faint); }
.pe-thread .send { width: 26px; height: 26px; flex: none; border: 0; border-radius: 50%; display: grid; place-items: center; background: var(--pg-fill2); color: var(--pg-muted); cursor: default; transition: background .15s, color .15s; }
.pe-thread .send svg { width: 14px; height: 14px; }
.pe-thread .send.ready { background: var(--pg-accent); color: #fff; cursor: pointer; }
.pe-thread .to { margin: 7px 2px 0; font-size: 11.5px; color: var(--pg-muted); }
.pe-thread .to b { color: var(--pg-soft); font-weight: 500; }`;

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/**
 * A Markdown page you can type into. `preview` is the page already rendered, shown until the
 * editor has loaded (so opening a page never flashes blank).
 */
export function editorPage(title: string, source: string, entry: string, preview: string, writable: boolean): string {
  // Safe inside <script>: no "</", and no line or paragraph separators (U+2028, U+2029).
  const data = JSON.stringify({ source, entry, writable }).replace(/</g, '\\u003c').split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><style>${EDITOR_STYLE}</style></head>` +
    `<body><div class="pe-wrap" id="pe-wrap"><div class="pe-col" id="pe-col"><div class="pe-doc">${preview}</div></div><div class="pe-rail" id="pe-rail"></div></div>` +
    `<script type="application/json" id="pe-data">${data}</script><script src="/__arteffect/vendor/page-editor/editor.js?v=${BOOT}"></script></body></html>`;
}
