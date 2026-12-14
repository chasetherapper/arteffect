#!/usr/bin/env node
/**
 * Loads a heavy synthetic Board in the viewer and reports how long its artboards take.
 *
 *   node scripts/perf-board.mjs [--boards 36] [--runs 3] [--browser chromium|webkit] [--store repo|home] [--zoom 100]
 *
 * Builds a throwaway repo with exhibits/heavy-board (many artboards sharing a CSS/JS kit and
 * images, each a few thousand elements), starts `arteffect dev` on it from dist/, opens the
 * board in Playwright and times each artboard frame's load event. Nothing leaves the machine.
 * Needs `npm run build` first. --zoom 100 zooms to 100% on the middle of the page,
 * the way someone reading one board at a time sees it, instead of fitting the whole page.
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { parseArgs } from 'node:util';
import { createRequire } from 'node:module';

const { values } = parseArgs({
  options: {
    boards: { type: 'string', default: '36' },
    runs: { type: 'string', default: '3' },
    browser: { type: 'string', default: 'chromium' },
    store: { type: 'string', default: 'repo' },
    zoom: { type: 'string' },
    keep: { type: 'boolean', default: false },
    dist: { type: 'string' },
  },
});
const BOARDS = Number(values.boards);
const RUNS = Number(values.runs);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// --dist points at another build (say, a copy of main's) to compare against.
const cli = join(values.dist ? resolve(values.dist) : join(root, 'dist'), 'cli.js');

/** A board of cards, a table and a chart: a few thousand elements, like a dense design screen. */
function boardHtml(i) {
  const cards = Array.from({ length: 24 }, (_, c) =>
    `<div class="card"><img src="../kit/icon-${c % 4}.svg" alt=""><h3>Card ${i}.${c}</h3><p>${'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(2)}</p><div class="tags">${Array.from({ length: 5 }, (_, t) => `<span>tag ${t}</span>`).join('')}</div></div>`,
  ).join('');
  const rows = Array.from({ length: 60 }, (_, r) => `<tr>${Array.from({ length: 8 }, (_, c) => `<td>${(r * 8 + c) * (i + 1)}</td>`).join('')}</tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="../kit/kit.css"></head><body>
<header><img src="../kit/logo.svg" alt=""><nav>${Array.from({ length: 8 }, (_, n) => `<a href="#">Item ${n}</a>`).join('')}</nav></header>
<main><section class="grid">${cards}</section><svg class="chart" viewBox="0 0 600 200">${Array.from({ length: 120 }, (_, b) => `<rect x="${b * 5}" y="${200 - ((b * 37 + i * 11) % 180)}" width="4" height="${(b * 37 + i * 11) % 180}"/>`).join('')}</svg>
<table>${rows}</table><div id="dyn"></div></main><script src="../kit/kit.js"></script></body></html>`;
}

const KIT_CSS = `*{box-sizing:border-box}body{margin:0;font:14px system-ui;background:#f6f6f4;color:#222}header img{width:28px;height:28px}header{display:flex;gap:16px;align-items:center;padding:12px 24px;background:#fff;box-shadow:0 1px 0 #0001}nav{display:flex;gap:12px}nav a{color:#555;text-decoration:none}main{padding:24px}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}.card{background:#fff;border-radius:10px;padding:16px;box-shadow:0 1px 3px #0002,0 8px 24px #0001;filter:saturate(1.1)}.card img{width:28px;height:28px}.tags span{display:inline-block;margin:2px;padding:2px 6px;border-radius:99px;background:#eef}.chart{width:100%;height:200px;margin:24px 0}.chart rect{fill:#4f5bd5}table{border-collapse:collapse;width:100%;background:#fff}td{border:1px solid #eee;padding:4px 8px;text-align:right}`;
const KIT_JS = `(()=>{const d=document.getElementById('dyn');let h='';for(let i=0;i<400;i++)h+='<span style="display:inline-block;width:12px;height:12px;margin:1px;background:hsl('+(i*7)%360+' 60% 60%)"></span>';d.innerHTML=h;for(const c of document.querySelectorAll('.card'))c.style.minHeight=c.offsetHeight+'px';})();`;
const icon = (n) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="${6 + n}" fill="hsl(${n * 80} 60% 55%)"/></svg>`;

function makeFixture(dir) {
  const ex = join(dir, 'exhibits', 'heavy-board');
  mkdirSync(join(ex, 'boards'), { recursive: true });
  mkdirSync(join(ex, 'kit'), { recursive: true });
  writeFileSync(join(ex, 'kit', 'kit.css'), KIT_CSS);
  writeFileSync(join(ex, 'kit', 'kit.js'), KIT_JS);
  writeFileSync(join(ex, 'kit', 'logo.svg'), icon(5));
  for (let n = 0; n < 4; n++) writeFileSync(join(ex, 'kit', `icon-${n}.svg`), icon(n));
  const cols = Math.ceil(Math.sqrt(BOARDS));
  const artboards = [];
  for (let i = 0; i < BOARDS; i++) {
    writeFileSync(join(ex, 'boards', `b${i}.html`), boardHtml(i));
    artboards.push({ id: `b${i}`, name: `Board ${i}`, file: `boards/b${i}.html`, x: (i % cols) * 1380, y: Math.floor(i / cols) * 1000, width: 1280, height: 900, ...(i % 5 === 4 ? { mode: 'static' } : {}) });
  }
  // A second page, so the board isn't only one page.
  const other = [{ id: 'p2a', name: 'Other', file: 'boards/b0.html', x: 0, y: 0, width: 1280, height: 900 }];
  writeFileSync(join(ex, 'canvas.json'), JSON.stringify({ pages: [{ id: 'main', name: 'Main', artboards }, { id: 'two', name: 'Two', artboards: other }] }, null, 2));
  writeFileSync(join(ex, 'exhibit.json'), JSON.stringify({ specVersion: '0.1', id: 'heavy-board', name: 'Heavy board', type: 'canvas', entry: 'canvas.json' }, null, 2));
}

const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'arteffect-perf-'));
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  makeFixture(repo);
  const env = { ...process.env, ARTEFFECT_HOME: join(dir, 'home'), ARTEFFECT_CONFIG: join(dir, 'config.json') };
  writeFileSync(env.ARTEFFECT_CONFIG, JSON.stringify({ onboarded: true, ...(values.store === 'home' ? { defaultStore: 'home' } : {}) }));
  if (values.store === 'home') {
    // Move the exhibit into the home store.
    execFileSync('node', [cli, 'move', 'heavy-board', '--to', 'home'], { cwd: repo, env, stdio: 'ignore' });
  }
  const port = await freePort();
  const server = spawn('node', [cli, 'dev', '--port', String(port)], { cwd: repo, env, stdio: ['ignore', 'pipe', 'inherit'] });
  let requests = 0;
  await new Promise((res, rej) => {
    server.stdout.on('data', (d) => { if (String(d).includes('running at')) res(); });
    server.on('exit', (c) => rej(new Error('viewer exited ' + c)));
  });
  // Playwright isn't a dependency; use the one installed on the machine.
  const { chromium, webkit } = createRequire(import.meta.url)('playwright');
  const browser = await (values.browser === 'webkit' ? webkit.launch() : chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE }));
  const results = [];
  try {
    for (let run = 0; run < RUNS; run++) {
      const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
      const page = await ctx.newPage();
      page.on('request', (r) => { if (r.url().includes('/a/heavy-board/')) { requests++; if (process.env.PERF_DEBUG) console.error(r.url().replace(/.*heavy-board\/[0-9a-f]+\//, '')); } });
      await page.addInitScript(() => {
        window.__loads = {};
        window.__t0 = performance.now();
        document.addEventListener('load', (e) => {
          const ab = e.target && e.target.closest && e.target.closest('.ab');
          if (ab && e.target.tagName === 'IFRAME' && e.target.getAttribute('src')) window.__loads[ab.dataset.board] ??= performance.now();
        }, true);
      });
      requests = 0;
      await page.goto(`http://127.0.0.1:${port}/#/heavy-board`);
      if (values.zoom) {
        // Zoom to 100% on the middle of the page, as someone reading boards one at a time would,
        // and wait for the boards on screen.
        await page.waitForSelector('#world .ab');
        await page.waitForTimeout(50);
        await page.focus('#cv');
        await page.keyboard.press('Shift+Digit0');
        await page.waitForFunction(() => {
          const r = document.getElementById('cv').getBoundingClientRect();
          const on = [...document.querySelectorAll('#world .ab')].filter((n) => { const b = n.getBoundingClientRect(); return b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom; });
          return on.length > 0 && on.every((n) => window.__loads[n.dataset.board] !== undefined);
        }, null, { timeout: 180_000 });
        await page.waitForTimeout(1500);
      } else {
        await page.waitForFunction((n) => Object.keys(window.__loads).length >= n, BOARDS, { timeout: 180_000 });
        await page.waitForTimeout(200);
      }
      const loads = await page.evaluate(() => Object.values(window.__loads).sort((a, b) => a - b));
      const mounted = await page.evaluate(() => document.querySelectorAll('#world .ab iframe[src]').length);
      const onScreen = await page.evaluate(() => {
        const r = document.getElementById('cv').getBoundingClientRect();
        return [...document.querySelectorAll('#world .ab')].filter((n) => { const b = n.getBoundingClientRect(); return b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom; }).map((n) => window.__loads[n.dataset.board]);
      });
      // A burst of trackpad input at a fixed zoom. Include synchronous layout but
      // exclude display refresh time, which varies with the monitor.
      const pan = await page.evaluate(() => {
        const canvas = document.getElementById('cv'), world = document.getElementById('world');
        const before = world.getBoundingClientRect().left;
        const start = performance.now();
        for (let i = 0; i < 60; i++) {
          canvas.dispatchEvent(new WheelEvent('wheel', { deltaX: 2, cancelable: true }));
          world.getBoundingClientRect();
        }
        if (Math.abs(world.getBoundingClientRect().left - before + 120) > 1) throw new Error('Pan did not move the canvas by 120px');
        return performance.now() - start;
      });
      results.push({ first: loads[0], all: loads[loads.length - 1], screen: Math.max(...onScreen), loaded: loads.length, mounted, requests, pan });
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.kill();
    if (!values.keep) rmSync(dir, { recursive: true, force: true });
    else console.error('kept', dir);
  }
  const med = (k) => results.map((r) => r[k]).sort((a, b) => a - b)[Math.floor(results.length / 2)];
  console.log(JSON.stringify({ browser: values.browser, store: values.store, boards: BOARDS, zoom: values.zoom ?? 'fit', runs: results.length, firstBoardMs: Math.round(med('first')), onScreenLoadedMs: Math.round(med('screen')), allBoardsMs: Math.round(med('all')), boardsLoaded: med('loaded'), framesMounted: med('mounted'), contentRequests: med('requests'), pan60Ms: Math.round(med('pan')) }));
}

main().catch((e) => { console.error(e); process.exit(1); });
