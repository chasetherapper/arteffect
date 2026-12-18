#!/usr/bin/env node
/**
 * npm run build && node scripts/perf-viewer.mjs [--size 120] [--runs 3]
 * Like perf-board.mjs, requires Playwright and Chromium. Uses a disposable home store.
 * Times include real local API calls. Input timings include synchronous layout.
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { git } from '../dist/git.js';
import { Workspace } from '../dist/workspace.js';
import { startViewer } from '../dist/viewer/server.js';

const { values } = parseArgs({ options: { size: { type: 'string', default: '120' }, runs: { type: 'string', default: '3' } } });
const size = Number(values.size), runs = Number(values.runs);
assert(Number.isInteger(size) && size >= 10 && Number.isInteger(runs) && runs > 0);
const { chromium } = createRequire(import.meta.url)('playwright');
const home = await mkdtemp(join(tmpdir(), 'arteffect-perf-'));
const times = [];
const errors = [];
let viewer, browser;
try {
  process.env.ARTEFFECT_HOME = home;
  process.env.ARTEFFECT_CONFIG = join(home, 'config.json');
  await writeFile(process.env.ARTEFFECT_CONFIG, JSON.stringify({ onboarded: true, scanRoots: [] }));
  const ws = await Workspace.open();
  // One import, so setting up a large library takes little time.
  for (let i = 0; i < size; i++) {
    const id = 'page-' + i, name = 'Design review ' + i;
    const dir = join(ws.home.exhibitsDir, id);
    await mkdir(dir);
    await writeFile(join(dir, 'exhibit.json'), JSON.stringify({ specVersion: '0.1', id, name, type: 'markdown', entry: 'index.md' }));
    await writeFile(join(dir, 'index.md'), '# ' + name);
  }
  await git(ws.home.gitDir, home, ['add', 'exhibits']);
  await git(ws.home.gitDir, home, ['commit', '-qm', 'Import pages']);
  viewer = await startViewer(ws, { port: 0, live: false });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE });
  for (let run = 0; run < runs; run++) {
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    if (process.env.PERF_DEBUG) page.on('response', (r) => console.error(r.status(), r.url()));
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      document.addEventListener('load', (e) => {
        if (e.target.id === 'frame') window.previewAt = performance.now();
      }, true);
    });
    const start = performance.now();
    const data = await (await fetch(viewer.url + '/api/exhibits')).json();
    assert.equal(data.exhibits.length, size);
    const library = performance.now() - start;
    await page.goto(viewer.url + '/?app=desktop&embed=1#/page-0');
    const pane = await (await page.waitForFunction(() => window.previewAt)).jsonValue();
    const hiddenRows = await page.locator('#list a[data-id]').count();
    await page.goto(viewer.url + '/?app=desktop&embed=switcher');
    await page.waitForFunction((n) => document.querySelectorAll('.swi').length === n, size);
    const switcher = await page.evaluate(() => performance.now());
    const nav = await page.evaluate(() => {
      const q = document.querySelector('#swq');
      const key = (key) => q.dispatchEvent(new KeyboardEvent('keydown', { key }));
      key('ArrowRight');
      const first = document.querySelector('.swi');
      const t = performance.now();
      for (let i = 0; i < 20; i++) {
        key('ArrowDown');
        void document.querySelector('.swi.on').offsetTop;
      }
      return { keys: performance.now() - t, retained: first.isConnected, selected: Number(document.querySelector('.swi.on').dataset.i) };
    });
    assert.equal(nav.selected, 20 % size);
    await page.goto(viewer.url + '/?view=classic#/page-0');
    const preview = await (await page.waitForFunction(() => window.previewAt)).jsonValue();
    const next = await page.evaluate(() => {
      const t = performance.now();
      return new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error('Preview timeout on ' + location.hash + ': ' + document.querySelector('#main').innerText.slice(0,150))), 10000);
        document.addEventListener('load', (e) => {
          if (e.target.id === 'frame' && e.target.title === 'Design review 1') resolve(performance.now() - t);
        }, true);
        document.querySelector('#list a[data-id="page-1"]').click();
      });
    });
    times.push({ library, pane, switcher, keys: nav.keys, preview, next, hiddenRows, retained: nav.retained });
    await page.close();
  }
  assert.deepEqual(errors, []);
  const median = (key) => Math.round(times.map((r) => r[key]).sort((a, b) => a - b)[Math.floor(runs / 2)]);
  console.log(JSON.stringify({ size, runs, libraryMs: median('library'), panePreviewMs: median('pane'), switcherMs: median('switcher'),
    twentyArrowKeysMs: median('keys'), browserPreviewMs: median('preview'), nextPreviewMs: median('next'),
    hiddenRows: median('hiddenRows'), switcherRowsRetained: times.every((r) => r.retained) }));
} finally {
  await browser?.close();
  await viewer?.close();
  await rm(home, { recursive: true, force: true });
}
