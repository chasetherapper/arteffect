/**
 * First-run setup in the viewer (and so in the desktop app): pick where exhibits live,
 * pick code folders, connect the agents found on this machine, then see that they work.
 * Talks to /api/setup*, which wraps the same code as `arteffect setup`.
 *
 * Inlined into APP_HTML's <style> and <script>, so no backticks or dollar-brace in here.
 */

export const ONBOARDING_CSS = String.raw`
  #onboard:empty { display: none; }
  .ob-bg { position: fixed; inset: 0; z-index: 70; background: var(--bg); display: flex; align-items: center; justify-content: center; padding: 24px; }
  body.overlay .ob-bg, .ob-bg.full { padding: 0; }
  .ob { position: relative; width: 1180px; height: 820px; max-width: 100%; max-height: 100%; display: flex; overflow: hidden; border-radius: 14px; background: var(--panel); box-shadow: var(--pop); font-size: 14px; -webkit-font-smoothing: antialiased; }
  .ob-bg.full .ob { width: 100%; height: 100%; border-radius: 0; box-shadow: none; }
  .ob-art { flex: none; width: 43%; max-width: 480px; position: relative; overflow: hidden; background-color: var(--ghost); background-image: radial-gradient(var(--line) 1.2px, transparent 1.2px); background-size: 18px 18px; border-right: 1px solid var(--line); }
  .ob-art .stage { position: absolute; left: 50%; top: 50%; width: 480px; height: 720px; margin: -360px 0 0 -240px; }
  .ob-art .mark { position: absolute; left: 28px; bottom: 26px; display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; letter-spacing: -0.01em; }
  .ob-art .drag { position: absolute; left: 0; right: 0; top: 0; height: 44px; }
  .ob-card { position: absolute; border-radius: 12px; background: var(--panel); box-shadow: 0 1px 2px rgb(0 0 0 / 6%), 0 18px 40px rgb(0 0 0 / 10%); box-sizing: border-box; }
  .ob-bar { display: block; border-radius: 3px; background: var(--sel); }
  .ob-bubble { padding: 9px 12px; border-radius: 4px 12px 12px 12px; background: var(--panel); box-shadow: 0 1px 2px rgb(0 0 0 / 6%), 0 10px 24px rgb(0 0 0 / 10%); font-size: 12px; line-height: 1.45; white-space: nowrap; }
  .ob-av { flex: none; width: 26px; height: 26px; border-radius: 50%; background: var(--accent); color: #fff; font-size: 11px; font-weight: 600; display: flex; align-items: center; justify-content: center; }
  .ob-tile { position: absolute; width: 64px; height: 64px; border-radius: 18px; background: #fff; display: flex; align-items: center; justify-content: center; transition: box-shadow 200ms, opacity 200ms; }
  .ob-tile.on { box-shadow: 0 0 0 1.5px var(--fg), 0 12px 28px rgb(0 0 0 / 12%); }
  .ob-tile.off { opacity: 0.5; box-shadow: 0 0 0 1px var(--line); }
  .ob-main { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 56px 72px 32px; overflow: auto; }
  .ob-prog { display: flex; align-items: center; gap: 14px; }
  .ob-prog .segs { display: flex; gap: 5px; }
  .ob-prog .segs i { display: block; height: 4px; width: 12px; border-radius: 2px; background: var(--line); transition: all 220ms; }
  .ob-prog .segs i.done { background: var(--fg); }
  .ob-prog .segs i.cur { width: 28px; background: var(--fg); }
  .ob-prog span { font-size: 12px; font-weight: 500; color: var(--muted); }
  .ob-close { margin-left: auto; }
  .ob-body { flex: 1; padding-top: 32px; display: flex; flex-direction: column; gap: 28px; }
  .ob h1 { margin: 0; font-size: 32px; line-height: 1.15; font-weight: 600; letter-spacing: -0.025em; }
  .ob .lede { margin: 12px 0 0; max-width: 440px; color: var(--soft); font-size: 15px; line-height: 1.55; }
  .ob-field { display: flex; flex-direction: column; gap: 10px; }
  .ob-field > label, .ob-field > .lbl { font-size: 13px; font-weight: 600; }
  .ob-field .hint { color: var(--muted); font-size: 12px; line-height: 1.5; }
  .ob-input { display: flex; align-items: center; gap: 10px; height: 44px; padding: 0 6px 0 14px; border-radius: 10px; background: var(--ghost); box-shadow: inset 0 0 0 1px var(--line); }
  .ob-input:focus-within { box-shadow: inset 0 0 0 1.5px var(--fg); }
  .ob-input input { all: unset; flex: 1; min-width: 0; font: 13px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .ob-btn2 { all: unset; box-sizing: border-box; height: 32px; padding: 0 12px; border-radius: 7px; background: var(--panel); box-shadow: 0 0 0 1px var(--line), 0 1px 2px rgb(0 0 0 / 4%); cursor: pointer; font-size: 13px; font-weight: 500; }
  .ob-btn2:focus-visible, .ob-primary:focus-visible, .ob-link:focus-visible, .ob-swl:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
  .ob-list { display: flex; flex-direction: column; gap: 8px; }
  .ob-root { display: flex; align-items: center; gap: 14px; min-height: 52px; padding: 0 16px; border-radius: 10px; cursor: pointer; background: var(--ghost); box-shadow: inset 0 0 0 1px var(--line); transition: box-shadow 160ms; }
  .ob-root.on { background: var(--panel); box-shadow: inset 0 0 0 1.5px var(--fg); }
  .ob-root input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .ob-root .box { flex: none; width: 18px; height: 18px; border-radius: 6px; display: flex; align-items: center; justify-content: center; box-shadow: inset 0 0 0 1.5px var(--done); color: var(--panel); }
  .ob-root.on .box { background: var(--fg); box-shadow: none; }
  .ob-root .box svg { opacity: 0; }
  .ob-root.on .box svg { opacity: 1; }
  .ob-root .p { flex: 1; font: 13px ui-monospace, SFMono-Regular, Menlo, monospace; }
  .ob-root .n { color: var(--muted); font-size: 12px; }
  .ob-agents { display: flex; flex-direction: column; border-radius: 12px; box-shadow: inset 0 0 0 1px var(--line); }
  .ob-row { display: flex; align-items: center; gap: 14px; min-height: 60px; padding: 0 16px; border-bottom: 1px solid var(--line); }
  .ob-row:last-child { border-bottom: 0; }
  .ob-row.multi { padding-top: 12px; padding-bottom: 12px; align-items: flex-start; }
  .ob-row.multi .ob-logo, .ob-row.multi .ob-swl { margin-top: 2px; }
  .ob-row .t small.plain { font-family: inherit; }
  .ob-swl { display: flex; cursor: pointer; }
  .ob-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .ob-chip { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 10px; border-radius: 13px; font-size: 12px; font-weight: 500; cursor: pointer; color: var(--soft); box-shadow: inset 0 0 0 1px var(--line); }
  .ob-chip.on { color: var(--panel); background: var(--fg); box-shadow: none; padding-left: 8px; }
  .ob-chip:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .ob-chip svg { width: 10px; height: 10px; }
  .ob-row.missing { opacity: 0.55; cursor: default; }
  .ob-logo { flex: none; width: 36px; height: 36px; border-radius: 10px; background: #fff; box-shadow: 0 0 0 1px var(--line), 0 1px 2px rgb(0 0 0 / 5%); display: flex; align-items: center; justify-content: center; }
  .ob-row .t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .ob-row .t b { font-weight: 600; }
  .ob-row .t b span { font-weight: 400; color: var(--muted); }
  .ob-row .t small { font-size: 12px; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .ob-row .t small.warn { color: #9a5b00; font-family: inherit; }
  .ob-row input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .ob-sw { flex: none; position: relative; width: 40px; height: 24px; border-radius: 12px; background: var(--done); transition: background 160ms; }
  .ob-sw::after { content: ''; position: absolute; top: 2px; left: 2px; width: 20px; height: 20px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgb(0 0 0 / 18%); transition: left 160ms; }
  .ob-row.on .ob-sw { background: var(--accent); }
  .ob-row.on .ob-sw::after { left: 18px; }
  .ob-results { display: flex; flex-direction: column; gap: 12px; }
  .ob-results div { display: flex; align-items: center; gap: 12px; }
  .ob-results img { width: 20px; height: 20px; }
  .ob-results .name { flex: 1; font-weight: 500; }
  .ob-results .ok { color: var(--live); font-weight: 500; font-size: 13px; }
  .ob-results .bad { color: #9a5b00; font-weight: 500; font-size: 13px; text-align: right; max-width: 60%; }
  .ob-try { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 6px 6px 6px 16px; border-radius: 10px; background: var(--ghost); box-shadow: inset 0 0 0 1px var(--line); }
  .ob-try span { flex: 1; }
  .ob-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-top: 20px; }
  .ob-foot .ob-note { color: var(--muted); font-size: 12px; }
  .ob-foot code { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--soft); }
  .ob-link { all: unset; cursor: pointer; height: 44px; padding: 0 4px; font-size: 14px; font-weight: 500; color: var(--soft); }
  .ob-primary { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 10px; height: 44px; padding: 0 20px 0 22px; border-radius: 22px; cursor: pointer; font-size: 14px; font-weight: 600; color: var(--panel); background: var(--fg); box-shadow: 0 1px 2px rgb(0 0 0 / 20%), 0 8px 20px rgb(0 0 0 / 12%); }
  .ob-primary[disabled] { opacity: 0.6; cursor: progress; }
  .ob-err { color: var(--del-fg); font-size: 13px; }
  @media (max-width: 820px) { .ob-art { display: none; } .ob-main { padding: 40px 28px 28px; } }
`;

export const ONBOARDING_HTML = '<div id="onboard"></div>';

export const ONBOARDING_JS = String.raw`
// ---- onboarding ---------------------------------------------------------------------
const OB_STEPS = ['Welcome', 'Your code', 'Your agents', 'Ready'];
const ob = { step: 0, s: null, home: '', roots: [], on: {}, results: null, busy: false, err: '', closable: false, copied: false };
const LOGO = (kind) => '/__arteffect/logos/' + kind + '.svg';
const LOGO_SIZE = { 'claude-code': 22, codex: 26, cursor: 20, opencode: 18 };
const MARK = (c, s) => '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="' + c + '" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><rect x="7.5" y="7.5" width="9" height="9" rx="1.5" fill="' + c + '"/></svg>';
const OB_FOLDER = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const OB_CHECK = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';
const OB_ARROW = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

async function maybeOnboard() {
  let s;
  try { s = await api('/api/setup'); } catch { return; }
  if (!s.onboarded || QS.get('onboarding') === '1') openOnboarding(0, s, false);
}

async function openOnboarding(step, s, closable) {
  try { ob.s = s || (await api('/api/setup')); } catch (e) { toast('Could not load setup: ' + e.message); return; }
  ob.step = step;
  ob.closable = !!closable;
  ob.home = ob.s.home;
  ob.roots = ob.s.roots.map((r) => Object.assign({}, r));
  ob.on = {};
  // Connected agents stay on; on a first run, every agent found here starts on.
  ob.s.agents.forEach((a) => (ob.on[a.id] = a.connected || (!ob.s.onboarded && a.installed)));
  ob.results = null;
  ob.err = '';
  ob.copied = false;
  paintOnboarding();
}

function closeOnboarding() { $('#onboard').innerHTML = ''; }

const obAgentLabel = (a) => a.name + (a.profile ? ' (' + a.profile + ')' : '');
/** Agents for the list: the installed profiles of one agent share a row. */
function obAgentRows() {
  const rows = [];
  const seen = {};
  ob.s.agents.forEach((a) => {
    const key = a.installed ? a.kind : a.id;
    if (seen[key]) seen[key].push(a);
    else { seen[key] = [a]; rows.push(seen[key]); }
  });
  return rows;
}
const obPicked = () => ob.s.agents.filter((a) => a.installed && ob.on[a.id]);

function obArt() {
  const st = ob.step;
  let h = '';
  if (st === 0) {
    h += '<div class="ob-card" style="left:92px;top:150px;width:260px;height:190px;transform:rotate(-6deg);padding:16px;display:flex;flex-direction:column;gap:10px">' +
      '<span class="ob-bar" style="width:90px;height:8px"></span><span style="flex:1;display:flex;align-items:flex-end;gap:8px">' +
      '<span class="ob-bar" style="flex:1;height:40%"></span><span class="ob-bar" style="flex:1;height:65%"></span><span class="ob-bar" style="flex:1;height:50%"></span><span class="ob-bar" style="flex:1;height:85%;background:var(--accent)"></span></span></div>' +
      '<div class="ob-card" style="left:150px;top:250px;width:250px;height:200px;transform:rotate(4deg);padding:18px;display:flex;flex-direction:column;gap:9px">' +
      '<span class="ob-bar" style="width:140px;height:10px;background:var(--fg)"></span>' +
      ['100%', '92%', '96%', '70%', '100%', '84%'].map((w, i) => '<span class="ob-bar" style="width:' + w + ';height:6px' + (i === 4 ? ';margin-top:6px' : '') + '"></span>').join('') + '</div>' +
      '<div style="position:absolute;left:236px;top:392px;display:flex;gap:8px;align-items:flex-start"><span class="ob-av" style="box-shadow:0 0 0 3px var(--panel)">' + esc((userInitial())) + '</span><span class="ob-bubble">Make this headline punchier</span></div>' +
      '<div class="ob-bubble" style="position:absolute;left:104px;top:486px;display:flex;align-items:center;gap:8px;border-radius:15px;padding:6px 12px 6px 8px;color:var(--soft)"><img src="' + LOGO('claude-code') + '" alt="" style="width:16px;height:16px">Your agent is on it<span style="width:6px;height:6px;border-radius:50%;background:var(--live)"></span></div>';
  } else if (st === 1) {
    const roots = ob.roots.filter((r) => r.selected);
    const first = roots[0] || ob.roots[0];
    const names = first ? first.exhibitRepos.slice(0, 3) : [];
    const rows = names.map((n) => ({ n: n, has: true }));
    const fill = ['api', 'website', 'notes', 'scripts', 'infra'].filter((x) => !names.includes(x));
    while (rows.length < 5) rows.push({ n: fill.shift(), has: false });
    h += '<div class="ob-card" style="left:80px;top:180px;width:320px;padding:10px;display:flex;flex-direction:column;font-size:13px">' +
      '<span style="height:36px;display:flex;align-items:center;padding:0 10px;color:var(--muted);font:12px ui-monospace,SFMono-Regular,Menlo,monospace">' + esc(first ? first.path : '~/Coding') + '</span>' +
      rows.map((r) => '<span style="display:flex;align-items:center;gap:10px;height:38px;padding:0 10px 0 22px;border-radius:8px;color:var(--muted);' + (r.has ? 'background:var(--ghost)' : '') + '">' + OB_FOLDER + '<span style="flex:1;font-weight:500;color:var(--fg)">' + esc(r.n) + '</span>' + (r.has ? '<span style="font-size:11px;font-weight:600;color:var(--accent)">exhibits</span>' : '') + '</span>').join('') + '</div>';
  } else if (st === 2) {
    const kinds = ['claude-code', 'codex', 'cursor', 'opencode'];
    const pos = { 'claude-code': [98, 208], codex: [318, 208], cursor: [98, 448], opencode: [318, 448] };
    const live = (k) => ob.s.agents.some((a) => a.kind === k && a.installed && ob.on[a.id]);
    h += '<svg width="480" height="720" viewBox="0 0 480 720" fill="none" style="position:absolute;inset:0" aria-hidden="true">' +
      kinds.map((k) => '<path d="M240 360 L' + (pos[k][0] + 32) + ' ' + (pos[k][1] + 32) + '" stroke="' + (live(k) ? 'var(--fg)' : 'var(--done)') + '" stroke-width="1.5"' + (live(k) ? '' : ' stroke-dasharray="4 5"') + '/>').join('') + '</svg>' +
      '<span style="position:absolute;left:204px;top:324px;width:72px;height:72px;border-radius:20px;background:#1f1f1e;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 1px rgb(255 255 255 / 12%),0 18px 40px rgb(0 0 0 / 22%)">' + MARK('#ffffff', 34) + '</span>' +
      kinds.map((k) => '<span class="ob-tile ' + (live(k) ? 'on' : 'off') + '" style="left:' + pos[k][0] + 'px;top:' + pos[k][1] + 'px"><img src="' + LOGO(k) + '" alt="" style="width:' + (LOGO_SIZE[k] + 12) + 'px;height:' + (LOGO_SIZE[k] + 12) + 'px"></span>').join('');
  } else {
    h += '<div style="position:absolute;left:70px;top:150px;width:340px;display:flex;flex-direction:column;gap:14px">' +
      '<div class="ob-card" style="position:static;overflow:hidden"><div style="height:130px;background:#1f1f1e;padding:20px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:flex-end;gap:6px"><span style="width:60px;height:6px;border-radius:3px;background:var(--accent)"></span><span style="color:#fff;font-size:18px;font-weight:600;letter-spacing:-0.01em">Your first exhibit</span></div>' +
      '<div style="padding:14px 16px;display:flex;justify-content:space-between;font-size:12px;color:var(--muted)"><span>Made by your agent</span><span style="font-weight:500;color:var(--fg)">v3</span></div></div>' +
      '<div style="display:flex;gap:8px;align-items:flex-start"><span class="ob-av">' + esc(userInitial()) + '</span><span class="ob-bubble">Make this headline punchier</span></div>' +
      '<div style="display:flex;gap:8px;align-items:flex-start;padding-left:34px"><span class="ob-av" style="background:#fff;box-shadow:0 0 0 1px var(--line)"><img src="' + LOGO('claude-code') + '" alt="" style="width:15px;height:15px"></span><span class="ob-bubble">Done. Shorter headline, saved as v3.<br><span style="color:var(--live);font-weight:500">Saved a change</span></span></div></div>';
  }
  return '<div class="ob-art" aria-hidden="true"><div class="drag" data-tauri-drag-region></div><div class="stage">' + h + '</div><div class="mark">' + MARK('currentColor', 18) + '<span>arteffect</span></div></div>';
}

function userInitial() { return 'Y'; }

function obBody() {
  const st = ob.step;
  if (st === 0) {
    return '<div><h1 id="ob-h">Your agents make it.<br>You shape it.</h1><p class="lede">Every page, diagram and doc your agents make lands here. Comment on any part of it and the agent picks it up, even mid-task.</p></div>' +
      '<div class="ob-field"><label for="ob-home">Keep exhibits that aren' + "'" + 't in a repo in</label>' +
      '<div class="ob-input">' + OB_FOLDER + '<input id="ob-home" value="' + esc(ob.home) + '" spellcheck="false"' + (ob.s.homeFromEnv ? ' disabled' : '') + '>' + (ob.s.canPick && !ob.s.homeFromEnv ? '<button class="ob-btn2" type="button" data-pick="home">Choose…</button>' : '') + '</div>' +
      '<span class="hint">' + (ob.s.homeFromEnv ? 'Set by ARTEFFECT_HOME for this session.' : 'Exhibits made inside a repo stay with that repo. You can change this later in Settings.') + '</span></div>';
  }
  if (st === 1) {
    return '<div><h1 id="ob-h">Where do your repos live?</h1><p class="lede">Your library is organized by repo. Pick the folders that hold your code and arteffect finds the repos with exhibits.</p></div>' +
      '<div class="ob-list" role="group" aria-label="Code folders">' +
      ob.roots.map((r, i) => '<label class="ob-root' + (r.selected ? ' on' : '') + '"><input type="checkbox" data-root="' + i + '"' + (r.selected ? ' checked' : '') + '><span class="box">' + OB_CHECK + '</span><span class="p">' + esc(r.path) + '</span><span class="n">' + r.repos + (r.repos === 1 ? ' repo' : ' repos') + (r.withExhibits ? ' · ' + r.withExhibits + ' with exhibits' : '') + '</span></label>').join('') +
      '<form class="ob-input" data-addroot>' + OB_FOLDER + '<input name="path" placeholder="Add a folder, like ~/work" spellcheck="false" aria-label="Add a folder"><button class="ob-btn2" type="submit">Add</button>' + (ob.s.canPick ? '<button class="ob-btn2" type="button" data-pick="root">Choose…</button>' : '') + '</form>' +
      '</div>' + (ob.err ? '<span class="ob-err">' + esc(ob.err) + '</span>' : '');
  }
  if (st === 2) {
    const n = obPicked().length;
    return '<div><h1 id="ob-h">Bring your agents</h1><p class="lede">' + (ob.s.agents.some((a) => a.installed) ? 'These are on this ' + (navigator.platform.includes('Mac') ? 'Mac' : 'computer') + '. Each one gets arteffect' + "'" + 's tools, and the hooks that bring it your comments.' : 'No coding agents found yet. Install one, then connect it here or with arteffect setup.') + '</p></div>' +
      '<div class="ob-agents">' + obAgentRows().map((g) => {
        const a = g[0];
        const on = g.some((x) => x.installed && ob.on[x.id]);
        const multi = g.length > 1;
        const warn = on && a.kind === 'codex' && !a.connected;
        const note = !a.installed ? 'Not installed' : warn ? 'Afterwards, run /hooks in Codex once to trust the hooks' : multi ? g.length + ' profiles' : a.configDir;
        const chips = multi ? '<span class="ob-chips">' + g.map((x) => '<button type="button" class="ob-chip' + (ob.on[x.id] ? ' on' : '') + '" data-chip="' + esc(x.id) + '" aria-pressed="' + !!ob.on[x.id] + '" title="' + esc(x.configDir) + '">' + (ob.on[x.id] ? OB_CHECK : '') + esc(x.profile ? x.profile.replace(/ profile$/, '') : 'default') + '</button>').join('') + '</span>' : '';
        return '<div class="ob-row' + (a.installed ? '' : ' missing') + (on ? ' on' : '') + (multi ? ' multi' : '') + '">' +
          '<span class="ob-logo"><img src="' + LOGO(a.kind) + '" alt="" style="width:' + LOGO_SIZE[a.kind] + 'px;height:' + LOGO_SIZE[a.kind] + 'px"></span>' +
          '<span class="t"><b>' + esc(a.name) + (!multi && a.profile ? ' <span>' + esc(a.profile) + '</span>' : '') + '</b><small' + (warn ? ' class="warn"' : multi ? ' class="plain"' : '') + '>' + esc(note) + '</small>' + chips + '</span>' +
          (a.installed ? '<label class="ob-swl"><input type="checkbox" role="switch" data-group="' + esc(g.map((x) => x.id).join(',')) + '"' + (on ? ' checked' : '') + ' aria-label="Connect ' + esc(a.name) + (multi ? ' (all profiles)' : '') + '"><span class="ob-sw" aria-hidden="true"></span></label>' : '') +
          '</div>';
      }).join('') + '</div>' + (ob.err ? '<span class="ob-err">' + esc(ob.err) + '</span>' : '') + (n ? '' : '<span class="hint" style="color:var(--muted);font-size:12px">You can connect agents later in Settings.</span>');
  }
  const res = ob.results || [];
  return '<div><h1 id="ob-h">' + (res.some((r) => !r.ok) ? 'Almost there' : 'You' + "'" + 're all set') + '</h1><p class="lede">' + (res.length ? 'We checked each agent you connected.' : 'No agents connected yet. You can connect them any time in Settings.') + '</p></div>' +
    (res.length ? '<div class="ob-results">' + res.map((r) => '<div><img src="' + LOGO(r.kind) + '" alt=""><span class="name">' + esc(r.name) + '</span><span class="' + (r.ok && r.kind !== 'codex' ? 'ok' : 'bad') + '">' + esc(r.ok ? (r.kind === 'codex' ? 'Connected. Run /hooks in Codex once' : 'Connected') : r.problem) + '</span></div>').join('') + '</div>' : '') +
    '<div class="ob-field"><span class="lbl">Try it. Ask your agent:</span><div class="ob-try"><span>Make an exhibit that explains this repo</span><button class="ob-btn2" type="button" data-copy>' + (ob.copied ? 'Copied' : 'Copy') + '</button></div>' +
    '<span class="hint">Restart any agent sessions that were already open so they load arteffect.</span></div>';
}

function paintOnboarding() {
  const st = ob.step;
  const n = obPicked().length;
  const next = st === 0 ? 'Get started' : st === 1 ? 'Continue' : st === 2 ? (n ? 'Connect ' + n + (n === 1 ? ' agent' : ' agents') : 'Skip for now') : 'Open arteffect';
  const segs = OB_STEPS.map((_, i) => '<i class="' + (i < st ? 'done' : i === st ? 'cur' : '') + '"></i>').join('');
  const left = st === 0 ? '<span class="ob-note">Prefer the terminal? <code>npx arteffect setup</code></span>'
    : st === 3 ? '<span class="ob-note">Change any of this in Settings.</span>'
    : '<button class="ob-link" type="button" data-back>Back</button>';
  $('#onboard').innerHTML = '<div class="ob-bg' + (APP ? ' full' : '') + '"><div class="ob" role="dialog" aria-modal="true" aria-labelledby="ob-h">' + obArt() +
    '<div class="ob-main"><div class="ob-prog"><span class="segs" aria-hidden="true">' + segs + '</span><span>' + OB_STEPS[st] + '</span>' +
    (ob.closable ? '<button class="ib ob-close" type="button" data-obclose aria-label="Close" title="Close">' + I.close + '</button>' : '') + '</div>' +
    '<div class="ob-body">' + obBody() + '</div>' +
    '<div class="ob-foot">' + left + '<button class="ob-primary" type="button" data-next' + (ob.busy ? ' disabled' : '') + '>' + (ob.busy ? 'Working…' : esc(next)) + OB_ARROW + '</button></div></div></div></div>';
  const root = $('#onboard');
  const home = root.querySelector('#ob-home');
  if (home) home.oninput = () => (ob.home = home.value);
  root.querySelectorAll('[data-root]').forEach((inp) => (inp.onchange = () => { ob.roots[+inp.dataset.root].selected = inp.checked; paintOnboarding(); }));
  root.querySelectorAll('[data-group]').forEach((inp) => (inp.onchange = () => { inp.dataset.group.split(',').forEach((id) => (ob.on[id] = inp.checked)); paintOnboarding(); }));
  root.querySelectorAll('[data-chip]').forEach((b) => (b.onclick = () => { ob.on[b.dataset.chip] = !ob.on[b.dataset.chip]; paintOnboarding(); }));
  root.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = async () => {
    const which = b.dataset.pick;
    let r;
    try { r = await post('/api/setup/pick', { prompt: which === 'home' ? 'Choose where to keep exhibits that aren' + "'" + 't in a repo' : 'Choose a folder that holds your code', start: which === 'home' ? ob.home : '~' }); }
    catch (err) { ob.err = err.message; return paintOnboarding(); }
    if (!r.path) return;
    if (which === 'home') ob.home = r.path;
    else {
      try {
        const scanned = await post('/api/setup/root', { path: r.path });
        const have = ob.roots.find((x) => x.path === scanned.path);
        if (have) have.selected = true; else ob.roots.push(Object.assign(scanned, { selected: true }));
      } catch (err) { ob.err = r.path + ': ' + err.message; }
    }
    paintOnboarding();
  }));
  const add = root.querySelector('[data-addroot]');
  if (add) add.onsubmit = async (e) => {
    e.preventDefault();
    const path = add.path.value.trim();
    if (!path) return;
    try {
      const r = await post('/api/setup/root', { path: path });
      if (!ob.roots.some((x) => x.path === r.path)) ob.roots.push(Object.assign(r, { selected: true }));
      ob.err = '';
    } catch (err) { ob.err = path + ': ' + err.message; }
    paintOnboarding();
  };
  const back = root.querySelector('[data-back]');
  if (back) back.onclick = () => { ob.step--; ob.err = ''; paintOnboarding(); };
  const close = root.querySelector('[data-obclose]');
  if (close) close.onclick = closeOnboarding;
  const copy = root.querySelector('[data-copy]');
  if (copy) copy.onclick = () => { try { navigator.clipboard.writeText('Make an exhibit that explains this repo'); } catch {} ob.copied = true; paintOnboarding(); };
  root.querySelector('[data-next]').onclick = obNext;
  const focus = root.querySelector('#ob-home') || root.querySelector('[data-next]');
  if (focus && st === 0) focus.focus();
}

async function obNext() {
  if (ob.busy) return;
  ob.err = '';
  if (ob.step < 2) { ob.step++; return paintOnboarding(); }
  if (ob.step === 2) {
    ob.busy = true;
    paintOnboarding();
    try {
      for (const a of ob.s.agents.filter((x) => x.installed)) {
        const want = !!ob.on[a.id];
        // Connect what's switched on (again, if half set up); disconnect only what was connected.
        if (want ? !a.connected : a.connected || a.partial) await post('/api/setup/agent', { id: a.id, connect: want });
      }
      const checks = (await post('/api/setup/doctor', {})).checks;
      const state = await api('/api/setup');
      ob.s.agents = state.agents;
      ob.results = checks.filter((c) => ob.on[c.id]).map((c) => Object.assign({}, c, { kind: (state.agents.find((a) => a.id === c.id) || {}).kind || 'claude-code' }));
      ob.step = 3;
    } catch (err) {
      ob.err = err.message;
    }
    ob.busy = false;
    return paintOnboarding();
  }
  ob.busy = true;
  paintOnboarding();
  try {
    const r = await post('/api/setup/finish', { home: ob.home, scanRoots: ob.roots.filter((x) => x.selected).map((x) => x.path) });
    closeOnboarding();
    if (r.restart) toast('Restart arteffect to use ' + r.newHome + ' for exhibits outside a repo.');
  } catch (err) {
    ob.busy = false;
    ob.err = err.message;
    paintOnboarding();
  }
}
`;
