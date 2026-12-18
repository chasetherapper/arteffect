#!/usr/bin/env node
/**
 * Run after node scripts/build-terminal.mjs && npm run build, with Playwright and Chromium:
 *   node scripts/check-felt-speed.mjs [--browser webkit]
 * What the workbench shows between an action and its result, on a disposable viewer:
 *  - opening an exhibit from the New tab page keeps that page on screen until the exhibit can
 *    be shown whole (its own frame loaded), never a blank pane, "Loading…" or an empty page;
 *  - the project switcher is loaded ahead, shows without loading a page, takes what is typed
 *    straight after it is asked for, and knows what changed since it loaded;
 *  - an exhibit picked on the New tab page keeps that page up until it arrives ("Loading…" only
 *    when it is slow), and the sidebar marks its row at once;
 *  - the sidebar is laid out as a sidebar from its first paint (no layout shift while it loads).
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Workspace } from '../dist/workspace.js';
import { startViewer } from '../dist/viewer/server.js';

const { values } = parseArgs({ options: { browser: { type: 'string', default: 'chromium' } } });
const engine = createRequire(import.meta.url)('playwright')[values.browser];
assert(engine, 'Use --browser chromium, webkit or firefox');
const home = await mkdtemp(join(tmpdir(), 'arteffect-felt-'));
let viewer, browser;
try {
  process.env.ARTEFFECT_HOME = home;
  process.env.ARTEFFECT_CONFIG = join(home, 'config.json');
  await writeFile(process.env.ARTEFFECT_CONFIG, JSON.stringify({ onboarded: true, scanRoots: [] }));
  const ws = await Workspace.open();
  for (let i = 0; i < 5; i++) await ws.create({ id: 'demo-' + i, name: 'Demo ' + i, files: { 'index.html': '<!doctype html><h1>Page ' + i + '</h1>' } });
  viewer = await startViewer(ws, { port: 0, live: false });
  browser = await engine.launch(values.browser === 'chromium' ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {});
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // In every frame: layout shifts (where the browser reports them), and in the sidebar, what its
  // first paint had.
  await page.addInitScript(() => {
    window.__shift = 0;
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__shift += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {}
    if (!location.search.includes('embed=list')) return;
    requestAnimationFrame(() => {
      const shown = (sel) => { const el = document.querySelector(sel); return !!el && getComputedStyle(el).display !== 'none'; };
      const box = (sel) => { const el = document.querySelector(sel); return el ? Math.round(el.getBoundingClientRect().top) : null; };
      window.__first = { classes: document.body.className, newExhibit: shown('.sact.nx-newb'), search: shown('.sact[data-find]'), filterTop: box('.sfind'), footTop: box('.sfoot') };
    });
  });
  const pane = (sel) => page.locator('.exhibit-pane' + sel);
  const onScreen = ':not(.off):not(.booting)';

  // ---- the sidebar's first paint ----------------------------------------------------------
  await page.goto(viewer.url + '/');
  const side = page.frameLocator('#sidebar');
  await side.locator('#list a[data-id]').first().waitFor();
  await page.frameLocator('.exhibit-pane iframe').locator('#ntp').waitFor();
  const sideFrame = page.frames().find((f) => f.url().includes('embed=list'));
  const first = await sideFrame.evaluate(() => window.__first);
  assert(first, 'the sidebar painted');
  assert.match(first.classes, /\bsidelist\b/, 'the sidebar knows it is one at its first paint');
  assert.equal(first.newExhibit, false, 'no full-viewer buttons in the sidebar at first paint');
  assert.equal(first.search, false);
  const settled = await sideFrame.evaluate(() => ({ filterTop: Math.round(document.querySelector('.sfind').getBoundingClientRect().top), footTop: Math.round(document.querySelector('.sfoot').getBoundingClientRect().top), shift: window.__shift }));
  assert.equal(first.filterTop, settled.filterTop, 'the filter stays where it was first drawn');
  assert.equal(first.footTop, settled.footTop, 'the footer stays where it was first drawn');
  assert(settled.shift < 0.01, 'sidebar layout shift ' + settled.shift);

  // ---- New tab page to an exhibit: one swap ------------------------------------------------
  // Hold the exhibit's own request, then its page: the New tab page must cover both waits.
  const row = side.locator('#list a[data-id^="demo-"]').first();
  const id = await row.getAttribute('data-id');
  const name = id.replace('demo-', 'Demo ');
  let releaseDetail, releaseContent, detailAsked, contentAsked;
  const asked = { detail: new Promise((r) => (detailAsked = r)), content: new Promise((r) => (contentAsked = r)) };
  await page.route(viewer.url + '/api/exhibits/' + id, async (route) => { detailAsked(); await new Promise((r) => (releaseDetail = r)); await route.continue(); }, { times: 1 });
  await page.route((u) => u.origin === viewer.contentOrigin && u.pathname.startsWith('/a/' + id + '/') && !u.pathname.includes('__arteffect'), async (route) => { contentAsked(); await new Promise((r) => (releaseContent = r)); await route.continue(); }, { times: 1 });
  const listAsked = page.waitForRequest((r) => r.url() === viewer.url + '/api/exhibits' && r.frame().url().includes('#/' + id));
  await row.click();
  await side.locator('#list a[data-id="' + id + '"][aria-current="true"]').waitFor();
  // The exhibit is asked for as its page starts, not after the library list has come back.
  await Promise.all([asked.detail, listAsked]);
  const ntpShown = async (why) => {
    assert.equal(await pane(onScreen).count(), 1, why + ': one pane on screen');
    assert.equal(await page.frameLocator('.exhibit-pane' + onScreen + ' iframe').locator('#ntp').count(), 1, why + ': it is the New tab page');
    assert.equal(await pane('.booting').count(), 1, why + ': the new pane waits unseen');
  };
  await page.waitForTimeout(250);
  await ntpShown('while the exhibit is asked for');
  releaseDetail();
  await asked.content;
  await page.waitForTimeout(150);
  await ntpShown('while the exhibit\'s page loads');
  releaseContent();
  await page.frameLocator('.exhibit-pane' + onScreen + ' iframe').locator('#frame[title="' + name + '"]').waitFor();
  await page.frameLocator('.exhibit-pane' + onScreen + ' iframe').frameLocator('#frame').getByText('Page ' + id.replace('demo-', ''), { exact: true }).waitFor();
  // The New tab page was only kept for the wait: it is gone, not kept warm.
  await page.waitForFunction(() => document.querySelectorAll('.exhibit-pane').length === 1);
  // A page that never loads doesn't hold the pane back for long.
  const slow = side.locator('#list a[data-id^="demo-"]').nth(1);
  const slowId = await slow.getAttribute('data-id');
  let releaseSlow;
  await page.route((u) => u.origin === viewer.contentOrigin && u.pathname.startsWith('/a/' + slowId + '/') && !u.pathname.includes('__arteffect'), async (route) => { await new Promise((r) => (releaseSlow = r)); await route.continue(); }, { times: 1 });
  const t = Date.now();
  await slow.click();
  await page.frameLocator('.exhibit-pane' + onScreen + ' iframe').locator('#frame[title="' + slowId.replace('demo-', 'Demo ') + '"]').waitFor();
  assert(Date.now() - t < 3000, 'a slow page is shown loading after a short wait, took ' + (Date.now() - t));
  releaseSlow();

  // ---- the switcher, loaded ahead ----------------------------------------------------------
  const standby = () => page.frames().find((f) => f.parentFrame() === page.mainFrame() && f.url().includes('embed=switcher') && f.url().includes('standby=1'));
  const waitStandby = async () => {
    await page.waitForFunction(() => document.querySelector('#switcher').hidden && document.querySelector('#switcher').src.includes('standby=1'));
    await page.waitForFunction(() => true);
    // Its page has loaded and said so (the library request has come back).
    for (let i = 0; i < 100 && !(standby() && await standby().evaluate(() => document.readyState === 'complete' && typeof state !== 'undefined' && state.exhibits.length > 0).catch(() => false)); i++) await page.waitForTimeout(50);
    assert(standby(), 'the switcher is loaded ahead');
    await page.waitForTimeout(100);
  };
  await waitStandby();
  // Made after the switcher's page loaded: it must still be offered.
  await ws.create({ id: 'late', name: 'Latecomer', files: { 'index.html': '<!doctype html><h1>Late</h1>' } });
  let pages = 0;
  const count = (r) => { if (r.url().includes('embed=switcher')) pages++; };
  page.on('request', count);
  // Asked for, and typed into, sooner than any page could load (a fast typist's next key).
  await side.locator('#scopeBtn').click();
  await page.waitForTimeout(40);
  await page.keyboard.type('Late');
  const sw = page.frameLocator('#switcher');
  await sw.locator('.swi', { hasText: 'Latecomer' }).waitFor();
  assert.equal(await sw.locator('#swq').inputValue(), 'Late', 'what is typed straight after opening lands in the search box');
  assert.equal(pages, 0, 'opening the switcher loads no page');
  assert.equal(await page.locator('#switcher').evaluate((f) => f.hidden), false);
  // Picking closes it, shows the exhibit, and a fresh page is loaded for next time.
  await sw.locator('#swq').press('ArrowRight');
  await sw.locator('#swq').press('Enter');
  await page.frameLocator('.exhibit-pane' + onScreen + ' iframe').locator('#frame[title="Latecomer"]').waitFor();
  await waitStandby();
  assert.equal(pages, 1, 'one fresh switcher page after closing');
  // Open again: nothing of the last visit is left, and Escape closes it.
  await side.locator('#scopeBtn').click();
  await sw.locator('.swi').first().waitFor();
  assert.equal(await sw.locator('#swq').inputValue(), '');
  assert.equal(await sw.locator('#swq').evaluate((q) => document.activeElement === q), true, 'the search box has the keyboard');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#switcher').hidden);
  // Asked for again before the fresh page is ready: it still opens (by loading, as it used to).
  await side.locator('#scopeBtn').click();
  await sw.locator('.swi').first().waitFor();
  await page.keyboard.type('Demo');
  assert.equal(await sw.locator('#swq').inputValue(), 'Demo');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#switcher').hidden);
  page.off('request', count);

  // ---- an exhibit picked on the New tab page ----------------------------------------------
  // The page stays (taking no input) while the exhibit is asked for, the sidebar marks the row at
  // once, and "Loading…" only takes over when the answer is slow.
  const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  tab.setDefaultTimeout(10000);
  tab.on('pageerror', (e) => errors.push(e.message));
  await tab.goto(viewer.url + '/');
  const tside = tab.frameLocator('#sidebar');
  const tpane = tab.frameLocator('.exhibit-pane' + onScreen + ' iframe');
  const card = tpane.locator('#ntp a[data-ntopen]').first();
  const cid = await card.getAttribute('data-ntopen');
  let release;
  const held = new Promise((r) => tab.route(viewer.url + '/api/exhibits/' + cid, async (route) => { r(); await new Promise((go) => (release = go)); await route.continue(); }, { times: 1 }));
  await card.click();
  await held;
  await tside.locator('#list a[data-id="' + cid + '"][aria-current="true"]').waitFor();
  assert.equal(await tpane.locator('#ntp a[data-ntopen]').count() > 0, true, 'the New tab page stays while the exhibit is asked for');
  assert.equal(await tpane.locator('#ntp').evaluate((el) => el.inert), true, 'and takes no input meanwhile');
  assert.equal(await tpane.locator('#main [role="status"]').count(), 0, 'no "Loading…" yet');
  // Slow: "Loading…" after a moment, as before.
  await tpane.locator('#main [role="status"]', { hasText: 'Loading' }).waitFor();
  assert.equal(await tpane.locator('#ntp a[data-ntopen]').count(), 0);
  release();
  await tpane.locator('#frame').waitFor();
  assert.equal(await tpane.locator('#ntp').evaluate((el) => el.inert), false);
  await tab.close();
  assert.deepEqual(errors, []);
  console.log('Sidebar first paint, New tab page to exhibit in one swap, the switcher loaded ahead, and picking on the New tab page passed (' + values.browser + ').');
} finally {
  await browser?.close();
  await viewer?.close();
  await rm(home, { recursive: true, force: true });
}
