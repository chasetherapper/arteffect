// Replays a live board's steps (clicks) in its page: the same function runs in the viewer's
// frames (inspect.js) and in the headless browser behind `arteffect live check`.
// It's a function expression in a string, so it can be put into a page as it is.

/**
 * `async (steps) => ({ ok: true } | { ok: false, failed, text })`. Each step clicks the first
 * visible button, link or tab whose text is the step's text (then one starting with it, then
 * one containing it), or else the element its text selects as CSS. Pages that build themselves
 * with script get up to 6s for each element to show up.
 */
export const REPLAY_STEPS_JS = String.raw`async (steps) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const SEL = 'button, a[href], [role=button], [role=tab], [role=menuitem], [role=link], [role=option], [role=switch], summary, label, input[type=submit], input[type=button], [onclick]';
  const seen = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const text = (el) => norm(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title'));
  const find = (want) => {
    const w = norm(want);
    const all = [...document.querySelectorAll(SEL)].filter((el) => !el.closest('[data-arteffect-ui]') && seen(el));
    const hit = all.find((el) => text(el) === w) || all.find((el) => text(el).startsWith(w)) || all.find((el) => text(el).includes(w));
    if (hit) return hit;
    try { const el = document.querySelector(want); return el && seen(el) ? el : null; } catch (e) { return null; }
  };
  for (let i = 0; i < (steps || []).length; i++) {
    const want = String(steps[i] && steps[i].click || '');
    let el = null;
    for (let t = 0; t < 30 && !el; t++) { el = find(want); if (!el) await sleep(200); }
    if (!el) return { ok: false, failed: i, text: want };
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    el.click();
    await sleep(500);
  }
  return { ok: true };
}`;
