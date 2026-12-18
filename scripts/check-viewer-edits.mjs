#!/usr/bin/env node
/**
 * Run after npm run build (CI does, on every PR). Headless; see check-browser.mjs.
 * A disposable viewer with real saves. Hold individual HTTP responses to force races.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchBrowser } from './check-browser.mjs';
import { Workspace } from '../dist/workspace.js';
import { startViewer } from '../dist/viewer/server.js';

const home = await mkdtemp(join(tmpdir(), 'arteffect-edits-'));
let viewer, browser;
const trail = [];
try {
  process.env.ARTEFFECT_HOME = home;
  process.env.ARTEFFECT_CONFIG = join(home, 'config.json');
  await writeFile(process.env.ARTEFFECT_CONFIG, JSON.stringify({ onboarded: true, scanRoots: [] }));
  const ws = await Workspace.open();
  for (const name of ['Alpha', 'Bravo', 'Charlie']) {
    await ws.create({ id: name.toLowerCase(), name, files: { 'diagram.mmd': 'graph TD; ' + name } });
  }
  await ws.create({ id: 'table', name: 'Table', files: { 'data.csv': 'col\nfirst\n' } });
  await ws.create({ id: 'deck', name: 'Deck', type: 'slides', files: { 'slides.md': '# First slide\n' } });
  viewer = await startViewer(ws, { port: 0, live: false });
  browser = await launchBrowser();
  const page = await browser.newPage();
  let dialogs = 0;
  page.on('dialog', (dialog) => { dialogs++; dialog.dismiss(); });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const pick = (id) => page.locator('#list a[data-id="' + id + '"]').click();
  const loaded = (name) => page.locator('#frame[title="' + name + '"]').waitFor();
  const edit = () => page.locator('[data-mode="edit"]').click();
  const save = page.locator('[data-edsave]');
  const src = page.locator('#src');
  const url = (path) => viewer.url + '/api/exhibits/' + path;
  // Every request and answer for an exhibit, printed when a step fails.
  const began = Date.now(), stamp = () => String(Date.now() - began).padStart(6);
  const short = (u) => u.replace(viewer.url, '');
  page.on('request', (r) => { if (r.url().includes('/api/exhibits/')) trail.push(stamp() + ' > ' + r.method() + ' ' + short(r.url())); });
  page.on('response', (r) => { if (r.url().includes('/api/exhibits/')) trail.push(stamp() + ' < ' + r.status() + ' ' + short(r.url())); });
  page.on('requestfailed', (r) => { if (r.url().includes('/api/exhibits/')) trail.push(stamp() + ' x ' + short(r.url()) + ' ' + (r.failure()?.errorText || '')); });
  // One route for the whole run, and each step names the next request it wants. Adding and
  // removing a route per step turns the browser's interception off and on, and Chrome 159
  // let a request through unheld right after it came back on.
  const next = [];
  const once = (path, handler) => { next.push({ url: url(path), handler }); };
  await page.route(viewer.url + '/api/exhibits/**', (route) => {
    const at = next.findLastIndex((n) => n.url === route.request().url());
    return at < 0 ? route.continue() : next.splice(at, 1)[0].handler(route);
  });
  const hold = async (path) => {
    const ready = Promise.withResolvers(), release = Promise.withResolvers();
    once(path, async (route) => {
      trail.push(stamp() + ' held ' + route.request().method() + ' ' + path);
      const response = await route.fetch();
      trail.push(stamp() + ' answered ' + response.status() + ' ' + path);
      ready.resolve();
      await release.promise;
      await route.fulfill({ response });
    });
    return {
      async wait() {
        // Made here, so a timeout names the step that waited.
        const late = new Error('Timed out waiting for ' + path);
        const timer = setTimeout(() => ready.reject(late), 10000);
        try { await ready.promise; } finally { clearTimeout(timer); }
      },
      async finish() {
        const response = page.waitForResponse(url(path));
        release.resolve();
        await (await response).finished();
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      },
    };
  };
  await page.goto(viewer.url + '/?view=classic#/alpha');
  await loaded('Alpha');

  // A slow preview or source must never appear under a different exhibit's name.
  const preview = await hold('bravo');
  await pick('bravo');
  await preview.wait();
  await pick('charlie');
  await loaded('Charlie');
  await preview.finish();
  assert.equal(await page.locator('#frame').getAttribute('title'), 'Charlie');
  const source = await hold('charlie/source');
  await edit();
  await source.wait();
  await pick('alpha');
  await loaded('Alpha');
  await source.finish();
  assert.equal(await src.count(), 0);
  assert.equal(await page.locator('#frame').getAttribute('title'), 'Alpha');

  // One Enter press followed by a second during the request should only post once.
  const comments = page.locator('[data-tab="comments"]');
  const box = page.locator('#say-new');
  await comments.click();
  await box.fill('First comment');
  const sending = await hold('alpha/comments');
  await box.press('Enter');
  await sending.wait();
  await box.press('Enter');
  await pick('bravo');
  await loaded('Bravo');
  await comments.click();
  await box.fill('Still writing on Bravo');
  await sending.finish();
  assert.equal((await ws.home.comments('alpha')).length, 1);
  assert.equal(await box.inputValue(), 'Still writing on Bravo');
  await pick('alpha');
  await loaded('Alpha');

  // An interrupted save, a cancelled navigation and a failed live refresh all keep the draft.
  await edit();
  await src.fill('graph TD; Revised');
  once('alpha/source', (r) => r.abort());
  await save.click();
  await page.locator('#toast').filter({ hasText: 'Could not save' }).waitFor();
  assert(await save.isEnabled());
  // Leaving with unsaved changes asks in the app (no native dialog) and stays put.
  await pick('bravo');
  await page.waitForFunction(() => location.hash === '#/alpha');
  await page.locator('.dock .lbl.warn', { hasText: 'try again to discard' }).waitFor();
  await page.locator('[data-edcancel]', { hasText: 'Discard changes?' }).waitFor();
  // Typing disarms it, and the dock says so.
  await src.fill('graph TD; Revised');
  await page.locator('[data-edcancel]', { hasText: /^Cancel$/ }).waitFor();
  assert.equal(await page.locator('.dock .lbl.warn').count(), 0);
  once('alpha', (r) => r.fulfill({ status: 500, json: { error: 'Temporary failure' } }));
  const refreshed = page.waitForResponse(url('alpha'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await (await refreshed).finished();
  assert.equal(await src.inputValue(), 'graph TD; Revised');

  // While saving there is only one writable version. Repeated shortcuts cannot resubmit.
  let saves = 0;
  page.on('request', (request) => {
    if (request.url() === url('alpha/source') && request.method() === 'POST') saves++;
  });
  const saving = await hold('alpha/source');
  await save.click();
  await saving.wait();
  assert(await src.evaluate((el) => el.inert));
  await page.keyboard.press('Control+s');
  await page.keyboard.press('Meta+s');
  await pick('bravo');
  await page.waitForFunction(() => location.hash === '#/alpha');
  await saving.finish();
  await loaded('Alpha');
  assert.equal(saves, 1);
  assert.equal((await ws.read('alpha')).files['diagram.mmd'], 'graph TD; Revised');

  // The conflict prompt still offers the agent's edit, and discarding explicitly still works.
  await edit();
  await src.fill('my changes');
  await ws.home.patch('alpha', { writes: [{ path: 'diagram.mmd', content: 'graph TD; Agent' }] });
  await save.click();
  await page.locator('[data-edtheirs]').click();
  assert.equal(await src.inputValue(), 'graph TD; Agent');
  await src.fill('discard this');
  await pick('table');
  await page.waitForFunction(() => location.hash === '#/alpha');
  await pick('table');
  await loaded('Table');
  assert.equal((await ws.read('alpha')).files['diagram.mmd'], 'graph TD; Agent');

  await edit();
  await page.locator('#grid input[data-r="0"]').fill('second');
  await save.click();
  await loaded('Table');
  assert.equal((await ws.read('table')).files['data.csv'], 'col\nsecond\n');
  await pick('deck');
  await loaded('Deck');
  await edit();
  await page.frameLocator('#frame').locator('h1[data-af-edit]').fill('Updated slide');
  await save.click();
  await page.locator('[data-mode="edit"]').waitFor();
  assert.equal((await ws.read('deck')).files['slides.md'], '# Updated slide\n');
  assert.deepEqual(errors, []);
  assert.equal(dialogs, 0, 'the viewer opened a native dialog');
  if (process.env.TRAIL) console.log(trail.join('\n'));
  console.log('Viewer navigation, comments, draft protection, retry, conflict, table and slide saves passed.');
} catch (e) {
  // What the page showed when a step failed, for a failure that only happens on CI.
  const page = browser?.contexts()[0]?.pages()[0];
  const seen = await page?.evaluate(() => ({ hash: location.hash, toast: document.querySelector('#toast')?.textContent, dock: document.querySelector('.dock')?.outerHTML?.slice(0, 1500), src: document.querySelector('#src')?.value })).catch(() => null);
  console.error('The page when it failed:', JSON.stringify(seen, null, 2));
  console.error('Browser ' + (browser?.version() || '?') + '. Requests (ms since start):\n' + trail.slice(-60).join('\n'));
  throw e;
} finally {
  await browser?.close();
  await viewer?.close();
  await rm(home, { recursive: true, force: true });
}
