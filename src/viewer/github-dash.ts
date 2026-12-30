/**
 * The GitHub Dashboard: a project's pull requests and issues in a workbench pane (src/github.ts
 * fetches them through the person's gh). It is listed as a pseudo-exhibit of type 'github', so
 * it opens, splits and tabs like an exhibit; select() hands its id to ghShow instead of framing
 * a page.
 *
 * A list on the left (Pull requests / Issues, Open / Closed, a filter) and the one picked on the
 * right: its state, branch, labels, checks, text, files and conversation, with what can be done
 * to it (comment, close or reopen, mark ready, merge, a new issue). A narrow pane shows one at a
 * time, with a back button.
 *
 * Runs inside the viewer's page script with its globals (state, $, esc, api, post, toast, ago,
 * toHost, paintTabs, writeHash...). A String.raw template: never a dollar sign followed by a brace.
 */

export const GH_CSS = /* css */ `
  .ghd { --gh-open: #1a7f37; --gh-merged: #8250df; --gh-closed: #cf222e; --gh-draft: var(--faint); container-type: inline-size; }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .ghd { --gh-open: #3fb950; --gh-merged: #a371f7; --gh-closed: #f85149; } }
  :root[data-theme="dark"] .ghd { --gh-open: #3fb950; --gh-merged: #a371f7; --gh-closed: #f85149; }
  .ghd button { font: inherit; }
  .gh-head { flex: none; display: flex; align-items: center; gap: 10px; padding: 9px 12px 9px 16px; box-shadow: inset 0 -0.5px 0 var(--hair); }
  .gh-repo { display: inline-flex; align-items: center; gap: 8px; min-width: 0; color: var(--fg); font-weight: 600; font-size: 13px; text-decoration: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .gh-repo:hover { text-decoration: underline; }
  .gh-repo svg { flex: none; }
  .gh-head .grow { flex: 1; }
  .gh-tabs .n { margin-left: 6px; padding: 0 6px; border-radius: 9px; background: var(--tint); color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
  .gh-tabs button { display: inline-flex; align-items: center; gap: 6px; }
  .gh-tabs button svg { width: 14px; height: 14px; }
  .gh-btn { all: unset; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 28px; padding: 0 10px; border-radius: 7px; color: var(--soft); font-size: 12.5px; white-space: nowrap; cursor: default; box-shadow: inset 0 0 0 1px var(--line); transition: background-color 150ms var(--fade), color 150ms var(--fade); }
  .gh-btn:hover { background: var(--row-hover); color: var(--fg); }
  .gh-btn:focus-visible { box-shadow: inset 0 0 0 1px var(--line), 0 0 0 2px var(--accent); }
  .gh-btn.ib { width: 28px; padding: 0; box-shadow: none; }
  .gh-btn.pri { background: var(--gh-open); color: #fff; box-shadow: none; font-weight: 500; }
  .gh-btn.pri:hover { background: color-mix(in srgb, var(--gh-open) 88%, #000); color: #fff; }
  .gh-btn.warn { color: var(--gh-closed); }
  .gh-btn.sure { background: var(--gh-closed); color: #fff; box-shadow: none; }
  .gh-btn[aria-disabled="true"] { opacity: .5; pointer-events: none; }
  .gh-btn.spin svg { animation: gh-spin 900ms linear infinite; }
  @keyframes gh-spin { to { transform: rotate(360deg); } }
  .gh-body { flex: 1; min-height: 0; display: flex; }
  .gh-list { flex: none; width: min(420px, 44%); display: flex; flex-direction: column; min-height: 0; box-shadow: inset -0.5px 0 0 var(--hair); }
  .gh-filter { flex: none; display: flex; align-items: center; gap: 8px; padding: 10px 12px 8px; }
  .gh-filter input { flex: 1; min-width: 0; height: 28px; box-sizing: border-box; padding: 0 9px; border: 0; border-radius: 7px; background: var(--hover); color: var(--fg); font: inherit; font-size: 12.5px; outline: none; }
  .gh-filter input:focus { box-shadow: 0 0 0 1.5px var(--accent); }
  .gh-rows { flex: 1; min-height: 0; overflow: auto; margin: 0; padding: 2px 6px 12px; list-style: none; scrollbar-width: thin; }
  .gh-row { all: unset; box-sizing: border-box; width: 100%; display: grid; grid-template-columns: 18px 1fr auto; column-gap: 8px; row-gap: 3px; padding: 8px 10px; border-radius: 8px; cursor: default; }
  .gh-row:hover { background: var(--row-hover); }
  .gh-row[aria-current="true"] { background: var(--sel); }
  .gh-row:focus-visible { box-shadow: inset 0 0 0 1.5px var(--accent); }
  .gh-row .si { grid-row: 1 / span 2; padding-top: 1px; }
  .gh-row .t { min-width: 0; color: var(--fg); font-size: 13px; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gh-row .t .num { color: var(--faint); margin-right: 6px; font-variant-numeric: tabular-nums; }
  .gh-row .side { display: inline-flex; align-items: center; gap: 6px; color: var(--faint); font-size: 11.5px; }
  .gh-row .m { grid-column: 2 / span 2; display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; min-width: 0; color: var(--faint); font-size: 11.5px; }
  .gh-row .m .who { color: var(--muted); }
  .si { display: inline-flex; width: 16px; height: 16px; }
  .si svg { width: 16px; height: 16px; }
  .si.open { color: var(--gh-open); } .si.merged { color: var(--gh-merged); } .si.closed { color: var(--gh-closed); } .si.draft, .si.notplanned { color: var(--gh-draft); } .si.done { color: var(--gh-merged); }
  .gh-ck { display: inline-flex; } .gh-ck svg { width: 13px; height: 13px; }
  .gh-ck.passed { color: var(--gh-open); } .gh-ck.failed { color: var(--gh-closed); } .gh-ck.pending { color: #bf8700; } .gh-ck.skipped, .gh-ck.neutral { color: var(--faint); }
  .gh-lab { display: inline-flex; align-items: center; height: 18px; padding: 0 7px; border-radius: 9px; font-size: 11px; font-weight: 500; white-space: nowrap; background: color-mix(in srgb, var(--lc) 18%, transparent); color: color-mix(in srgb, var(--lc) 62%, var(--fg)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--lc) 30%, transparent); }
  .gh-note { padding: 28px 18px; color: var(--muted); font-size: 13px; text-align: center; line-height: 1.5; }
  .gh-note b { display: block; margin-bottom: 4px; color: var(--fg); font-weight: 600; }
  .gh-more { padding: 10px; color: var(--faint); font-size: 11.5px; text-align: center; }
  .gh-detail { flex: 1; min-width: 0; min-height: 0; overflow: auto; scrollbar-width: thin; }
  .gh-in { max-width: 860px; padding: 20px 24px 40px; }
  .gh-back { display: none; margin: -6px 0 10px -6px; }
  .gh-in h2 { margin: 0 0 10px; font-size: 19px; font-weight: 600; line-height: 1.3; letter-spacing: -0.01em; color: var(--fg); }
  .gh-in h2 .num { color: var(--faint); font-weight: 400; }
  .gh-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; color: var(--muted); font-size: 12.5px; }
  .gh-pill { display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 10px 0 8px; border-radius: 12px; color: #fff; font-size: 12.5px; font-weight: 500; }
  .gh-pill svg { width: 14px; height: 14px; }
  .gh-pill.open { background: var(--gh-open); } .gh-pill.merged { background: var(--gh-merged); } .gh-pill.closed { background: var(--gh-closed); } .gh-pill.draft, .gh-pill.notplanned { background: var(--faint); } .gh-pill.done { background: var(--gh-merged); }
  .gh-av { width: 18px; height: 18px; border-radius: 50%; vertical-align: middle; background: var(--tint); }
  .gh-av.lg { width: 24px; height: 24px; }
  .gh-br { margin-top: 10px; display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; color: var(--muted); font-size: 12px; }
  .gh-br code { padding: 1px 6px; border-radius: 5px; background: var(--tint); color: var(--soft); font: 11.5px ui-monospace, SFMono-Regular, Menlo, monospace; word-break: break-all; }
  .gh-add { color: var(--gh-open); font-variant-numeric: tabular-nums; } .gh-del { color: var(--gh-closed); font-variant-numeric: tabular-nums; }
  .gh-labs { margin-top: 10px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  button.gh-lab { border: 0; margin: 0; font-family: inherit; cursor: default; }
  button.gh-lab:hover { background: color-mix(in srgb, var(--lc) 28%, transparent); }
  button.gh-lab:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .gh-labs .gh-btn.lb { height: 22px; padding: 0 7px; font-size: 11.5px; color: var(--muted); }
  .gh-lp { margin-top: 8px; border-radius: 10px; background: var(--panel); box-shadow: inset 0 0 0 1px var(--line); overflow: hidden; }
  .gh-lp input[type="search"] { display: block; width: 100%; height: 30px; box-sizing: border-box; padding: 0 10px; border: 0; background: transparent; color: var(--fg); font: inherit; font-size: 12.5px; outline: none; box-shadow: inset 0 -1px 0 var(--line); }
  .gh-lp ul { list-style: none; margin: 0; padding: 4px; max-height: 240px; overflow: auto; scrollbar-width: thin; }
  .gh-lp li label { display: flex; align-items: center; gap: 8px; padding: 5px 6px; border-radius: 6px; color: var(--fg); font-size: 12.5px; cursor: default; }
  .gh-lp li label:hover { background: var(--row-hover); }
  .gh-lp li input { margin: 0; accent-color: var(--accent); }
  .gh-lp .dot { flex: none; width: 10px; height: 10px; border-radius: 50%; background: var(--lc); box-shadow: inset 0 0 0 1px rgba(0,0,0,.15); }
  .gh-lp .ds { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--faint); font-size: 11.5px; }
  .gh-lp .gh-load, .gh-lp .gh-err { margin: 0; padding: 10px; font-size: 12px; }
  .gh-sec { margin-top: 22px; }
  .gh-sh { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; color: var(--muted); font-size: 12px; font-weight: 500; }
  .gh-sum { all: unset; box-sizing: border-box; width: 100%; display: flex; align-items: center; gap: 8px; padding: 7px 8px; margin: 0 -8px; border-radius: 7px; color: var(--soft); font-size: 13px; cursor: default; }
  .gh-sum:hover { background: var(--row-hover); }
  .gh-sum .grow { flex: 1; }
  .gh-sum .chev { display: inline-flex; color: var(--faint); transition: transform 200ms var(--move); }
  .gh-sum[aria-expanded="true"] .chev { transform: rotate(180deg); }
  .gh-checks { margin: 4px 0 0; padding: 0; list-style: none; }
  .gh-checks li { display: flex; align-items: center; gap: 8px; padding: 5px 0; font-size: 12.5px; color: var(--soft); }
  .gh-checks li .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gh-checks li .nt { color: var(--faint); }
  .gh-checks li.wf { margin-top: 6px; color: var(--fg); font-weight: 500; }
  .gh-checks li.wf:first-child { margin-top: 0; }
  .gh-checks li.in { padding-left: 22px; }
  .gh-checks li.failed .nm { color: var(--fg); }
  .gh-checks li.skipped, .gh-checks li.neutral { opacity: .7; }
  .gh-el { flex: none; color: var(--faint); font-size: 11.5px; font-variant-numeric: tabular-nums; }
  .gh-checks a { flex: none; width: 36px; text-align: right; }
  .gh-bar { display: flex; gap: 2px; height: 6px; margin: 2px 0 6px; border-radius: 3px; overflow: hidden; background: var(--tint); }
  .gh-bar i { display: block; min-width: 4px; }
  .gh-bar .passed { background: var(--gh-open); } .gh-bar .failed { background: var(--gh-closed); } .gh-bar .skipped { background: var(--faint); opacity: .5; }
  .gh-bar .pending { background: repeating-linear-gradient(-45deg, #bf8700 0 6px, color-mix(in srgb, #bf8700 55%, transparent) 6px 12px); background-size: 17px 100%; animation: gh-stripe 900ms linear infinite; }
  @keyframes gh-stripe { to { background-position: 17px 0; } }
  .gh-pulse svg { animation: gh-pulse 1.4s ease-in-out infinite; }
  @media (prefers-reduced-motion: reduce) { .gh-bar .pending, .gh-pulse svg, .gh-spark.on > span:first-child { animation: none; } }
  .gh-checks a, .gh-files a { color: var(--faint); font-size: 11.5px; }
  .gh-md { position: relative; color: var(--fg); font-size: 14px; line-height: 1.6; overflow-wrap: anywhere; }
  .gh-md.fold { max-height: 360px; overflow: hidden; }
  .gh-md.fold::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 64px; background: linear-gradient(transparent, var(--panel)); pointer-events: none; }
  .gh-md > :first-child { margin-top: 0; } .gh-md > :last-child { margin-bottom: 0; }
  .gh-md p, .gh-md ul, .gh-md ol, .gh-md pre, .gh-md blockquote, .gh-md table, .gh-md details { margin: 0 0 12px; }
  .gh-md h1, .gh-md h2, .gh-md h3, .gh-md h4 { margin: 18px 0 8px; font-size: 15px; font-weight: 600; line-height: 1.35; }
  .gh-md h1 { font-size: 18px; } .gh-md h2 { font-size: 16px; }
  .gh-md a { color: var(--accent); }
  .gh-md code { padding: 1px 5px; border-radius: 5px; background: var(--tint); font: 12.5px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .gh-md pre { padding: 10px 12px; border-radius: 8px; background: var(--hover); overflow: auto; }
  .gh-md pre code { padding: 0; background: none; }
  .gh-md blockquote { padding: 0 0 0 12px; color: var(--muted); box-shadow: inset 2px 0 0 var(--line); }
  .gh-md img { max-width: 100%; border-radius: 6px; }
  .gh-md table { border-collapse: collapse; display: block; overflow: auto; }
  .gh-md th, .gh-md td { padding: 5px 10px; border: 1px solid var(--line); }
  .gh-md ul, .gh-md ol { padding-left: 22px; }
  .gh-md hr { border: 0; height: 1px; background: var(--line); }
  .gh-md .empty { color: var(--faint); font-style: italic; }
  .gh-unfold { margin-top: 6px; }
  .gh-files { margin: 0; padding: 0; list-style: none; }
  .gh-files li { display: flex; align-items: center; gap: 10px; padding: 4px 0; font-size: 12.5px; }
  .gh-files .ct { flex: none; width: 14px; font: 600 11.5px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .gh-files .ct.A { color: var(--gh-open); } .gh-files .ct.M { color: #bf8700; } .gh-files .ct.D { color: var(--gh-closed); } .gh-files .ct.R { color: var(--accent); }
  .gh-files .p { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg); direction: rtl; text-align: left; }
  .gh-tl { margin: 0; padding: 0; list-style: none; }
  .gh-tl > li { padding: 12px 0; box-shadow: inset 0 -0.5px 0 var(--hair); }
  .gh-tl > li:last-child { box-shadow: none; }
  .gh-tl .hd { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; color: var(--muted); font-size: 12px; }
  .gh-tl .hd b { color: var(--fg); font-weight: 600; }
  .gh-rv { display: inline-flex; align-items: center; height: 18px; padding: 0 7px; border-radius: 9px; font-size: 11px; font-weight: 500; }
  .gh-rv.APPROVED { color: var(--gh-open); background: color-mix(in srgb, var(--gh-open) 14%, transparent); }
  .gh-rv.CHANGES_REQUESTED { color: var(--gh-closed); background: color-mix(in srgb, var(--gh-closed) 14%, transparent); }
  .gh-rv.COMMENTED, .gh-rv.DISMISSED { color: var(--muted); background: var(--tint); }
  .gh-box { margin-top: 22px; padding: 14px; border-radius: 10px; background: var(--ghost); box-shadow: inset 0 0 0 1px var(--line); }
  .gh-box + .gh-box { margin-top: 12px; }
  #ghLocal .gh-local { margin-top: 14px; }
  #ghLocal:empty { display: none; }
  .gh-box .st { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 12px; color: var(--fg); font-size: 13px; line-height: 1.45; }
  .gh-box .st small { display: block; color: var(--muted); font-size: 12px; }
  .gh-box .row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .gh-box .row .grow { flex: 1; }
  .gh-box select { height: 28px; padding: 0 6px; border: 0; border-radius: 7px; background: var(--hover); color: var(--fg); font: inherit; font-size: 12.5px; }
  .gh-box label { display: inline-flex; align-items: center; gap: 6px; color: var(--soft); font-size: 12.5px; }
  .gh-box textarea, .gh-box input[type="text"] { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 0; border-radius: 8px; background: var(--panel); color: var(--fg); font: inherit; font-size: 13px; line-height: 1.45; outline: none; box-shadow: inset 0 0 0 1px var(--line); resize: vertical; }
  .gh-box textarea { min-height: 84px; margin-bottom: 8px; }
  .gh-box input[type="text"] { margin-bottom: 8px; }
  .gh-box textarea:focus, .gh-box input[type="text"]:focus { box-shadow: inset 0 0 0 1.5px var(--accent); }
  .gh-head .gh-btn[aria-pressed="true"] { background: var(--sel); color: var(--fg); }
  .gh-diff { border-radius: 10px; box-shadow: inset 0 0 0 1px var(--line); overflow: hidden; }
  .gh-df + .gh-df { box-shadow: inset 0 0.5px 0 var(--line); }
  .gh-dfh { margin: 0; padding: 8px 12px; border-radius: 0; gap: 10px; font-size: 12.5px; }
  .gh-dfh .p { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg); direction: rtl; text-align: left; }
  .gh-dfh .ct { flex: none; width: 14px; font: 600 11.5px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .gh-dfh .ct.A { color: var(--gh-open); } .gh-dfh .ct.M { color: #bf8700; } .gh-dfh .ct.D { color: var(--gh-closed); } .gh-dfh .ct.R { color: var(--accent); }
  .gh-dc { overflow: auto; padding: 4px 0; background: var(--ghost); box-shadow: inset 0 0.5px 0 var(--hair); font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
  .gh-dl { padding: 0 12px; white-space: pre; color: var(--soft); min-width: max-content; }
  .gh-da { background: var(--add); color: var(--add-fg); } .gh-dd { background: var(--del); color: var(--del-fg); }
  .gh-dh { color: var(--accent); background: var(--accent-soft); } .gh-dm { color: var(--faint); font-style: italic; }
  .gh-pick label { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; cursor: default; }
  .gh-pick input { margin: 0; accent-color: var(--gh-open); }
  .gh-pick li:has(input:not(:checked)) .p { color: var(--faint); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--faint) 50%, transparent); }
  .gh-ta { position: relative; }
  .gh-ta textarea { padding-right: 40px; }
  .gh-box #ghNbM { min-height: 72px; }
  .gh-spark { all: unset; position: absolute; top: 6px; right: 6px; display: inline-flex; align-items: center; gap: 6px; height: 26px; min-width: 26px; justify-content: center; padding: 0 4px; border-radius: 7px; font-size: 14px; color: var(--muted); cursor: default; transition: background-color 150ms var(--fade); }
  .gh-spark:hover { background: var(--row-hover); }
  .gh-spark:focus-visible { box-shadow: 0 0 0 2px var(--accent); }
  .gh-spark[aria-disabled="true"] { pointer-events: none; }
  .gh-spark[aria-disabled="true"]:not(.on) { opacity: .45; }
  .gh-spark.on { padding: 0 8px 0 6px; background: var(--panel); box-shadow: var(--lift); font-size: 12px; }
  .gh-spark.on > span:first-child { animation: gh-pulse 1.1s ease-in-out infinite; font-size: 14px; }
  @keyframes gh-pulse { 50% { opacity: .35; transform: scale(.85); } }
  .gh-err { margin-top: 8px; color: var(--gh-closed); font-size: 12px; }
  .gh-empty { height: 100%; display: flex; align-items: center; justify-content: center; color: var(--faint); font-size: 13px; text-align: center; padding: 24px; box-sizing: border-box; }
  .gh-load { padding: 24px; color: var(--faint); font-size: 13px; }
  @container (max-width: 720px) {
    .gh-list { width: 100%; box-shadow: none; }
    .ghd.picked .gh-list { display: none; }
    .ghd:not(.picked) .gh-detail { display: none; }
    .gh-back { display: inline-flex; }
    .gh-in { padding: 16px 16px 32px; }
    .gh-tabs .lbl { display: none; }
  }
`;

export const GH_JS = String.raw`
// ---- the GitHub Dashboard (src/viewer/github-dash.ts) ---------------------------------------
// GH: the dashboard on screen. kind 'pr' or 'issue', state 'open' or 'closed', q the filter.
// list: the last list fetched; sel: the number picked; item: it in full. drafts keep what was typed;
// npSkip, the uncommitted files left unpicked (kept per project in this browser, so they stay out).
const GH = { id: null, slug: null, repo: null, kind: 'pr', state: 'open', q: '', list: null, listErr: null, listing: false, sel: null, item: null, itemErr: null, seq: 0, iseq: 0, busy: null, drafts: {}, open: { checks: false, body: false }, sure: null, newIssue: false, mergeHow: null, delBranch: true, sync: null, newPr: false, np: null, npErr: null, npBase: null, npOpen: {}, npSkip: [], addOpen: false, labels: null, labelsErr: null, lp: null, lq: '' };
const isGhDash = (id) => /^gh-dash-[0-9a-f]{12}$/.test(String(id || ''));
const ghSv = (d, w) => '<svg width="' + (w || 16) + '" height="' + (w || 16) + '" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const GH_I = {
  mark: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>',
  pr: ghSv('<circle cx="4" cy="3.5" r="1.6"/><circle cx="4" cy="12.5" r="1.6"/><circle cx="12" cy="12.5" r="1.6"/><path d="M4 5.1v5.8M12 10.9V6.5a2 2 0 0 0-2-2H7.5M9 3 7.5 4.5 9 6"/>'),
  prDraft: ghSv('<circle cx="4" cy="3.5" r="1.6"/><circle cx="4" cy="12.5" r="1.6"/><circle cx="12" cy="12.5" r="1.6"/><path d="M4 5.1v5.8M12 4v.01M12 7.5v.01"/>'),
  merged: ghSv('<circle cx="4" cy="3.5" r="1.6"/><circle cx="4" cy="12.5" r="1.6"/><circle cx="12" cy="8" r="1.6"/><path d="M4 5.1v5.8M4 5.5c0 2 1.5 2.5 3 2.5h3.4"/>'),
  prClosed: ghSv('<circle cx="4" cy="3.5" r="1.6"/><circle cx="4" cy="12.5" r="1.6"/><circle cx="12" cy="12.5" r="1.6"/><path d="M4 5.1v5.8M12 10.9V8M10.5 2.5l3 3M13.5 2.5l-3 3"/>'),
  issue: ghSv('<circle cx="8" cy="8" r="6.2"/><circle cx="8" cy="8" r="1.3" fill="currentColor"/>'),
  issueDone: ghSv('<circle cx="8" cy="8" r="6.2"/><path d="M5.3 8.2l1.8 1.8 3.6-3.8"/>'),
  issueNot: ghSv('<circle cx="8" cy="8" r="6.2"/><path d="M3.8 12.2l8.4-8.4"/>'),
  ok: ghSv('<circle cx="8" cy="8" r="6.2"/><path d="M5.3 8.2l1.8 1.8 3.6-3.8"/>'),
  fail: ghSv('<circle cx="8" cy="8" r="6.2"/><path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4"/>'),
  dot: ghSv('<circle cx="8" cy="8" r="3" fill="currentColor"/>'),
  skip: ghSv('<circle cx="8" cy="8" r="6.2"/><path d="M5 8h6"/>'),
  chat: ghSv('<path d="M2.5 3.5h11v7.5h-6l-3 2.5V11h-2z"/>'),
  reload: ghSv('<path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5V5h-2.5"/>'),
  back: ghSv('<path d="M10 3 5 8l5 5"/>'),
  chev: ghSv('<path d="M4 6l4 4 4-4"/>', 14),
  ext: ghSv('<path d="M9 3h4v4M13 3 7.5 8.5M11.5 9.5V13h-9V4H6"/>', 14),
  plus: ghSv('<path d="M8 3v10M3 8h10"/>', 14),
  tag: ghSv('<path d="M2.5 2.5h5.2l5.8 5.8-5.2 5.2-5.8-5.8z"/><circle cx="5.4" cy="5.4" r=".9" fill="currentColor"/>', 13),
};
/** How a pull request or issue shows: its icon, class and word. */
function ghLook(x, kind) {
  if (kind === 'pr') {
    if (x.state === 'MERGED') return { i: GH_I.merged, c: 'merged', w: 'Merged' };
    if (x.state === 'CLOSED') return { i: GH_I.prClosed, c: 'closed', w: 'Closed' };
    if (x.draft) return { i: GH_I.prDraft, c: 'draft', w: 'Draft' };
    return { i: GH_I.pr, c: 'open', w: 'Open' };
  }
  if (x.state === 'CLOSED') return x.stateReason === 'NOT_PLANNED' ? { i: GH_I.issueNot, c: 'notplanned', w: 'Closed as not planned' } : { i: GH_I.issueDone, c: 'done', w: 'Closed' };
  return { i: GH_I.issue, c: 'open', w: 'Open' };
}
const GH_CK = { SUCCESS: ['passed', 'ok', 'Checks passed'], FAILURE: ['failed', 'fail', 'Checks failed'], ERROR: ['failed', 'fail', 'Checks failed'], PENDING: ['pending', 'dot', 'Checks running'], EXPECTED: ['pending', 'dot', 'Checks expected'] };
function ghCheckMark(st) {
  const k = GH_CK[st];
  return k ? '<span class="gh-ck ' + k[0] + (k[0] === 'pending' ? ' gh-pulse' : '') + '" title="' + k[2] + '">' + GH_I[k[1]] + '</span>' : '';
}
const ghLabel = (l) => '<span class="gh-lab" style="--lc:#' + esc(l.color) + '">' + esc(l.name) + '</span>';
const ghAv = (a, lg) => a && a.avatar ? '<img class="gh-av' + (lg ? ' lg' : '') + '" src="' + esc(a.avatar) + (a.avatar.includes('?') ? '&' : '?') + 's=48" alt="" referrerpolicy="no-referrer">' : '';
function ghAgo(iso) { const a = ago(iso); return /^\d+[mh]$/.test(a) ? a + ' ago' : a === 'now' ? 'just now' : a; }

// GitHub's own HTML for a body or comment, cut down to plain formatting: no scripts, styles,
// frames, forms or handlers, links only to web and mail addresses (opened in the browser).
const GH_TAGS = new Set('a abbr b blockquote br code dd del details div dl dt em h1 h2 h3 h4 h5 h6 hr i img input ins kbd li mark ol p pre q s samp small span strike strong sub summary sup table tbody td tfoot th thead tr tt u ul g-emoji'.split(' '));
const GH_DROP = new Set('script style iframe frame frameset object embed svg math template form textarea select button video audio link meta base noscript'.split(' '));
function ghClean(html) {
  const doc = new DOMParser().parseFromString('<!doctype html><body>' + String(html || ''), 'text/html');
  const url = (v, img) => {
    try {
      const u = new URL(v, 'https://github.com/');
      return (u.protocol === 'https:' || (!img && (u.protocol === 'http:' || u.protocol === 'mailto:'))) ? u.href : null;
    } catch { return null; }
  };
  const walk = (el) => {
    for (const c of [...el.childNodes]) {
      if (c.nodeType === 3) continue;
      if (c.nodeType !== 1) { c.remove(); continue; }
      const tag = c.tagName.toLowerCase();
      if (GH_DROP.has(tag)) { c.remove(); continue; }
      if (!GH_TAGS.has(tag)) { walk(c); c.replaceWith(...c.childNodes); continue; }
      const keep = {};
      if (tag === 'a') { const h = url(c.getAttribute('href') || '', false); if (h) keep.href = h; }
      if (tag === 'img') { const s = url(c.getAttribute('data-canonical-src') || c.getAttribute('src') || '', true); if (!s) { c.replaceWith(doc.createTextNode(c.getAttribute('alt') || '')); continue; } keep.src = s; keep.alt = c.getAttribute('alt') || ''; keep.loading = 'lazy'; keep.referrerpolicy = 'no-referrer'; }
      if (tag === 'input') { if ((c.getAttribute('type') || '') !== 'checkbox') { c.remove(); continue; } keep.type = 'checkbox'; keep.disabled = ''; if (c.hasAttribute('checked')) keep.checked = ''; }
      if (tag === 'details' && c.hasAttribute('open')) keep.open = '';
      for (const n of ['title', 'colspan', 'rowspan', 'align']) if (c.hasAttribute(n)) keep[n] = c.getAttribute(n);
      for (const a of [...c.attributes]) c.removeAttribute(a.name);
      for (const k in keep) c.setAttribute(k, keep[k]);
      if (tag === 'a' && keep.href) { c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener noreferrer'); }
      walk(c);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

/** select() hands a dashboard's id here: draw it in #main and load its list. */
function ghShow(id) {
  const a = exBy(id);
  if (GH.id !== id) Object.assign(GH, { id, slug: null, repo: a ? repoOf(a) : null, kind: 'pr', state: 'open', q: '', list: null, listErr: null, sel: null, item: null, itemErr: null, sure: null, newIssue: false, newPr: false, np: null, npBase: null, addOpen: false, npSkip: ghSkipOf(a ? repoOf(a) : null), labels: null, labelsErr: null, lp: null, lq: '' });
  state.detail = null;
  toHost({ type: 'exhibit', id, name: 'GitHub Dashboard' });
  paintTabs();
  writeHash();
  $('#main').innerHTML = '<div class="card ghd" id="ghd"><div class="gh-head" id="ghHead"></div><div class="gh-body"><div class="gh-list"><div class="gh-filter" id="ghFilter"></div><ul class="gh-rows" id="ghRows" role="listbox" aria-label="Pull requests and issues"></ul></div><div class="gh-detail" id="ghDetail"></div></div></div>';
  ghWire();
  ghPaintHead();
  ghPaintFilter();
  ghPaintRows();
  ghPaintDetail();
  ghLoadList();
  if (GH.sel) ghLoadItem(GH.sel, true);
  if (GH.newPr) ghLoadNewPr();
}
const ghOn = () => isGhDash(state.current) && state.current === GH.id && !!$('#ghd');
function ghPaintHead() {
  const c = GH.list && GH.list.counts;
  const tab = (k, icon, label) => '<button type="button" data-ghkind="' + k + '" aria-pressed="' + (GH.kind === k) + '" title="' + label + '">' + icon + '<span class="lbl">' + label + '</span>' + (c ? '<span class="n">' + (k === 'pr' ? c.prs : c.issues) + '</span>' : '') + '</button>';
  const slug = GH.slug || (GH.list && GH.list.slug);
  $('#ghHead').innerHTML = (slug ? '<a class="gh-repo" href="https://github.com/' + esc(slug) + '" target="_blank" rel="noopener noreferrer" title="Open ' + esc(slug) + ' on GitHub">' + GH_I.mark + '<span>' + esc(slug) + '</span></a>' : '<span class="gh-repo">' + GH_I.mark + '<span>GitHub</span></span>') +
    '<div class="seg sm gh-tabs" role="group" aria-label="Show">' + tab('pr', GH_I.pr, 'Pull requests') + tab('issue', GH_I.issue, 'Issues') + '</div><span class="grow"></span>' +
    (GH.kind === 'issue' ? '<button type="button" class="gh-btn" data-ghnew aria-pressed="' + GH.newIssue + '">' + GH_I.plus + '<span>New issue</span></button>' : '<button type="button" class="gh-btn" data-ghnewpr aria-pressed="' + GH.newPr + '" title="A pull request from the branch checked out here">' + GH_I.plus + '<span>New pull request</span></button>') +
    '<button type="button" class="gh-btn ib' + (GH.listing ? ' spin' : '') + '" data-ghreload aria-label="Refresh" title="Refresh">' + GH_I.reload + '</button>';
}
function ghPaintFilter() {
  const st = (k, label) => '<button type="button" data-ghstate="' + k + '" aria-pressed="' + (GH.state === k) + '">' + label + '</button>';
  const had = $('#ghQ');
  const focus = had && document.activeElement === had;
  $('#ghFilter').innerHTML = '<div class="seg sm" role="group" aria-label="State">' + st('open', 'Open') + st('closed', GH.kind === 'pr' ? 'Closed' : 'Closed') + '</div><input id="ghQ" type="search" placeholder="Filter" aria-label="Filter by title, number, author or label (label:name for one label)" title="Words to match, or label:name for one label" value="' + esc(GH.q) + '">';
  if (focus) $('#ghQ').focus();
}
/** The filter's words; label:name (or label:"two words") asks for that label exactly. */
function ghTerms(q) {
  const out = { words: [], labels: [] };
  const re = /(label:)?(?:"([^"]*)"?|(\S+))/gi;
  let m;
  while ((m = re.exec(String(q || '').toLowerCase()))) {
    const v = m[2] != null ? m[2].trim() : m[3];
    if (!v) continue;
    (m[1] ? out.labels : out.words).push(v);
  }
  return out;
}
function ghShown() {
  const items = (GH.list && GH.list.items) || [];
  const { words, labels } = ghTerms(GH.q);
  if (!words.length && !labels.length) return items;
  return items.filter((x) => {
    const names = x.labels.map((l) => l.name.toLowerCase());
    if (!labels.every((l) => names.includes(l))) return false;
    const t = ('#' + x.number + ' ' + x.title + ' ' + x.author + ' ' + names.join(' ') + ' ' + (x.branch || '')).toLowerCase();
    return words.every((w) => t.includes(w));
  });
}
/** Shows only what has this label (a label clicked in the detail), or no longer, when it already did. */
function ghFilterLabel(name) {
  const tok = /\s/.test(name) ? 'label:"' + name + '"' : 'label:' + name;
  const has = ghTerms(GH.q).labels.includes(name.toLowerCase());
  const lit = name.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
  GH.q = has ? GH.q.replace(new RegExp('(^|\\s)label:(?:"\\s*' + lit + '\\s*"|' + lit + ')(?=\\s|$)', 'gi'), ' ').replace(/\s+/g, ' ').trim() : (GH.q.trim() + ' ' + tok).trim();
  ghPaintFilter();
  ghPaintRows();
}
// ---- labels: the repo's, picked for an issue or pull request, or for a new issue ----------------
async function ghLoadLabels(force) {
  if (!force && (GH.labels || GH.labelsLoading)) return;
  const id = GH.id;
  GH.labelsLoading = true;
  try {
    const r = await api('/api/github/labels?id=' + encodeURIComponent(id));
    if (GH.id !== id) return;
    GH.labels = r; GH.labelsErr = null;
  } catch (e) {
    if (GH.id !== id) return;
    GH.labelsErr = e.message;
  } finally {
    if (GH.id === id) GH.labelsLoading = false;
  }
  if (ghOn()) ghPaintLabels();
}
/** The labels on what's shown (picked, or the new issue's) and whether they can be changed. */
function ghLabelsHere() {
  if (GH.newIssue) { const dr = GH.drafts.newIssue || {}; return { where: 'new', on: dr.labels || [], edit: true }; }
  const x = GH.item;
  if (!x || x.number !== GH.sel) return null;
  return { where: 'item', on: x.labels.map((l) => l.name), edit: !!x.canLabel };
}
function ghLabelsHtml() {
  const h = ghLabelsHere();
  if (!h) return '';
  const known = new Map(((GH.labels && GH.labels.labels) || []).concat(GH.item && h.where === 'item' ? GH.item.labels : []).map((l) => [l.name, l]));
  const chips = h.on.map((n) => known.get(n) || { name: n, color: '888888' }).map((l) => '<button type="button" class="gh-lab" style="--lc:#' + esc(l.color) + '" data-ghlabq="' + esc(l.name) + '" title="Show only what is labeled ' + esc(l.name) + '">' + esc(l.name) + '</button>').join('');
  if (!h.edit) return chips ? '<div class="gh-labs">' + chips + '</div>' : '';
  const open = GH.lp === h.where;
  let out = '<div class="gh-labs">' + chips + '<button type="button" class="gh-btn lb" data-ghlabedit aria-expanded="' + open + '" title="Add or remove labels">' + GH_I.tag + '<span>' + (h.on.length ? 'Edit' : 'Labels') + '</span></button></div>';
  if (!open) return out;
  out += '<div class="gh-lp">';
  if (!GH.labels) return out + (GH.labelsErr ? '<div class="gh-err">' + esc(GH.labelsErr) + '</div>' : '<div class="gh-load">Loading labels…</div>') + '</div>';
  const q = GH.lq.trim().toLowerCase();
  const all = GH.labels.labels.filter((l) => !q || l.name.toLowerCase().includes(q) || (l.description || '').toLowerCase().includes(q));
  out += '<input type="search" id="ghLq" placeholder="Filter labels" aria-label="Filter labels" value="' + esc(GH.lq) + '">';
  out += all.length
    ? '<ul>' + all.map((l) => '<li><label title="' + esc(l.description || l.name) + '"><input type="checkbox" data-ghlab="' + esc(l.name) + '"' + (h.on.includes(l.name) ? ' checked' : '') + '><span class="dot" style="--lc:#' + esc(l.color) + '"></span><span>' + esc(l.name) + '</span>' + (l.description ? '<span class="ds">' + esc(l.description) + '</span>' : '') + '</label></li>').join('') + '</ul>'
    : '<div class="gh-load">' + (GH.labels.labels.length ? 'No label matches.' : 'This repository has no labels.') + '</div>';
  if (GH.actErr && GH.actErr.key === 'labels') out += '<div class="gh-err">' + esc(GH.actErr.text) + '</div>';
  return out + '</div>';
}
/** Redraws only the labels, keeping the focus (the filter or the checkbox) where it was. */
function ghPaintLabels() {
  const box = $('#ghLabs');
  if (!box) return;
  const f = document.activeElement;
  const was = f && box.contains(f) ? (f.id === 'ghLq' ? '#ghLq' : f.dataset && f.dataset.ghlab != null ? '[data-ghlab="' + CSS.escape(f.dataset.ghlab) + '"]' : f.dataset && f.dataset.ghlabedit != null ? '[data-ghlabedit]' : null) : null;
  const pos = f && f.id === 'ghLq' ? f.selectionStart : null;
  const sc = box.querySelector('.gh-lp ul');
  const top = sc ? sc.scrollTop : 0;
  box.innerHTML = ghLabelsHtml();
  const ul = box.querySelector('.gh-lp ul');
  if (ul) ul.scrollTop = top;
  const back = was && box.querySelector(was);
  if (back) { back.focus({ preventScroll: true }); if (pos != null && back.setSelectionRange) back.setSelectionRange(pos, pos); }
}
/** A label ticked or unticked: on the new issue's draft, or on GitHub straight away (shown before it's done). */
async function ghToggleLabel(name, on) {
  const h = ghLabelsHere();
  if (!h || !h.edit) return;
  if (h.where === 'new') {
    const dr = GH.drafts.newIssue || (GH.drafts.newIssue = { title: '', body: '' });
    const cur = dr.labels || [];
    dr.labels = on ? (cur.includes(name) ? cur : cur.concat(name)) : cur.filter((n) => n !== name);
    return ghPaintLabels();
  }
  const x = GH.item;
  const l = (GH.labels && GH.labels.labels || []).find((y) => y.name === name) || { name, color: '888888' };
  x.labels = on ? (x.labels.some((y) => y.name === name) ? x.labels : x.labels.concat({ name: l.name, color: l.color })) : x.labels.filter((y) => y.name !== name);
  if (GH.actErr && GH.actErr.key === 'labels') GH.actErr = null;
  ghPaintLabels();
  try {
    await post('/api/github/act', { id: GH.id, kind: x.kind, n: x.number, action: 'labels', add: on ? [name] : [], remove: on ? [] : [name] });
  } catch (e) {
    GH.actErr = { key: 'labels', text: e.message };
    if (ghOn() && GH.sel === x.number) { await ghLoadItem(x.number, true); ghPaintLabels(); }
    return;
  }
  if (ghOn()) ghLoadList(true);
}
function ghPaintRows() {
  const ul = $('#ghRows');
  if (!ul) return;
  if (GH.listErr && !GH.list) { ul.innerHTML = '<li class="gh-note"><b>Could not load ' + (GH.kind === 'pr' ? 'pull requests' : 'issues') + '</b>' + esc(GH.listErr) + '<br><br><button type="button" class="gh-btn" data-ghreload>Try again</button></li>'; return; }
  if (!GH.list) { ul.innerHTML = '<li class="gh-load">Loading…</li>'; return; }
  const xs = ghShown();
  const what = GH.kind === 'pr' ? 'pull requests' : 'issues';
  if (!xs.length) { ul.innerHTML = '<li class="gh-note">' + (GH.q ? 'Nothing matches “' + esc(GH.q) + '”.' : 'No ' + GH.state + ' ' + what + '.') + '</li>'; return; }
  ul.innerHTML = xs.map((x) => {
    const lk = ghLook(x, GH.kind);
    return '<li><button type="button" class="gh-row" role="option" data-ghn="' + x.number + '" aria-current="' + (GH.sel === x.number) + '" title="' + esc(x.title) + '">' +
      '<span class="si ' + lk.c + '" title="' + lk.w + '">' + lk.i + '</span>' +
      '<span class="t"><span class="num">#' + x.number + '</span>' + esc(x.title) + '</span>' +
      '<span class="side">' + (x.comments ? '<span title="' + x.comments + ' comment' + (x.comments === 1 ? '' : 's') + '" style="display:inline-flex;align-items:center;gap:3px">' + GH_I.chat.replace(/16/g, '12') + x.comments + '</span>' : '') + (GH.kind === 'pr' ? ghCheckMark(x.checks) : '') + '</span>' +
      '<span class="m">' + x.labels.map(ghLabel).join('') + '<span class="who">' + esc(x.author) + '</span><span>' + esc(ghAgo(x.updatedAt)) + '</span>' +
      (x.review === 'APPROVED' ? '<span class="gh-rv APPROVED">Approved</span>' : x.review === 'CHANGES_REQUESTED' ? '<span class="gh-rv CHANGES_REQUESTED">Changes requested</span>' : '') + '</span></button></li>';
  }).join('') + (GH.list.total > GH.list.items.length ? '<li class="gh-more">The ' + GH.list.items.length + ' most recently updated of ' + GH.list.total + '. <a href="https://github.com/' + esc(GH.list.slug) + '/' + (GH.kind === 'pr' ? 'pulls' : 'issues') + '" target="_blank" rel="noopener noreferrer">See all on GitHub</a></li>' : '');
}
async function ghLoadList(quiet) {
  if (!ghOn()) return;
  const seq = ++GH.seq;
  GH.listing = true;
  if (!quiet) { const b = $('#ghd [data-ghreload]'); if (b) b.classList.add('spin'); }
  try {
    const r = await api('/api/github/list?id=' + encodeURIComponent(GH.id) + '&kind=' + GH.kind + '&state=' + GH.state);
    if (seq !== GH.seq || !ghOn()) return;
    // A quiet refresh with nothing new draws nothing (no flicker, hover and focus kept).
    const same = quiet && GH.list && JSON.stringify([GH.list.items, GH.list.counts, GH.list.total]) === JSON.stringify([r.items, r.counts, r.total]);
    GH.list = r; GH.slug = r.slug; GH.listErr = null;
    if (same) { GH.listing = false; return; }
  } catch (e) {
    if (seq !== GH.seq || !ghOn()) return;
    GH.listErr = e.message;
    if (quiet && GH.list) { GH.listing = false; return; }
    if (!quiet) GH.list = null;
  }
  GH.listing = false;
  ghPaintHead();
  const rows = $('#ghRows');
  const top = rows ? rows.scrollTop : 0;
  const focused = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.ghn : null;
  ghPaintRows();
  if (rows) rows.scrollTop = top;
  if (quiet && focused) { const b = document.querySelector('#ghRows [data-ghn="' + focused + '"]'); if (b) b.focus({ preventScroll: true }); }
}
async function ghLoadItem(n, quiet) {
  const seq = ++GH.iseq;
  if (!quiet) { GH.item = null; GH.itemErr = null; ghPaintDetail(); }
  try {
    const [r] = await Promise.all([api('/api/github/item?id=' + encodeURIComponent(GH.id) + '&kind=' + GH.kind + '&n=' + n), GH.kind === 'pr' ? ghLoadLocal() : null]);
    if (seq !== GH.iseq || !ghOn() || GH.sel !== n) return;
    const was = GH.item;
    GH.item = r; GH.itemErr = null;
    // A quiet refresh (CI polling) redraws only what changed: the checks, the banner and the
    // actions. The rest (avatars, pictures, the folded text) stays put, unless it changed and
    // nothing is being typed here.
    const f = document.activeElement;
    const typing = f && f.closest && f.closest('#ghDetail') && /^(TEXTAREA|INPUT|SELECT)$/.test(f.tagName);
    if (quiet && was && was.number === r.number && $('#ghActs') && (typing || ghStill(was) === ghStill(r))) return ghPatchItem(r);
  } catch (e) {
    if (seq !== GH.iseq || !ghOn() || GH.sel !== n) return;
    if (quiet && GH.item) return;
    GH.itemErr = e.message;
  }
  ghPaintDetail(true);
}
const ghChecksKey = (x) => JSON.stringify([(x.checks || []).map((c) => [c.name, c.workflow, c.result, c.queued, c.startedAt, c.completedAt, c.url]), ghChecksOpen(x)]);
/** What a pull request or issue shows apart from its checks, its local-changes banner and its actions. */
const ghStill = (x) => JSON.stringify([x.title, x.state, x.draft, x.html, x.labels, x.assignees, (x.timeline || []).map((t) => t.at + t.state + (t.html || '').length), x.files, x.additions, x.deletions, x.commits, x.head, x.base, (x.checks || []).length > 0]);
/** Replace a part only when its drawing differs; the checks compare by their data (timers tick on their own). */
function ghPatchItem(x) {
  const ck = $('#ghChecks');
  if (ck) {
    const key = ghChecksKey(x);
    if (ck.dataset.k !== key) { ck.innerHTML = ghChecksHtml(x); ck.dataset.k = key; }
  }
  ghPatchLocal(false);
  const acts = $('#ghActs');
  if (acts && !acts.contains(document.activeElement)) {
    const h = ghActions(x);
    if (acts.dataset.h !== h) { acts.innerHTML = h; acts.dataset.h = h; }
  }
}
function ghPick(n) {
  if (GH.newPr) { GH.newPr = false; ghPaintHead(); }
  GH.sel = n; GH.sure = null; GH.newIssue = false; GH.lp = null; GH.lq = ''; GH.open = { checks: null, body: false }; GH.mergeHow = null; GH.delBranch = true; if (GH.sync && GH.sync.n !== n) GH.sync = null;
  $('#ghd').classList.add('picked');
  for (const r of document.querySelectorAll('#ghRows .gh-row')) r.setAttribute('aria-current', String(Number(r.dataset.ghn) === n));
  const d = $('#ghDetail');
  if (d) d.scrollTop = 0;
  ghLoadItem(n);
}
/** The detail pane: the one picked, the New issue form, or a hint. keep: hold the scroll position. */
function ghPaintDetail(keep) {
  const d = $('#ghDetail');
  if (!d) return;
  const top = d.scrollTop;
  const back = '<button type="button" class="gh-btn gh-back" data-ghback>' + GH_I.back + '<span>' + (GH.kind === 'pr' ? 'Pull requests' : 'Issues') + '</span></button>';
  $('#ghd').classList.toggle('picked', !!(GH.sel || GH.newIssue || GH.newPr));
  if (GH.newPr) { d.innerHTML = ghNewPrHtml(back); if (keep) d.scrollTop = top; return; }
  if (GH.newIssue) {
    const dr = GH.drafts.newIssue || { title: '', body: '' };
    d.innerHTML = '<div class="gh-in">' + back + '<h2>New issue</h2><div class="gh-box" style="margin-top:12px"><input type="text" id="ghNiT" placeholder="Title" value="' + esc(dr.title) + '" aria-label="Title"><textarea id="ghNiB" placeholder="Describe it (Markdown)" aria-label="Description" style="min-height:160px">' + esc(dr.body) + '</textarea><div id="ghLabs" style="margin:-4px 0 10px">' + ghLabelsHtml() + '</div><div class="row"><span class="grow"></span><button type="button" class="gh-btn" data-ghcancel>Cancel</button><button type="button" class="gh-btn pri" data-ghcreate' + (GH.busy === 'create' ? ' aria-disabled="true"' : '') + '>' + (GH.busy === 'create' ? 'Creating…' : 'Create issue') + '</button></div></div></div>';
    if (!keep) setTimeout(() => { const t = $('#ghNiT'); if (t) t.focus(); }, 0);
    return;
  }
  if (!GH.sel) { d.innerHTML = '<div class="gh-empty">' + (GH.kind === 'pr' ? 'Pick a pull request to see it here.' : 'Pick an issue to see it here.') + '</div>'; return; }
  if (GH.itemErr && !GH.item) { d.innerHTML = '<div class="gh-in">' + back + '<div class="gh-note"><b>Could not load #' + GH.sel + '</b>' + esc(GH.itemErr) + '<br><br><button type="button" class="gh-btn" data-ghretry>Try again</button></div></div>'; return; }
  const x = GH.item;
  if (!x || x.number !== GH.sel) { d.innerHTML = '<div class="gh-in">' + back + '<div class="gh-load">Loading #' + GH.sel + '…</div></div>'; return; }
  const pr = x.kind === 'pr';
  const lk = ghLook(x, x.kind);
  const opened = esc(x.author.login) + ' · opened ' + esc(ghAgo(x.createdAt)) + ' · updated ' + esc(ghAgo(x.updatedAt));
  let h = '<div class="gh-in">' + back +
    '<h2>' + esc(x.title) + ' <span class="num">#' + x.number + '</span></h2>' +
    '<div class="gh-meta"><span class="gh-pill ' + lk.c + '">' + lk.i + lk.w + '</span>' + ghAv(x.author) + '<span>' + (pr && x.state === 'MERGED' && x.mergedBy ? esc(x.mergedBy) + ' merged ' + esc(ghAgo(x.mergedAt)) + ' · opened by ' + esc(x.author.login) : opened) + '</span><span class="grow" style="flex:1"></span><a class="gh-btn" href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + GH_I.ext + '<span>GitHub</span></a></div>';
  if (pr) h += '<div class="gh-br"><code>' + esc(x.head) + '</code><span>→</span><code>' + esc(x.base) + '</code><span class="gh-add">+' + x.additions + '</span><span class="gh-del">−' + x.deletions + '</span><span>' + x.commits + ' commit' + (x.commits === 1 ? '' : 's') + '</span></div>';
  h += '<div id="ghLabs">' + ghLabelsHtml() + '</div>';
  if (pr) { const lh = ghLocalBox(x); h += '<div id="ghLocal" data-h="' + esc(lh) + '">' + lh + '</div>'; }
  if (!pr && x.assignees && x.assignees.length) h += '<div class="gh-br">Assigned to ' + x.assignees.map(esc).join(', ') + '</div>';
  if (pr && x.checks.length) h += '<div class="gh-sec" id="ghChecks" data-k="' + esc(ghChecksKey(x)) + '">' + ghChecksHtml(x) + '</div>';
  h += '<div class="gh-sec"><div class="gh-md' + (GH.open.body ? '' : ' fold') + '" id="ghBody">' + (x.html && x.html.trim() ? ghClean(x.html) : '<p class="empty">No description.</p>') + '</div><button type="button" class="gh-btn gh-unfold" data-ghfold="body" hidden>' + (GH.open.body ? 'Show less' : 'Show full text') + '</button></div>';
  if (pr && x.files.length) {
    const ct = { ADDED: 'A', MODIFIED: 'M', DELETED: 'D', RENAMED: 'R', COPIED: 'C', CHANGED: 'M' };
    h += '<div class="gh-sec"><div class="gh-sh"><span>' + x.changedFiles + ' file' + (x.changedFiles === 1 ? '' : 's') + ' changed <span class="gh-add">+' + x.additions + '</span> <span class="gh-del">−' + x.deletions + '</span></span><a class="gh-btn" style="height:24px;font-size:11.5px" href="' + esc(x.url) + '/files" target="_blank" rel="noopener noreferrer">Diff on GitHub</a></div><ul class="gh-files">' +
      x.files.map((f) => '<li><span class="ct ' + (ct[f.changeType] || 'M') + '">' + (ct[f.changeType] || 'M') + '</span><span class="p" title="' + esc(f.path) + '"><bdi>' + esc(f.path) + '</bdi></span><span class="gh-add">+' + f.additions + '</span><span class="gh-del">−' + f.deletions + '</span></li>').join('') +
      (x.changedFiles > x.files.length ? '<li style="color:var(--faint)">and ' + (x.changedFiles - x.files.length) + ' more</li>' : '') + '</ul></div>';
  }
  const RV = { APPROVED: 'Approved', CHANGES_REQUESTED: 'Changes requested', COMMENTED: 'Reviewed', DISMISSED: 'Dismissed' };
  h += '<div class="gh-sec"><div class="gh-sh"><span>' + (x.timeline.length ? x.timeline.length + ' comment' + (x.timeline.length === 1 ? '' : 's') : 'No comments') + '</span></div>' +
    (x.timeline.length ? '<ul class="gh-tl">' + x.timeline.map((t) => '<li><div class="hd">' + ghAv(t.author, true) + '<b>' + esc(t.author.login) + '</b>' + (t.kind === 'review' ? '<span class="gh-rv ' + esc(t.state) + '">' + (RV[t.state] || 'Reviewed') + '</span>' : '') + '<span>' + esc(ghAgo(t.at)) + '</span></div>' + (t.html && t.html.trim() ? '<div class="gh-md">' + ghClean(t.html) + '</div>' : '') + '</li>').join('') + '</ul>' : '') + '</div>';
  const acts = ghActions(x);
  h += '<div id="ghActs" data-h="' + esc(acts) + '">' + acts + '</div>';
  d.innerHTML = h + '</div>';
  // The text folds only when it's long.
  const body = $('#ghBody');
  const more = d.querySelector('[data-ghfold="body"]');
  if (body && more) more.hidden = !GH.open.body && body.scrollHeight <= body.clientHeight + 4;
  if (body && !GH.open.body && more && more.hidden) body.classList.remove('fold');
  if (keep) d.scrollTop = top;
}
// ---- CI: the pull request's checks, as they run -----------------------------------------------
const GH_CK_ORDER = { failed: 0, pending: 1, passed: 2, neutral: 3, skipped: 4 };
const GH_CK_ICON = { passed: 'ok', failed: 'fail', pending: 'dot', skipped: 'skip', neutral: 'skip' };
/** 45s, 2m 13s, 1h 4m. */
function ghDur(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + 's';
  if (s < 3600) return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
  return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm';
}
const ghRunning = (x) => !!x && x.kind === 'pr' && (x.checks || []).some((c) => c.result === 'pending');
/** The list of checks shows while they run or once one failed, unless it was folded or opened by hand. */
function ghChecksOpen(x) {
  if (GH.open.checks != null) return GH.open.checks;
  return !!x && (x.checks || []).some((c) => c.result === 'pending' || c.result === 'failed');
}
/** A check's time: running for (ticking), waiting, or how long it took. */
function ghCheckTime(c) {
  if (c.result === 'pending') return c.queued || !c.startedAt ? '<span class="gh-el">Queued</span>' : '<span class="gh-el" data-since="' + esc(c.startedAt) + '">' + ghDur(Date.now() - Date.parse(c.startedAt)) + '</span>';
  if (c.startedAt && c.completedAt) return '<span class="gh-el">' + ghDur(Date.parse(c.completedAt) - Date.parse(c.startedAt)) + '</span>';
  return '';
}
/** The CI summary: a bar of passed, failed and running, a line that says where it is, then each check by workflow. */
function ghChecksHtml(x) {
  const cs = x.checks || [];
  const n = (r) => cs.filter((c) => c.result === r).length;
  const pass = n('passed'), fail = n('failed'), pend = n('pending'), skip = n('skipped'), neu = n('neutral');
  const ran = cs.length - skip - neu;
  const done = pass + fail;
  // The whole run: from the first check's start to the last one's end (or now, while running).
  const starts = cs.map((c) => Date.parse(c.startedAt || '')).filter((t) => t > 0);
  const ends = cs.map((c) => Date.parse(c.completedAt || '')).filter((t) => t > 0);
  const t0 = starts.length ? Math.min(...starts) : 0;
  const took = t0 ? (pend ? '<span class="gh-el" data-since="' + new Date(t0).toISOString() + '">' + ghDur(Date.now() - t0) + '</span>' : ends.length ? ghDur(Math.max(...ends) - t0) : '') : '';
  const icon = fail ? '<span class="gh-ck failed">' + GH_I.fail + '</span>' : pend ? '<span class="gh-ck pending gh-pulse">' + GH_I.dot + '</span>' : '<span class="gh-ck passed">' + GH_I.ok + '</span>';
  const head = pend ? 'Running · ' + done + ' of ' + ran + ' done' + (fail ? ', ' + fail + ' failed' : '') : fail ? fail + ' of ' + ran + ' failed' : 'All ' + pass + ' passed';
  const parts = [pass && pass + ' passed', fail && fail + ' failed', pend && pend + ' running', skip && skip + ' skipped', neu && neu + ' neutral'].filter(Boolean).join(' · ');
  const seg = (k, v) => (v ? '<i class="' + k + '" style="flex:' + v + '"></i>' : '');
  const open = ghChecksOpen(x);
  let h = '<div class="gh-sh"><span>Checks</span><span>' + head + (took ? ' · ' + took : '') + '</span></div>' +
    '<div class="gh-bar" role="img" aria-label="' + esc(parts) + '">' + seg('passed', pass) + seg('failed', fail) + seg('pending', pend) + seg('skipped', skip + neu) + '</div>' +
    '<button type="button" class="gh-sum" data-ghfold="checks" aria-expanded="' + open + '">' + icon + '<span>' + parts + '</span><span class="grow"></span><span class="chev">' + GH_I.chev + '</span></button>';
  if (!open) return h;
  // By workflow, when there's more than one; in each, failures and running checks first.
  const groups = new Map();
  for (const c of cs) { const k = c.workflow || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
  const worst = (list) => Math.min(...list.map((c) => GH_CK_ORDER[c.result]));
  const keys = [...groups.keys()].sort((a, b) => worst(groups.get(a)) - worst(groups.get(b)) || a.localeCompare(b));
  const many = keys.length > 1 || (keys.length === 1 && keys[0]);
  h += '<ul class="gh-checks">' + keys.map((k) => {
    const list = groups.get(k).slice().sort((a, b) => GH_CK_ORDER[a.result] - GH_CK_ORDER[b.result] || a.name.localeCompare(b.name));
    const wf = list.some((c) => c.result === 'failed') ? 'failed' : list.some((c) => c.result === 'pending') ? 'pending' : 'passed';
    return (many ? '<li class="wf"><span class="gh-ck ' + wf + (wf === 'pending' ? ' gh-pulse' : '') + '">' + GH_I[GH_CK_ICON[wf]] + '</span><span class="nm">' + esc(k || 'Other checks') + '</span><span class="gh-el">' + list.filter((c) => c.result === 'passed' || c.result === 'failed').length + '/' + list.filter((c) => c.result !== 'skipped' && c.result !== 'neutral').length + '</span></li>' : '') +
      list.map((c) => '<li class="' + (many ? 'in ' : '') + c.result + '"><span class="gh-ck ' + c.result + (c.result === 'pending' ? ' gh-pulse' : '') + '">' + GH_I[GH_CK_ICON[c.result]] + '</span><span class="nm" title="' + esc(c.name + (c.note ? ' · ' + c.note : '')) + '">' + esc(c.name) + (c.note ? '<span class="nt"> · ' + esc(c.note) + '</span>' : '') + '</span>' + ghCheckTime(c) +
        (c.url && /^https:/.test(c.url) ? '<a href="' + esc(c.url) + '" target="_blank" rel="noopener noreferrer">' + (c.result === 'failed' ? 'Logs' : 'Details') + '</a>' : '<span style="width:36px"></span>') + '</li>').join('');
  }).join('') + '</ul>';
  return h;
}
// Running timers tick each second; while CI runs, the pull request refreshes every 10 seconds,
// and the list (its check marks) every 20 while any of its pull requests has checks running.
let ghTicks = 0;
setInterval(() => {
  if (!ghOn()) return;
  for (const el of document.querySelectorAll('#ghd .gh-el[data-since]')) el.textContent = ghDur(Date.now() - Date.parse(el.dataset.since));
  if (!paneVisible || document.hidden || GH.busy) return;
  ghTicks++;
  if (ghTicks % 10 === 0 && GH.sel && ghRunning(GH.item)) ghLoadItem(GH.sel, true);
  if (ghTicks % 20 === 0 && GH.kind === 'pr' && GH.list && GH.list.items.some((i) => i.checks === 'PENDING' || i.checks === 'EXPECTED')) ghLoadList(true);
}, 1000);

/** The files left out of commits, per project, kept in this browser (every pane and restart sees them). */
function ghSkipOf(repo) {
  try { const v = JSON.parse(localStorage.getItem('arteffect.ghSkip:' + repo) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
}
function ghSetSkip(list) {
  GH.npSkip = [...new Set(list)];
  try { localStorage.setItem('arteffect.ghSkip:' + GH.repo, JSON.stringify(GH.npSkip.slice(0, 2000))); } catch {}
}
/** The changes being picked from: the New pull request view's, or the checkout's, from the pull request's banner. */
function ghCurNp() {
  if (GH.newPr) return GH.np;
  const l = GH.local, x = GH.item;
  if (!l || !x || x.kind !== 'pr' || l.branch !== x.head) return null;
  return { branch: l.branch, base: x.base, uncommitted: l.uncommitted, changes: l.changes || [], writer: l.writer, existing: { number: x.number, title: x.title }, unpushed: 0, unpushedHere: l.unpushed, needsPush: l.unpushed > 0 };
}
/** Redraw where the picking happens: the New pull request view, or just the pull request's banner. */
function ghRedraw() { if (GH.newPr) ghPaintDetail(true); else ghPatchLocal(true); }
function ghPatchLocal(force) {
  const lb = $('#ghLocal');
  if (!lb || !GH.item) return;
  if (!force && lb.contains(document.activeElement)) return;
  const h = ghLocalBox(GH.item);
  if (lb.dataset.h !== h) { lb.innerHTML = h; lb.dataset.h = h; }
}
async function ghRefreshLocal() { await ghLoadLocal(); if (ghOn() && !GH.newPr) ghPatchLocal(true); }
/** The checked-out branch's state (github.ts localState), asked for when a pull request is shown. */
async function ghLoadLocal() {
  try { GH.local = await api('/api/github/local?id=' + encodeURIComponent(GH.id)); } catch { GH.local = null; }
}
/** When the branch checked out here is this pull request's and has changes GitHub hasn't: add them. */
function ghLocalBox(x) {
  const l = GH.local;
  if (!l || x.kind !== 'pr' || x.state !== 'OPEN' || x.fork || l.branch !== x.head) return '';
  const np = ghCurNp();
  // Files left out (unticked before) don't count: with only those, there's nothing to add.
  const picked = np ? ghPicked(np) : l.uncommitted;
  const out = l.uncommitted - picked;
  if (!picked && !l.unpushed && !GH.addOpen) return '';
  const what = [picked && picked + ' uncommitted change' + (picked === 1 ? '' : 's'), l.unpushed && l.unpushed + ' unpushed commit' + (l.unpushed === 1 ? '' : 's')].filter(Boolean).join(' and ') || 'only changes you left out';
  const open = GH.addOpen && l.uncommitted;
  const btn = open ? '<button type="button" class="gh-btn" data-ghaddlocal>Hide</button>'
    : picked || (!l.unpushed && l.uncommitted) ? '<button type="button" class="gh-btn pri" data-ghaddlocal>Add them…</button>'
    : '<button type="button" class="gh-btn pri" data-ghnppush' + (GH.busy ? ' aria-disabled="true"' : '') + '>' + (GH.busy === 'branch' ? 'Pushing…' : 'Push them') + '</button>';
  return '<div class="gh-box gh-local"><div class="st"' + (open ? '' : ' style="margin:0"') + '><span class="gh-ck pending">' + GH_I.dot + '</span><div style="flex:1">Your checkout of ' + esc(x.head) + ' has ' + what + '<small>' + (out ? out + ' more you left out (unticked). ' : '') + 'Not in this pull request yet.</small></div>' + btn + '</div>' +
    (open && np ? ghBranchForm(np, false).replace('class="gh-box"', 'class="gh-box" style="margin-top:0;background:var(--panel)"') + ghChangesHtml(np) : '') +
    (!open && GH.actErr && GH.actErr.key === 'branch' ? '<div class="gh-err">' + esc(GH.actErr.text) + '</div>' : '') + '</div>';
}
/** What the person can do to it here: merge (or mark ready), comment, close or reopen. */
function ghActions(x) {
  const pr = x.kind === 'pr';
  const key = x.kind + x.number;
  const busy = (k) => GH.busy === k + key;
  const dis = (k) => (GH.busy ? ' aria-disabled="true"' : '') + (busy(k) ? ' data-busy' : '');
  let h = '';
  // Merged here with its branch deleted while it's checked out locally: offer the default branch.
  const sy = pr && GH.sync && GH.sync.n === x.number ? GH.sync : null;
  if (sy) {
    h += '<div class="gh-box"><div class="st">' + GH_I.merged + '<div>' + esc(sy.from) + ' is merged and deleted on GitHub, but it’s still checked out here<small>Switch to ' + esc(sy.to) + ' and pull it? Nothing local is thrown away: uncommitted changes stop it.</small></div></div>' +
      '<div class="row"><span class="grow"></span><button type="button" class="gh-btn" data-ghsyncno' + dis('sync') + '>Not now</button>' +
      '<button type="button" class="gh-btn pri" data-ghsync' + dis('sync') + '>' + (busy('sync') ? 'Switching…' : 'Switch to ' + esc(sy.to) + ' and pull') + '</button></div>' +
      (GH.actErr && GH.actErr.key === 'sync' + key ? '<div class="gh-err">' + esc(GH.actErr.text) + '</div>' : '') + '</div>';
  }
  if (pr && x.state === 'OPEN' && x.canWrite) {
    if (x.draft) {
      h += '<div class="gh-box"><div class="st">' + GH_I.prDraft + '<div>This pull request is still a draft<small>Mark it ready for review before it can be merged.</small></div></div><div class="row"><button type="button" class="gh-btn" data-ghact="ready"' + dis('ready') + '>' + (busy('ready') ? 'Marking…' : 'Ready for review') + '</button></div></div>';
    } else {
      const ms = x.mergeState;
      const st = x.mergeable === 'CONFLICTING' || ms === 'DIRTY' ? ['fail', 'failed', 'This branch has conflicts', 'Resolve them on GitHub or in a terminal before merging.']
        : ms === 'BLOCKED' ? ['fail', 'failed', 'Merging is blocked', x.review === 'REVIEW_REQUIRED' ? 'A review is required.' : x.review === 'CHANGES_REQUESTED' ? 'Changes were requested.' : 'Required checks or reviews haven’t passed.']
        : ms === 'BEHIND' ? ['dot', 'pending', 'This branch is out of date with ' + x.base, 'It may need updating before it can be merged.']
        : ms === 'UNSTABLE' ? ['dot', 'pending', 'Some checks aren’t passing', 'It can still be merged.']
        : ms === 'UNKNOWN' || x.mergeable === 'UNKNOWN' ? ['dot', 'pending', 'GitHub is checking whether it can be merged', 'Refresh in a moment.']
        : ['ok', 'passed', 'Ready to merge', 'No conflicts with ' + x.base + '.'];
      const how = GH.mergeHow && x.methods.includes(GH.mergeHow) ? GH.mergeHow : x.methods.includes('squash') ? 'squash' : x.methods[0];
      const names = { merge: 'Create a merge commit', squash: 'Squash and merge', rebase: 'Rebase and merge' };
      const sure = GH.sure === 'merge' + key;
      const blocked = x.mergeable === 'CONFLICTING' || !x.methods.length;
      h += '<div class="gh-box"><div class="st"><span class="gh-ck ' + st[1] + '">' + GH_I[st[0]] + '</span><div>' + esc(st[2]) + '<small>' + esc(st[3]) + '</small></div></div>' +
        '<div class="row"><select data-ghhow aria-label="How to merge">' + x.methods.map((m) => '<option value="' + m + '"' + (m === how ? ' selected' : '') + '>' + names[m] + '</option>').join('') + '</select>' +
        (!x.fork ? '<label><input type="checkbox" data-ghdelbr' + (GH.delBranch ? ' checked' : '') + '> Delete the branch</label>' : '') + '<span class="grow"></span>' +
        '<button type="button" class="gh-btn ' + (sure ? 'sure' : 'pri') + '" data-ghact="merge"' + (blocked ? ' aria-disabled="true"' : dis('merge')) + '>' + (busy('merge') ? 'Merging…' : sure ? 'Click again to merge' : 'Merge') + '</button></div></div>';
    }
  }
  if (!x.canUpdate && !x.canWrite) return h + '<div class="gh-box"><div class="row"><span style="color:var(--muted);font-size:12.5px">You can comment on GitHub.</span><span class="grow"></span><a class="gh-btn" href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">Open on GitHub</a></div></div>';
  const text = GH.drafts[key] || '';
  const open = x.state === 'OPEN';
  const sure = GH.sure === 'close' + key;
  const closeWord = pr ? 'Close pull request' : 'Close issue';
  h += '<div class="gh-box"><textarea data-ghdraft="' + key + '" placeholder="Leave a comment (Markdown)" aria-label="Comment">' + esc(text) + '</textarea><div class="row">' +
    (open
      ? '<button type="button" class="gh-btn ' + (sure ? 'sure' : 'warn') + '" data-ghact="close"' + dis('close') + '>' + (busy('close') ? 'Closing…' : sure ? 'Click again to close' : text.trim() ? 'Close with comment' : closeWord) + '</button>' +
        (!pr ? '<button type="button" class="gh-btn" data-ghact="notplanned"' + dis('notplanned') + '>' + (busy('notplanned') ? 'Closing…' : 'Close as not planned') + '</button>' : '')
      : x.state === 'CLOSED' ? '<button type="button" class="gh-btn" data-ghact="reopen"' + dis('reopen') + '>' + (busy('reopen') ? 'Reopening…' : 'Reopen') + '</button>' : '') +
    '<span class="grow"></span><button type="button" class="gh-btn pri" data-ghact="comment"' + (text.trim() ? dis('comment') : ' aria-disabled="true"') + '>' + (busy('comment') ? 'Commenting…' : 'Comment') + '</button></div>' +
    (GH.actErr && GH.actErr.key === key ? '<div class="gh-err">' + esc(GH.actErr.text) + '</div>' : '') + '</div>';
  return h;
}
async function ghDo(what) {
  const x = GH.item;
  if (!x || GH.busy) return;
  const key = x.kind + x.number;
  // Merging and closing ask for a second click.
  if ((what === 'merge' || what === 'close') && GH.sure !== what + key) { GH.sure = what + key; ghPaintDetail(true); return; }
  GH.sure = null;
  GH.actErr = null;
  GH.busy = what + key;
  ghPaintDetail(true);
  const text = (GH.drafts[key] || '').trim();
  const send = (body) => post('/api/github/act', Object.assign({ id: GH.id, kind: x.kind, n: x.number }, body));
  try {
    if (what === 'comment') { await send({ action: 'comment', body: text }); delete GH.drafts[key]; }
    else if (what === 'close' || what === 'notplanned') {
      if (text) { await send({ action: 'comment', body: text }); delete GH.drafts[key]; }
      await send({ action: 'close', reason: what === 'notplanned' ? 'not planned' : 'completed' });
      toast('Closed #' + x.number);
    }
    else if (what === 'reopen') { await send({ action: 'reopen' }); toast('Reopened #' + x.number); }
    else if (what === 'ready') { await send({ action: 'ready' }); toast('#' + x.number + ' is ready for review'); }
    else if (what === 'merge') {
      const how = ($('#ghd [data-ghhow]') || {}).value || 'merge';
      const r = await send({ action: 'merge', method: how, deleteBranch: GH.delBranch && !x.fork });
      GH.sync = r && r.sync ? { n: x.number, from: r.sync.from, to: r.sync.to } : null;
      toast('Merged #' + x.number, GH.sync ? { label: 'Switch to ' + GH.sync.to, run: ghSync } : undefined);
    }
  } catch (e) {
    GH.actErr = { key, text: e.message };
  }
  GH.busy = null;
  if (!ghOn()) return;
  await ghLoadItem(x.number, true);
  ghLoadList(true);
}
/** The person's yes to the offer after a merge: switch to the default branch and pull it. */
async function ghSync() {
  const x = GH.item;
  const sy = GH.sync;
  if (!x || !sy || GH.busy) return;
  const key = x.kind + x.number;
  GH.actErr = null;
  GH.busy = 'sync' + key;
  ghPaintDetail(true);
  try {
    await post('/api/github/sync', { id: GH.id, branch: sy.to });
    GH.sync = null;
    toast('Switched to ' + sy.to + ' and pulled it');
    ghRefreshLocal();
  } catch (e) {
    GH.actErr = { key: 'sync' + key, text: e.message };
  }
  GH.busy = null;
  if (ghOn()) ghPaintDetail(true);
}
async function ghCreateIssue() {
  const dr = GH.drafts.newIssue || { title: '', body: '' };
  if (!dr.title.trim()) { toast('The issue needs a title'); const t = $('#ghNiT'); if (t) t.focus(); return; }
  if (GH.busy) return;
  GH.busy = 'create';
  ghPaintDetail(true);
  try {
    const r = await post('/api/github/issue', { id: GH.id, title: dr.title, body: dr.body, labels: dr.labels || [] });
    delete GH.drafts.newIssue;
    GH.busy = null;
    GH.newIssue = false;
    toast('Opened issue #' + r.number);
    if (!ghOn()) return;
    if (GH.state !== 'open') { GH.state = 'open'; ghPaintFilter(); }
    ghLoadList(true);
    ghPick(r.number);
  } catch (e) {
    GH.busy = null;
    toast('Could not open the issue: ' + e.message);
    ghPaintDetail(true);
  }
}
function ghWire() {
  const root = $('#ghd');
  root.addEventListener('click', (e) => {
    const t = e.target;
    const b = t.closest('button, [data-ghn]');
    if (!b || b.getAttribute('aria-disabled') === 'true') return;
    const d = b.dataset;
    if (d.ghn) return ghPick(Number(d.ghn));
    if (d.ghkind && d.ghkind !== GH.kind) { Object.assign(GH, { kind: d.ghkind, state: 'open', list: null, listErr: null, sel: null, item: null, newIssue: false }); ghPaintHead(); ghPaintFilter(); ghPaintRows(); ghPaintDetail(); return ghLoadList(); }
    if (d.ghstate && d.ghstate !== GH.state) { GH.state = d.ghstate; GH.list = null; ghPaintFilter(); ghPaintRows(); return ghLoadList(); }
    if (d.ghreload != null) { ghLoadList(); if (GH.sel) ghLoadItem(GH.sel, true); return; }
    if (d.ghback != null) { GH.sel = null; GH.newIssue = false; GH.newPr = false; GH.item = null; ghPaintHead(); ghPaintDetail(); for (const r of root.querySelectorAll('.gh-row')) r.setAttribute('aria-current', 'false'); return; }
    if (d.ghretry != null) return ghLoadItem(GH.sel);
    if (d.ghnew != null) { GH.newIssue = true; GH.sel = null; GH.lp = null; GH.lq = ''; ghPaintHead(); ghPaintDetail(); return; }
    if (d.ghlabedit != null) { const h = ghLabelsHere(); GH.lp = GH.lp && h && GH.lp === h.where ? null : h && h.where; GH.lq = ''; ghPaintLabels(); if (GH.lp) { ghLoadLabels(); const q = $('#ghLq'); if (q) q.focus(); } return; }
    if (d.ghlabq != null) return ghFilterLabel(d.ghlabq);
    if (d.ghnewpr != null) { GH.newPr = true; GH.sel = null; GH.item = null; for (const r of root.querySelectorAll('.gh-row')) r.setAttribute('aria-current', 'false'); ghPaintHead(); ghPaintDetail(); return ghLoadNewPr(); }
    if (d.ghnpreload != null) return ghLoadNewPr();
    if (d.ghnpcreate != null) return ghCreatePr();
    if (d.ghnbgo != null) return ghBranchGo();
    if (d.ghnppush != null) return ghPushToPr();
    if (d.ghaddlocal != null) { GH.addOpen = !GH.addOpen; GH.actErr = null; ghPatchLocal(true); if (GH.addOpen) { const m = $('#ghNbM'); if (m) m.focus(); } return; }
    if (d.ghsuggest) return ghSuggest(d.ghsuggest);
    if (d.ghskipall) { const np = ghCurNp(); ghSetSkip(d.ghskipall === 'none' && np ? GH.npSkip.concat(np.changes.map((c) => c.path)) : GH.npSkip.filter((p) => !(np && np.changes.some((c) => c.path === p)))); return ghRedraw(); }
    if (d.ghnpshow) { GH.newPr = false; ghPaintHead(); if (GH.state !== 'open') { GH.state = 'open'; ghPaintFilter(); ghLoadList(); } return ghPick(Number(d.ghnpshow)); }
    if (d.ghnpfile != null) { GH.npOpen[d.ghnpfile] = !ghNpFileOpen(Number(d.ghnpfile)); return ghPaintDetail(true); }
    if (d.ghcancel != null) { GH.newIssue = false; GH.newPr = false; ghPaintHead(); ghPaintDetail(); return; }
    if (d.ghcreate != null) return ghCreateIssue();
    if (d.ghfold === 'checks') { GH.open.checks = !ghChecksOpen(GH.item); return ghPaintDetail(true); }
    if (d.ghfold) { GH.open[d.ghfold] = !GH.open[d.ghfold]; return ghPaintDetail(true); }
    if (d.ghact) return ghDo(d.ghact);
    if (d.ghsync != null) return ghSync();
    if (d.ghsyncno != null) { GH.sync = null; GH.actErr = null; return ghPaintDetail(true); }
  });
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'ghQ') { GH.q = t.value; return ghPaintRows(); }
    if (t.dataset && t.dataset.ghdraft) {
      const had = !!(GH.drafts[t.dataset.ghdraft] || '').trim();
      GH.drafts[t.dataset.ghdraft] = t.value;
      // The buttons follow whether there's a comment (Comment on, Close with comment).
      if (had !== !!t.value.trim()) { const pos = t.selectionStart; ghPaintDetail(true); const n = $('#ghd [data-ghdraft]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }
      return;
    }
    if (t.id === 'ghNiT' || t.id === 'ghNiB') { GH.drafts.newIssue = { title: $('#ghNiT').value, body: $('#ghNiB').value, labels: (GH.drafts.newIssue || {}).labels || [] }; }
    if (t.id === 'ghLq') { GH.lq = t.value; return ghPaintLabels(); }
    if (t.id === 'ghNbB' || t.id === 'ghNbM') { GH.drafts.nb = { branch: ($('#ghNbB') || { value: '' }).value, message: ($('#ghNbM') || { value: '' }).value }; }
    if (t.id === 'ghNpT' || t.id === 'ghNpB') { const dr = ghNpDraft(); dr.title = $('#ghNpT').value; dr.body = $('#ghNpB').value; dr.touched = true; }
  });
  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.ghlab != null) return ghToggleLabel(t.dataset.ghlab, t.checked);
    if (t.dataset && t.dataset.ghhow != null) { GH.mergeHow = t.value; GH.sure = null; }
    if (t.dataset && t.dataset.ghdelbr != null) GH.delBranch = t.checked;
    if (t.dataset && t.dataset.ghnpdraft != null) ghNpDraft().draft = t.checked;
    if (t.dataset && t.dataset.ghskip != null) { const p = t.dataset.ghskip; ghSetSkip(t.checked ? GH.npSkip.filter((x) => x !== p) : GH.npSkip.concat(p)); ghRedraw(); }
    if (t.dataset && t.dataset.ghnpbase != null) { GH.npBase = t.value; ghLoadNewPr(); }
  });
  root.addEventListener('keydown', (e) => {
    const t = e.target;
    // ⌘/Ctrl+Enter sends a comment, the new issue or the pull request; Enter makes the branch.
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      if (t.dataset && t.dataset.ghdraft) { e.preventDefault(); return ghDo('comment'); }
      if (t.id === 'ghNiT' || t.id === 'ghNiB') { e.preventDefault(); return ghCreateIssue(); }
      if (t.id === 'ghNpT' || t.id === 'ghNpB') { e.preventDefault(); return ghCreatePr(); }
      if (t.id === 'ghNbB' || t.id === 'ghNbM') { e.preventDefault(); return ghBranchGo(); }
    }
    if (e.key === 'Enter' && t.id === 'ghNbB') { e.preventDefault(); return ghBranchGo(); }
    if (e.key === 'Escape' && GH.sure) { GH.sure = null; ghPaintDetail(true); }
    if (e.key === 'Escape' && GH.lp && t.closest && t.closest('#ghLabs')) { e.preventDefault(); GH.lp = null; GH.lq = ''; ghPaintLabels(); const b = $('#ghLabs [data-ghlabedit]'); if (b) b.focus(); return; }
    if (e.key === 'Enter' && t.id === 'ghLq') { e.preventDefault(); const c = $('#ghLabs [data-ghlab]'); if (c) { c.checked = !c.checked; ghToggleLabel(c.dataset.ghlab, c.checked); } return; }
    // Up and down move through the list.
    const row = t.closest && t.closest('.gh-row');
    if (row && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const rows = [...root.querySelectorAll('.gh-row')];
      const next = rows[rows.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (next) { next.focus(); ghPick(Number(next.dataset.ghn)); }
    }
  });
}
// While a dashboard is on screen, its list keeps up with GitHub (every minute, and when the pane comes back).
setInterval(() => { if (ghOn() && paneVisible && !document.hidden && !GH.busy) { ghLoadList(true); if (GH.sel && GH.item && !GH.drafts[GH.item.kind + GH.item.number]) ghLoadItem(GH.sel, true); } }, 60_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && ghOn()) ghLoadList(true); });

// ---- New pull request: the branch checked out here, against its base, as GitHub will see it ----
async function ghLoadNewPr() {
  const seq = ++GH.iseq;
  GH.npErr = null;
  GH.npLoading = true;
  ghPaintDetail(true);
  try {
    const r = await api('/api/github/newpr?id=' + encodeURIComponent(GH.id) + (GH.npBase ? '&base=' + encodeURIComponent(GH.npBase) : ''));
    if (seq !== GH.iseq || !ghOn() || !GH.newPr) return;
    GH.np = r;
  } catch (e) {
    if (seq !== GH.iseq || !ghOn() || !GH.newPr) return;
    GH.npErr = e.message;
  }
  GH.npLoading = false;
  ghPaintDetail(true);
}
/** What's typed for this branch's pull request, filled from its commits until it's edited. */
function ghNpDraft() {
  const np = GH.np;
  const key = 'pr:' + (np ? np.branch : '');
  const cs = np ? np.commits : [];
  const fill = { title: cs.length === 1 ? cs[0].subject : np && np.branch ? np.branch.replace(/^[^/]*\//, '').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '', body: cs.length === 1 ? cs[0].body : cs.slice().reverse().map((c) => '- ' + c.subject).join('\n'), draft: false };
  const dr = GH.drafts[key];
  if (!dr || (!dr.touched && dr.from !== cs.map((c) => c.sha).join())) GH.drafts[key] = Object.assign(fill, { from: cs.map((c) => c.sha).join(), touched: false, draft: dr ? dr.draft : false });
  return GH.drafts[key];
}
/** A file's diff shows open when there are few files and it is short. */
function ghNpFileOpen(i) {
  if (GH.npOpen[i] != null) return GH.npOpen[i];
  const f = GH.np && GH.np.files[i];
  return !!f && GH.np.files.length <= 8 && f.additions + f.deletions <= 400;
}
/** One file's part of the diff, as coloured lines. */
function ghDiffHtml(text) {
  const lines = text.split('\n');
  const head = lines.findIndex((l) => l.startsWith('@@'));
  if (head < 0) return '<div class="gh-dl gh-dm">' + (/^Binary files/m.test(text) ? 'Binary file' : 'No changes to show') + '</div>';
  const body = lines.slice(head);
  const cut = body.length > 2000;
  return body.slice(0, 2000).map((l) => '<div class="gh-dl' + (l.startsWith('@@') ? ' gh-dh' : l[0] === '+' ? ' gh-da' : l[0] === '-' ? ' gh-dd' : l[0] === '\\' ? ' gh-dm' : '') + '">' + (esc(l) || ' ') + '</div>').join('') +
    (cut ? '<div class="gh-dl gh-dm">' + (body.length - 2000) + ' more lines</div>' : '');
}
function ghNewPrHtml(back) {
  const np = GH.np;
  let h = '<div class="gh-in">' + back + '<h2>New pull request</h2>';
  if (GH.npErr && !np) return h + '<div class="gh-note"><b>Could not read the branch</b>' + esc(GH.npErr) + '<br><br><button type="button" class="gh-btn" data-ghnpreload>Try again</button></div></div>';
  if (!np) return h + '<div class="gh-load">Reading the branch…</div></div>';
  const ext = (url, label) => '<a class="gh-btn" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + GH_I.ext + '<span>' + label + '</span></a>';
  const note = (icon, cls, title, small, extra) => '<div class="gh-box"><div class="st" style="margin:0"><span class="gh-ck ' + cls + '">' + GH_I[icon] + '</span><div style="flex:1">' + title + (small ? '<small>' + small + '</small>' : '') + '</div>' + (extra || '') + '</div></div>';
  const bases = '<select data-ghnpbase aria-label="Base branch">' + np.bases.map((b) => '<option' + (b === np.base ? ' selected' : '') + '>' + esc(b) + '</option>').join('') + (np.bases.includes(np.base) ? '' : '<option selected>' + esc(np.base) + '</option>') + '</select>';
  h += '<div class="gh-br"><span>Into</span><span class="gh-box" style="margin:0;padding:0;background:none;box-shadow:none">' + bases + '</span><span>from</span><code>' + esc(np.branch || 'no branch') + '</code>' + (np.ahead ? '<span>' + np.ahead + ' commit' + (np.ahead === 1 ? '' : 's') + '</span>' : '') +
    '<span class="grow" style="flex:1"></span><button type="button" class="gh-btn ib' + (GH.npLoading ? ' spin' : '') + '" data-ghnpreload aria-label="Read the branch again" title="Read the branch again">' + GH_I.reload + '</button></div>';
  // On the base branch (or none): changes here go to a new branch first, made from this view.
  if (!np.branch || np.branch === np.base) {
    const where = np.branch ? 'You’re on ' + esc(np.base) : 'No branch is checked out';
    if (!np.uncommitted && !np.unpushed) return h + note('dot', 'pending', where, 'Make some changes, then read it again: you can put them on a new branch from here.') + '</div>';
    const what = [np.uncommitted && np.uncommitted + ' uncommitted change' + (np.uncommitted === 1 ? '' : 's'), np.unpushed && np.unpushed + ' commit' + (np.unpushed === 1 ? '' : 's') + ' not on ' + esc(np.remote) + '/' + esc(np.base)].filter(Boolean).join(' and ');
    return h + note('dot', 'pending', where + ', with ' + what, 'Put them on a new branch to open a pull request from it.') + ghBranchForm(np, true) + (np.uncommitted ? ghChangesHtml(np) : '') + '</div>';
  }
  // The branch has its pull request already: what's here that isn't in it goes there (commit, push).
  if (np.existing) {
    const pr = '#' + np.existing.number;
    h += note('ok', 'passed', 'Changes on ' + esc(np.branch) + ' go to ' + pr, esc(np.existing.title), '<button type="button" class="gh-btn" data-ghnpshow="' + np.existing.number + '">Show it</button>');
    const c = np.unpushedHere;
    const commits = c + ' commit' + (c === 1 ? '' : 's');
    if (np.uncommitted) h += note('dot', 'pending', np.uncommitted + ' uncommitted change' + (np.uncommitted === 1 ? ' isn’t' : 's aren’t') + ' in ' + pr + ' yet', 'Commit the ones you pick and push them' + (c ? ', with the ' + commits + ' not pushed yet' : '') + '.') + ghBranchForm(np, false) + ghChangesHtml(np);
    else if (np.needsPush) h += '<div class="gh-box"><div class="st"><span class="gh-ck pending">' + GH_I.dot + '</span><div>' + commits + ' aren’t on GitHub yet<small>Push them to add them to ' + pr + '.</small></div></div><div class="row"><span class="grow"></span><button type="button" class="gh-btn pri" data-ghnppush' + (GH.busy ? ' aria-disabled="true"' : '') + '>' + (GH.busy === 'branch' ? 'Pushing…' : 'Push to ' + pr) + '</button></div>' + (GH.actErr && GH.actErr.key === 'branch' ? '<div class="gh-err">' + esc(GH.actErr.text) + '</div>' : '') + '</div>';
    else h += note('ok', 'passed', pr + ' is up to date with your branch', 'Nothing here that GitHub doesn’t have.');
  }
  if (!np.ahead) return h + note('dot', 'pending', 'Nothing to compare', esc(np.branch) + ' has no commits that aren’t on ' + esc(np.base) + ' yet.') + '</div>';
  if (np.uncommitted && !np.existing) h += note('dot', 'pending', np.uncommitted + ' uncommitted change' + (np.uncommitted === 1 ? ' isn’t' : 's aren’t') + ' included', 'Commit them to ' + esc(np.branch) + ' to add them.') + ghBranchForm(np, false) + ghChangesHtml(np);
  if (!np.existing) {
    const dr = ghNpDraft();
    const busy = GH.busy === 'newpr';
    h += '<div class="gh-box"><input type="text" id="ghNpT" placeholder="Title" aria-label="Title" value="' + esc(dr.title) + '"><div class="gh-ta"><textarea id="ghNpB" placeholder="Describe the change (Markdown)" aria-label="Description" style="min-height:120px">' + esc(dr.body) + '</textarea>' + ghSparkle(np, 'pr', 'Write the title and description') + '</div>' +
      '<div class="row"><label><input type="checkbox" data-ghnpdraft' + (dr.draft ? ' checked' : '') + '> Draft</label><span class="grow"></span>' +
      (np.needsPush ? '<span style="color:var(--muted);font-size:12px">' + (np.pushed ? 'Pushes the new commits to ' : 'Pushes ' + esc(np.branch) + ' to ') + esc(np.remote) + ' first</span>' : '') +
      '<button type="button" class="gh-btn pri" data-ghnpcreate' + (busy || GH.busy ? ' aria-disabled="true"' : '') + '>' + (busy ? (np.needsPush ? 'Pushing…' : 'Creating…') : np.needsPush ? 'Push and create' : 'Create pull request') + '</button></div>' +
      (GH.actErr && GH.actErr.key === 'newpr' ? '<div class="gh-err">' + esc(GH.actErr.text) + '</div>' : '') + '</div>';
  }
  h += '<div class="gh-sec"><div class="gh-sh"><span>' + np.ahead + ' commit' + (np.ahead === 1 ? '' : 's') + '</span>' + ext('https://github.com/' + np.slug + '/compare/' + encodeURIComponent(np.base) + '...' + encodeURIComponent(np.branch), 'Compare on GitHub').replace('class="gh-btn"', 'class="gh-btn" style="height:24px;font-size:11.5px"') + '</div><ul class="gh-files">' +
    np.commits.map((c) => '<li><code style="flex:none;color:var(--faint);font:11.5px ui-monospace,SFMono-Regular,Menlo,monospace">' + esc(c.sha.slice(0, 7)) + '</code><span class="p" style="direction:ltr" title="' + esc(c.subject) + '">' + esc(c.subject) + '</span><span style="color:var(--faint);font-size:11.5px">' + esc(ghAgo(c.at)) + '</span></li>').join('') + '</ul></div>';
  const adds = np.files.reduce((n, f) => n + f.additions, 0), dels = np.files.reduce((n, f) => n + f.deletions, 0);
  // The diff, split by file, in the files' order.
  const parts = {};
  for (const chunk of np.diff.split(/^(?=diff --git )/m)) { const m = /^diff --git a\/.* b\/(.*)$/m.exec(chunk); if (m) parts[m[1]] = chunk; }
  h += '<div class="gh-sec"><div class="gh-sh"><span>' + np.files.length + ' file' + (np.files.length === 1 ? '' : 's') + ' changed <span class="gh-add">+' + adds + '</span> <span class="gh-del">−' + dels + '</span></span></div><div class="gh-diff">' +
    np.files.map((f, i) => {
      const open = ghNpFileOpen(i);
      return '<div class="gh-df"><button type="button" class="gh-sum gh-dfh" data-ghnpfile="' + i + '" aria-expanded="' + open + '"><span class="chev" style="transform:rotate(' + (open ? 0 : -90) + 'deg)">' + GH_I.chev + '</span><span class="ct ' + esc(f.status) + '">' + esc(f.status) + '</span><span class="p" title="' + esc(f.path) + '"><bdi>' + esc(f.path) + '</bdi></span><span class="gh-add">+' + f.additions + '</span><span class="gh-del">−' + f.deletions + '</span></button>' +
        (open ? '<div class="gh-dc">' + (parts[f.path] != null ? ghDiffHtml(parts[f.path]) : '<div class="gh-dl gh-dm">' + (np.diffCut ? 'The diff is too long to show here' : 'No changes to show') + '</div>') + '</div>' : '') + '</div>';
    }).join('') + '</div></div>';
  return h + '</div>';
}
/** The form that makes a branch here (on the base) and/or commits every change, as the person. */
function ghBranchForm(np, branch) {
  const dr = GH.drafts.nb || (GH.drafts.nb = { branch: '', message: '' });
  const busy = GH.busy === 'branch';
  const n = ghPicked(np);
  const ch = (k) => k + ' change' + (k === 1 ? '' : 's');
  const label = branch ? (n ? 'Create branch and commit' : 'Create branch') : np.existing ? 'Commit and push to #' + np.existing.number : 'Commit ' + ch(n);
  return '<div class="gh-box">' +
    (branch ? '<input type="text" id="ghNbB" placeholder="New branch name, like fix-login" aria-label="New branch name" value="' + esc(dr.branch) + '" spellcheck="false" autocomplete="off">' : '') +
    (np.uncommitted ? '<div class="gh-ta"><textarea id="ghNbM" placeholder="' + (n ? 'Commit message for the ' + (n === np.uncommitted ? '' : n + ' picked ') + (n === np.uncommitted ? ch(n) : 'change' + (n === 1 ? '' : 's')) : 'No changes picked to commit') + '" aria-label="Commit message"' + (n ? '' : ' disabled') + '>' + esc(dr.message) + '</textarea>' + ghSparkle(np, 'commit', branch ? 'Write the commit message and branch name' : 'Write the commit message') + '</div>' : '') +
    '<div class="row"><span style="color:var(--muted);font-size:12px">' + (branch && np.unpushed ? esc(np.base) + ' keeps its ' + np.unpushed + ' local commit' + (np.unpushed === 1 ? '' : 's') + ' too. ' : '') + (!np.uncommitted ? '' : n === np.uncommitted ? 'Commits every change below.' : n ? 'Commits the ' + ch(n) + ' checked below; the rest stay uncommitted.' : branch ? 'The changes come along uncommitted.' : '') + '</span><span class="grow"></span>' +
    '<button type="button" class="gh-btn pri" data-ghnbgo' + (GH.busy || (!branch && !n) ? ' aria-disabled="true"' : '') + '>' + (busy ? 'Working…' : label) + '</button></div>' +
    (GH.actErr && GH.actErr.key === 'branch' ? '<div class="gh-err">' + esc(GH.actErr.text) + '</div>' : '') + '</div>';
}
/** ❇️ in a text box's corner: an agent writes it from the changes (github.ts suggestText). */
function ghSparkle(np, what, label) {
  if (!np.writer) return '';
  const busy = GH.busy === 'suggest';
  return '<button type="button" class="gh-spark' + (busy ? ' on' : '') + '" data-ghsuggest="' + what + '"' + (GH.busy ? ' aria-disabled="true"' : '') + ' aria-label="' + esc(label + ' with ' + np.writer) + '" title="' + esc(busy ? np.writer + ' is writing…' : label + ' with ' + np.writer) + '"><span aria-hidden="true">❇️</span>' + (busy ? '<span class="w">Writing…</span>' : '') + '</button>';
}
async function ghSuggest(what) {
  const np = ghCurNp();
  if (!np || GH.busy) return;
  GH.busy = 'suggest';
  GH.actErr = null;
  ghRedraw();
  try {
    if (what === 'commit' && !ghPicked(np)) throw new Error('Pick at least one change to describe');
    const r = await post('/api/github/suggest', { id: GH.id, what, base: np.base, skip: GH.npSkip });
    GH.busy = null;
    if (what === 'commit') {
      const dr = GH.drafts.nb || (GH.drafts.nb = { branch: '', message: '' });
      dr.message = r.message || dr.message;
      if (!dr.branch.trim() && r.branch && (!np.branch || np.branch === np.base)) dr.branch = r.branch;
    } else {
      const dr = ghNpDraft();
      dr.title = r.title || dr.title;
      dr.body = r.body != null ? r.body : dr.body;
      dr.touched = true;
    }
  } catch (e) {
    GH.busy = null;
    GH.actErr = { key: what === 'pr' ? 'newpr' : 'branch', text: e.message };
  }
  if (ghOn()) ghRedraw();
}
/** The uncommitted files, as git status lists them. */
/** How many of the uncommitted changes are picked to commit. */
function ghPicked(np) { return np.uncommitted - np.changes.filter((c) => GH.npSkip.includes(c.path)).length; }
function ghChangesHtml(np) {
  const st = (s) => (s === '??' ? 'A' : s[0] === 'D' || s[1] === 'D' ? 'D' : s[0] === 'R' ? 'R' : s[0] === 'A' ? 'A' : 'M');
  const n = ghPicked(np);
  return '<div class="gh-sec"><div class="gh-sh"><span>Uncommitted changes · ' + n + ' of ' + np.uncommitted + ' picked</span><button type="button" class="gh-btn" style="height:24px;font-size:11.5px" data-ghskipall="' + (n ? 'none' : 'all') + '">' + (n ? 'Pick none' : 'Pick all') + '</button></div><ul class="gh-files gh-pick">' +
    np.changes.map((c) => '<li><label title="' + esc(c.from ? c.from + ' → ' + c.path : c.path) + '"><input type="checkbox" data-ghskip="' + esc(c.path) + '"' + (GH.npSkip.includes(c.path) ? '' : ' checked') + '><span class="ct ' + st(c.status) + '">' + st(c.status) + '</span><span class="p"><bdi>' + esc(c.path) + '</bdi></span></label></li>').join('') +
    (np.uncommitted > np.changes.length ? '<li style="color:var(--faint)">and ' + (np.uncommitted - np.changes.length) + ' more</li>' : '') + '</ul></div>';
}
async function ghBranchGo() {
  const np = ghCurNp();
  if (!np || GH.busy) return;
  const dr = GH.drafts.nb || { branch: '', message: '' };
  const making = !np.branch || np.branch === np.base;
  if (making && !dr.branch.trim()) { toast('Name the new branch'); const t = $('#ghNbB'); if (t) t.focus(); return; }
  const n = ghPicked(np);
  if (!making && !n) return;
  if (n && !dr.message.trim()) { toast('Write a commit message'); const t = $('#ghNbM'); if (t) t.focus(); return; }
  GH.busy = 'branch';
  GH.actErr = null;
  ghRedraw();
  try {
    const push = !making && !!np.existing;
    await post('/api/github/branch', { id: GH.id, branch: making ? dr.branch.trim() : '', message: n ? dr.message.trim() : '', skip: GH.npSkip, push });
    toast(making ? 'Now on ' + dr.branch.trim() : push ? 'Pushed to #' + np.existing.number : 'Committed to ' + np.branch);
    delete GH.drafts.nb;
    GH.busy = null;
    // A new branch takes the remote's default base.
    if (making) GH.npBase = null;
    GH.addOpen = false;
    if (ghOn() && GH.newPr) ghLoadNewPr();
    else if (ghOn() && GH.sel) { await ghRefreshLocal(); ghLoadItem(GH.sel, true); }
  } catch (e) {
    GH.busy = null;
    GH.actErr = { key: 'branch', text: e.message };
    ghRedraw();
  }
}
/** Push the branch's commits to its open pull request. */
async function ghPushToPr() {
  const np = ghCurNp();
  if (!np || !np.existing || GH.busy) return;
  GH.busy = 'branch';
  GH.actErr = null;
  ghRedraw();
  try {
    await post('/api/github/branch', { id: GH.id, push: true });
    toast('Pushed to #' + np.existing.number);
    GH.busy = null;
    if (ghOn() && GH.newPr) ghLoadNewPr();
    else if (ghOn() && GH.sel) { await ghRefreshLocal(); ghLoadItem(GH.sel, true); }
  } catch (e) {
    GH.busy = null;
    GH.actErr = { key: 'branch', text: e.message };
    ghRedraw();
  }
}
async function ghCreatePr() {
  const np = GH.np;
  if (!np || np.existing || GH.busy) return;
  const dr = ghNpDraft();
  if (!dr.title.trim()) { toast('The pull request needs a title'); const t = $('#ghNpT'); if (t) t.focus(); return; }
  GH.busy = 'newpr';
  GH.actErr = null;
  ghPaintDetail(true);
  try {
    const r = await post('/api/github/pr', { id: GH.id, base: np.base, title: dr.title, body: dr.body, draft: !!dr.draft, push: !!np.needsPush });
    delete GH.drafts['pr:' + np.branch];
    GH.busy = null;
    toast('Opened pull request #' + r.number);
    if (!ghOn()) return;
    GH.newPr = false; GH.np = null;
    ghPaintHead();
    if (GH.state !== 'open') { GH.state = 'open'; ghPaintFilter(); }
    ghLoadList(true);
    ghPick(r.number);
  } catch (e) {
    GH.busy = null;
    GH.actErr = { key: 'newpr', text: e.message };
    ghPaintDetail(true);
  }
}

/** The + menu's GitHub Dashboard: the project's, opened in the workbench (made the first time). */
const ghStatusCache = new Map();
/** What the viewer is asked about a project: its path or, for a repo@host (a machine key), the path there and the host. */
function ghWhere(key) {
  const mk = parseMachineKey(key);
  return mk ? (mk.repo ? { repo: mk.repo, alias: mk.alias } : null) : key ? { repo: key } : null;
}
async function ghStatusOf(repo) {
  const w = ghWhere(repo);
  if (!w) return null;
  try { const r = await api('/api/github/status?repo=' + encodeURIComponent(w.repo) + (w.alias ? '&alias=' + encodeURIComponent(w.alias) : '')); ghStatusCache.set(repo, r); return r; } catch { return ghStatusCache.get(repo) || null; }
}
/** The GitHub Dashboard key (Ctrl+Shift+G): the + menu's project's, when it's on GitHub. */
async function ghOpenHere() {
  // A remote shell's project is its repo@host.
  const t = state.alone && state.alone[0] === 't' ? termBy(Number(state.alone.slice(1))) : null;
  const where = plusFolder() || (t && t.host && t.repo ? { path: machineKey(t.host, t.repo), name: machineLabel({ alias: t.host, repo: t.repo }) } : null);
  const far = where && parseMachineKey(where.path);
  const st = where ? await ghStatusOf(where.path) : null;
  if (st && st.available) return ghOpenFor(where.path);
  toast(!where ? 'Pick a project first: the GitHub Dashboard is a project’s' : 'No GitHub Dashboard for ' + where.name + ': it has no GitHub remote, or gh isn’t installed' + (far ? ' on ' + far.alias + ', or arteffect isn’t running there' : ''));
}
async function ghOpenFor(repo) {
  try {
    const r = await post('/api/github/open', ghWhere(repo));
    await loadList();
    toHost({ type: 'open', id: r.id });
  } catch (e) {
    toast('Could not open the GitHub Dashboard: ' + e.message);
  }
}
`;
