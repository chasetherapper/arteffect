/* Nav background colors: every palette in one place, plus the top-bar window and the board builders.
   A palette only changes surfaces and the grays that sit on them. Accent, live green, type, sizes and
   shadows stay as they are in src/viewer/app.ts, so the boards compare color and nothing else. */
(function () {
  // Tokens per palette. bg = sidebar + window (side nav), bar = top tab bar (top nav).
  // panel = exhibit card + selected row/tab. sel/hover/ghost/line + the three text grays follow the tint.
  const P = {
    today: {
      name: 'Today', tag: 'Neutral gray', hue: 'none',
      note: 'What ships now. A flat, slightly warm gray (#efefed) that reads as "unstyled" next to the white card, and near-black in dark.',
      light: { bg: '#efefed', bar: '#e6e6e3', panel: '#ffffff', sel: '#e4e4e1', hover: '#f4f4f2', ghost: '#fafaf9', line: '#e6e6e3', soft: '#5c5c58', muted: '#64645f', faint: '#8c8c86' },
      dark: { bg: '#141413', bar: '#0e0e0d', panel: '#1c1c1b', sel: '#2e2e2b', hover: '#262624', ghost: '#20201f', line: '#2c2c2a', soft: '#b4b4ae', muted: '#9a9a94', faint: '#76766f' },
    },
    oat: {
      name: 'Oat', tag: 'Warm paper', hue: '75°',
      note: 'Unbleached paper. The gray picks up a little yellow-brown, so the white card reads as a sheet laid on a desk. Dark becomes warm charcoal, not black.',
      light: { bg: '#f3f1ec', bar: '#ebe8e1', panel: '#ffffff', sel: '#e7e3da', hover: '#f7f5f1', ghost: '#fbfaf7', line: '#e7e3da', soft: '#5b5850', muted: '#646058', faint: '#8d887e' },
      dark: { bg: '#181715', bar: '#121110', panel: '#201f1c', sel: '#302e2a', hover: '#292724', ghost: '#23221f', line: '#2f2d29', soft: '#b8b3a8', muted: '#9e998e', faint: '#7b766c' },
    },
    mist: {
      name: 'Mist', tag: 'Cool slate', hue: '220°',
      note: 'A breath of blue. Sits next to the indigo accent instead of fighting it, and dark turns into a deep blue-black that feels like a lit screen at night.',
      light: { bg: '#edf0f4', bar: '#e4e8ee', panel: '#ffffff', sel: '#dfe4eb', hover: '#f3f5f8', ghost: '#f9fafc', line: '#e1e6ec', soft: '#56606b', muted: '#5e6772', faint: '#87909c' },
      dark: { bg: '#121419', bar: '#0d0e12', panel: '#1a1d23', sel: '#2a2e36', hover: '#22252c', ghost: '#1e2127', line: '#2a2e35', soft: '#aeb5c1', muted: '#959cab', faint: '#727987' },
    },
    sage: {
      name: 'Sage', tag: 'Soft green-gray', hue: '130°',
      note: 'A quiet green, like stone with moss. Calm and a little unexpected for a dev tool; pairs well with the live-dot green.',
      light: { bg: '#eef1ec', bar: '#e5e9e2', panel: '#ffffff', sel: '#e0e5dd', hover: '#f4f6f2', ghost: '#f9faf8', line: '#e1e6de', soft: '#56604f', muted: '#5f6858', faint: '#889080' },
      dark: { bg: '#131614', bar: '#0e100f', panel: '#1b1f1c', sel: '#2b302c', hover: '#232825', ghost: '#1f2320', line: '#2a2f2b', soft: '#afb8b0', muted: '#95a096', faint: '#737d75' },
    },
    iris: {
      name: 'Iris', tag: 'Accent wash', hue: '245°',
      note: 'The accent indigo at about 2% strength. The whole app leans into its own brand color without anything turning purple.',
      light: { bg: '#f0f0f6', bar: '#e8e8f1', panel: '#ffffff', sel: '#e3e3ee', hover: '#f5f5fa', ghost: '#fafafd', line: '#e4e4ee', soft: '#5a5a6a', muted: '#626274', faint: '#8b8b9c' },
      dark: { bg: '#15151b', bar: '#0f0f14', panel: '#1d1d25', sel: '#2d2d39', hover: '#25252f', ghost: '#202029', line: '#2c2c37', soft: '#b3b3c2', muted: '#9999aa', faint: '#777788' },
    },
    dawn: {
      name: 'Dawn', tag: 'Oat into Mist', hue: '75° → 220°',
      note: 'A gradient you only notice when you look for it: warm paper at the top of the sidebar, cool slate at the bottom. The top bar runs the same way left to right.',
      light: { bg: '#f0f0f0', bgImg: 'linear-gradient(180deg, #f4f1ec 0%, #f0f0f0 45%, #ebeff4 100%)', bar: '#e8e8e8', barImg: 'linear-gradient(90deg, #ece8e1 0%, #e8e8e8 50%, #e3e8ee 100%)', panel: '#ffffff', sel: '#e3e4e5', hover: '#f5f5f5', ghost: '#fafafa', line: '#e4e5e6', soft: '#595c5f', muted: '#626468', faint: '#8a8c90' },
      dark: { bg: '#151617', bgImg: 'linear-gradient(180deg, #191715 0%, #151617 45%, #11141a 100%)', bar: '#0f0f11', barImg: 'linear-gradient(90deg, #131110 0%, #0f0f11 50%, #0c0e13 100%)', panel: '#1c1d20', sel: '#2c2d31', hover: '#252629', ghost: '#202124', line: '#2c2d30', soft: '#b3b4b6', muted: '#999b9f', faint: '#76787d' },
    },
  };
  const ORDER = ['today', 'oat', 'mist', 'sage', 'iris', 'dawn'];
  const REC = 'mist';

  // One style tag turns every palette into a class: .lt.p-mist / .dk.p-mist.
  const vars = (t) => '--bg:' + t.bg + ';--bar:' + t.bar + ';--panel:' + t.panel + ';--sel:' + t.sel + ';--hover:' + t.hover + ';--ghost:' + t.ghost + ';--line:' + t.line + ';--soft:' + t.soft + ';--muted:' + t.muted + ';--faint:' + t.faint + ';' +
    '--bg-img:' + (t.bgImg || 'none') + ';--bar-img:' + (t.barImg || 'none') + ';';
  let css = '';
  for (const k of ORDER) css += '.lt.p-' + k + '{' + vars(P[k].light) + '}.dk.p-' + k + '{' + vars(P[k].dark) + '}';
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  // ---- contrast (WCAG) so each palette shows its muted-text number ----
  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

  const S = window.SB;
  const sv = (p, s) => '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /** Top-nav window: today's horizontal tab bar (src/viewer/app.ts #top), drawn at 1:1. */
  const TABS = [
    { id: 'artboards', name: 'Ask for artboards from a comment', type: 'canvas' },
    { id: 'inbox', name: 'Review inbox', type: 'canvas' },
    { id: 'loop', name: 'Feedback loop', type: 'mermaid' },
  ];
  function topWin(key, theme, w, h, cur) {
    cur = cur || 'artboards';
    const tabs = TABS.map((t, i) => '<div class="nc-tab' + (t.id === cur ? ' on' : '') + '"><span class="ti">' + S.kindIcon(t.type, 15) + '</span><span class="n">' + esc(t.name) + '</span>' + (t.id === cur ? '<span class="x">' + sv('<path d="M7 7l10 10M17 7L7 17"/>', 12) + '</span>' : '') + '</div>').join('');
    const e = S.EX.find((x) => x.id === cur);
    return '<div class="win nc-top ' + (theme === 'dark' ? 'dk' : 'lt') + ' p-' + key + '" style="width:' + w + 'px;height:' + h + 'px">' + S.lights() +
      '<div class="nc-bar"><div class="nc-tabs">' + tabs + '</div><span class="nc-add">' + sv('<path d="M12 5v14M5 12h14"/>', 15) + '</span><span class="grow"></span>' +
      '<span class="nc-ib">' + S.icon('search', 16) + '</span><span class="nc-ib">' + S.icon('sliders', 16) + '</span></div>' +
      '<div class="nc-body"><div class="nc-card"><div class="hd"><h1>' + esc(e.name) + '</h1><span class="k">Board</span></div><div class="bd">' +
      '<div class="ph" style="left:5%;top:10%;width:28%;height:70%"></div><div class="ph" style="left:36%;top:10%;width:28%;height:70%"></div><div class="ph" style="left:67%;top:10%;width:28%;height:70%"></div></div></div></div></div>';
  }
  /** Side-nav window: today's sidebar (kit sb.js, variant "now") in a palette. */
  function sideWin(key, theme, w, h, o) {
    return S.win(Object.assign({ v: 'now', theme, pinned: [], sel: 'artboards' }, o || {}), w, h, ' p-' + key);
  }
  /** Interactive side window: clicks select rows, like the sidebar kit. */
  function sideLive(el, key, theme, w, h, o) {
    S.live(el, Object.assign({ v: 'now', theme, pinned: [], sel: 'artboards' }, o || {}), w, h, ' p-' + key);
  }
  function swatches(key) {
    const p = P[key];
    const one = (t, label) => {
      const r = ratio(t.muted, t.bg);
      return '<div class="nc-sw"><div class="nc-chips">' +
        ['bg', 'bar', 'sel', 'panel'].map((k) => '<span title="--' + k + ' ' + t[k] + '" style="background:' + (k === 'bg' && t.bgImg ? t.bgImg : k === 'bar' && t.barImg ? t.barImg : t[k]) + '"></span>').join('') +
        '</div><div class="nc-sw-t"><b>' + label + '</b> ' + t.bg + (t.bgImg ? ' (gradient)' : '') + ' · muted text ' + r.toFixed(1) + ':1</div></div>';
    };
    return one(p.light, 'Light') + one(p.dark, 'Dark');
  }

  /** A whole direction board: header + side nav light/dark + top nav light/dark. */
  function board(key) {
    const p = P[key];
    const rec = key === REC;
    document.body.className = 'paper';
    document.body.innerHTML = '<div class="nc-wrap">' +
      '<header class="nc-head"><div><span class="pill"' + (key === 'today' ? ' style="background:#f1f1ef;color:#5c5c58"' : '') + '>' + (key === 'today' ? 'Today' : rec ? 'Recommended' : 'Direction') + '</span>' +
      '<h2>' + p.name + ' <span class="nc-tag">' + p.tag + '</span></h2><p class="nc-note">' + p.note + '</p></div><div class="nc-sws">' + swatches(key) + '</div></header>' +
      '<div class="nc-grid">' +
      '<div><div class="cap">Side nav · light</div><div id="sl"></div></div>' +
      '<div><div class="cap">Side nav · dark</div><div id="sd"></div></div>' +
      '<div><div class="cap">Top nav · light</div>' + topWin(key, 'light', 660, 300) + '</div>' +
      '<div><div class="cap">Top nav · dark</div>' + topWin(key, 'dark', 660, 300, 'inbox') + '</div>' +
      '</div></div>';
    sideLive(document.getElementById('sl'), key, 'light', 660, 420, { hov: 'loop' });
    sideLive(document.getElementById('sd'), key, 'dark', 660, 420);
  }

  window.NC = { P, ORDER, REC, ratio, topWin, sideWin, sideLive, swatches, board };
})();
