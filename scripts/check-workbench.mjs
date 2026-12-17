#!/usr/bin/env node
/**
 * Run after npm run build && node scripts/build-terminal.mjs, with Playwright and Chromium.
 * Exercise the bundled workbench against a disposable viewer. Stub the native shell only.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Workspace } from '../dist/workspace.js';
import { startViewer } from '../dist/viewer/server.js';

// Exercise incremental table changes, including undoing edits and accepting a conflict.
async function checkTable(page, ws, url) {
  await ws.create({ id: 'table', name: 'Table', files: { 'data.csv': 'col\nfirst\n' } });
  await page.goto(url + '/?view=classic#/table');
  const edit = () => page.locator('[data-mode="edit"]').click();
  const save = page.locator('[data-edsave]');
  await edit();
  const first = page.locator('#grid input[data-r="0"]');
  const add = page.locator('[data-addrow]');
  await first.fill('typed');
  await first.fill('first');
  assert(await save.isDisabled());
  await add.click();
  await page.locator('#grid input[data-r="1"]').fill('temporary');
  await page.locator('[data-delrow="1"]').click();
  assert(await save.isDisabled());
  await add.click();
  await page.locator('[data-delrow="0"]').click();
  assert(await save.isEnabled());
  assert.equal(await first.getAttribute('aria-label'), 'col, row 1');
  await first.fill('second');
  await save.click();
  await page.locator('#frame[title="Table"]').waitFor();
  assert.equal((await ws.read('table')).files['data.csv'], 'col\nsecond\n');
  await edit();
  await first.fill('mine');
  await ws.home.patch('table', { writes: [{ path: 'data.csv', content: 'col\ntheirs\n' }] });
  await save.click();
  await page.locator('[data-edtheirs]').click();
  assert.equal(await first.inputValue(), 'theirs');
  await first.fill('changed');
  await first.fill('theirs');
  assert(await save.isDisabled());
}

const { chromium } = createRequire(import.meta.url)('playwright');
const home = await mkdtemp(join(tmpdir(), 'arteffect-workbench-'));
let viewer, browser, desktop;
try {
  process.env.ARTEFFECT_HOME = home;
  process.env.ARTEFFECT_CONFIG = join(home, 'config.json');
  await writeFile(process.env.ARTEFFECT_CONFIG, JSON.stringify({ onboarded: true, scanRoots: [] }));
  const ws = await Workspace.open();
  for (let i = 0; i < 8; i++) {
    await ws.create({ id: 'demo-' + i, name: 'Demo ' + i, files: { 'index.md': '# Page ' + i } });
  }
  viewer = await startViewer(ws, { port: 0, live: false });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  if (process.env.PERF_DEBUG) {
    page.on('console', (m) => console.log(m.text().slice(0, 250)));
    page.on('requestfailed', (r) => console.log(r.url(), r.failure()));
    page.on('response', (r) => console.log(r.url(), r.status()));
  }
  page.on('pageerror', (e) => { errors.push(e.message); console.error(e.message); });
  // A different origin from the viewer, like the desktop host.
  desktop = createServer(async (req, res) => {
    const path = req.url;
    if (!/^\/(terminal\.html|terminal\/(terminal\.js|xterm\.css|fonts\/Hack-[A-Za-z]+\.ttf))$/.test(path)) return res.writeHead(404).end();
    const type = { html: 'text/html', js: 'text/javascript', css: 'text/css', ttf: 'font/ttf' }[path.split('.').pop()];
    res.writeHead(200, { 'content-type': type }).end(await readFile(new URL('../desktop/dist' + path, import.meta.url)));
  });
  await new Promise((done) => desktop.listen(0, '127.0.0.1', done));
  const host = 'http://127.0.0.1:' + desktop.address().port;
  await page.addInitScript((url) => {
    if (window !== window.top) return;
    localStorage.setItem('arteffect.terminal.layout.v1:test', JSON.stringify({ v: 2, current: { alone: { exhibit: 'demo-0' } } }));
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWebview: { label: 'main' }, currentWindow: { label: 'main' } },
      transformCallback: () => 1,
      invoke: async (cmd) => {
        if (cmd === 'term_panes') return { dir: 'test', panes: [] };
        if (cmd === 'viewer_url') return { url, workbench: true };
        if (cmd === 'term_hosts') return { config: [] };
        return null;
      },
    };
  }, viewer.url + '/?app=desktop&embed=1');
  // First, as the rest needs the app's stub.
  // A plain browser at / gets the same workbench page, exhibits only: the New tab page first,
  // the sidebar's exhibits open in a pane, and nothing offers a shell.
  const web = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  web.setDefaultTimeout(10000);
  web.on('pageerror', (e) => errors.push(e.message));
  await web.goto(viewer.url + '/');
  const webSide = web.frameLocator('#sidebar');
  await web.frameLocator('.exhibit-pane iframe').locator('#ntp').waitFor();
  assert.equal(await web.frameLocator('.exhibit-pane iframe').locator('[data-ntact="term"]').count(), 0);
  // The first row: rows past the sixth fold under "Show more", in an order of equal times.
  const row = webSide.locator('#list a[data-id^="demo-"]').first();
  const shown = (await row.getAttribute('data-id')).replace('demo-', 'Demo ');
  await row.click();
  await web.frameLocator('.exhibit-pane:not(.off):not(.booting) iframe').locator(`#frame[title="${shown}"]`).waitFor();
  await webSide.locator('[data-wnew]').first().click();
  await webSide.locator('.pmenu [data-pnew="ntp"]').waitFor();
  assert.equal(await webSide.locator('.pmenu [data-pnew="term"]').count(), 0);
  assert.equal(await web.locator('.pane.term').count(), 0);
  // A link to an exhibit opens it; a phone gets the single-page viewer.
  await web.goto(viewer.url + '/#/demo-5');
  await web.reload();
  await web.frameLocator('.exhibit-pane:not(.off):not(.booting) iframe').locator('#frame[title="Demo 5"]').waitFor();
  const phone = await browser.newPage({ viewport: { width: 390, height: 800 } });
  await phone.goto(viewer.url + '/#/demo-1');
  await phone.waitForURL(/view=classic#\/demo-1$/);
  await phone.close();
  await web.close();
  await page.goto(host + '/terminal.html');
  const sidebar = page.frameLocator('#sidebar');
  const active = page.frameLocator('.exhibit-pane:not(.off):not(.booting) iframe');
  const show = async (i) => {
    await sidebar.locator('#list a[data-id="demo-' + i + '"]').click();
    await active.locator('#frame[title="Demo ' + i + '"]').waitFor();
  };
  await active.locator('#frame[title="Demo 0"]').waitFor();
  await sidebar.locator('#sideq').fill('Demo');
  // More panes than the browser's per-origin HTTP connection limit. Loading
  // all of them should leave one sidebar and one visible exhibit connected.
  for (let i = 1; i <= 7; i++) await show(i);
  assert.equal(await page.locator('.exhibit-pane.off').count(), 6);
  await active.locator('[data-mode="edit"]').click();
  await active.locator('#src').fill('Unsaved draft');
  await show(6);
  await ws.home.patch('demo-7', { writes: [{ path: 'index.md', content: '# Changed while away' }] });
  const caughtUp = page.waitForResponse(viewer.url + '/api/exhibits/demo-7');
  await sidebar.locator('#list a[data-id="demo-7"]').click();
  await (await caughtUp).finished();
  assert.equal(await active.locator('#src').inputValue(), 'Unsaved draft');
  await active.locator('[data-edsave]').click();
  await active.locator('[data-edtheirs]').click();
  assert.equal(await active.locator('#src').inputValue(), '# Changed while away');
  await ws.home.patch('demo-6', { writes: [{ path: 'index.md', content: '# Latest' }] });
  await show(6);
  await active.frameLocator('#frame').getByText('Latest', { exact: true }).waitFor();
  await sidebar.locator('#scopeBtn').click();
  const sw = page.frameLocator('#switcher');
  await sw.locator('#swq').fill('Demo 5');
  await sw.locator('#swq').press('ArrowRight');
  await sw.locator('#swq').press('Enter');
  await active.locator('#frame[title="Demo 5"]').waitFor();
  // Two slow preview renders should leave room to navigate. Failed images
  // must release their slot and leave the placeholder in place.
  const tab = await browser.newPage({ viewport: { width: 1600, height: 1400 } });
  tab.setDefaultTimeout(10000);
  tab.on('pageerror', (e) => errors.push(e.message));
  const held = new Map();
  await tab.route(/\/thumb\?/, (route) => { held.set(route.request().url(), route); });
  await tab.goto(viewer.url + '/?app=desktop&embed=1', { waitUntil: 'domcontentloaded' });
  await tab.locator('#ntp .nt-shot[src]').nth(1).waitFor({ state: 'attached' });
  const shots = tab.locator('#ntp .nt-shot');
  assert.equal(await shots.count(), 8);
  const activeShots = tab.locator('#ntp .nt-shot[src]');
  assert.equal(await activeShots.count(), 2);
  const first = await activeShots.first().evaluate((im) => im.src);
  const next = tab.waitForRequest((r) => r.url().includes('/thumb?') && !held.has(r.url()));
  await held.get(first).abort();
  await next;
  assert.equal(await shots.count(), 7);
  assert.equal(await activeShots.count(), 2);
  await tab.locator('#ntp a[data-ntopen="demo-0"]').click();
  await tab.locator('#frame[title="Demo 0"]').waitFor();
  await checkTable(tab, ws, viewer.url);
  assert.deepEqual(errors, []);
  console.log('Workbench navigation, warm panes, draft conflicts, live catch-up, project switching, thumbnail loading, table editing and the browser workbench passed.');
} finally {
  await browser?.close();
  desktop?.close();
  await viewer?.close();
  await rm(home, { recursive: true, force: true });
}
