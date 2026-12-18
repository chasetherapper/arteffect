#!/usr/bin/env node
/**
 * Run after npm run build (CI does, on every PR). Headless; see check-browser.mjs. A live
 * dashboard end to end: a real viewer process, a real MCP server over stdio (the test fixture),
 * and the page in a browser. The person allows its tools once, the page gets live data, Update
 * now brings new numbers without reloading the page, and Settings › Connections shows the server.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineName, launchBrowser } from './check-browser.mjs';
import { Workspace } from '../dist/workspace.js';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const fake = fileURLToPath(new URL('../test/fixtures/mcp/fake-server.mjs', import.meta.url));
const shots = process.env.ARTEFFECT_SHOTS;
const home = await mkdtemp(join(tmpdir(), 'arteffect-dash-'));
const freePort = () => new Promise((done) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => done(p)); }); });
// HOME too: Add server looks in ~/.claude.json and ~/.codex for servers to copy.
const env = { ...process.env, HOME: home, ARTEFFECT_HOME: join(home, 'store'), ARTEFFECT_CONFIG: join(home, 'config.json'), ARTEFFECT_SECRETS: 'file' };
let viewer, browser;
const PAGE = `<!doctype html><html><head><title>Queue</title><style>body{font:15px system-ui;margin:120px 40px}</style></head><body>
<h1>Work queue</h1><p>Calls: <b id="calls">-</b></p><ul id="items"></ul>
<script>window.loads=(window.loads||0)+1;arteffect.live('data/queue.json',function(d){document.getElementById('calls').textContent=d.calls;document.getElementById('items').innerHTML=(d.items||[]).map(function(i){return '<li>'+i.title+'</li>'}).join('')})</script></body></html>`;
try {
  Object.assign(process.env, { ARTEFFECT_HOME: env.ARTEFFECT_HOME, ARTEFFECT_CONFIG: env.ARTEFFECT_CONFIG });
  await writeFile(env.ARTEFFECT_CONFIG, JSON.stringify({ onboarded: true, scanRoots: [] }));
  await writeFile(join(home, '.claude.json'), JSON.stringify({ mcpServers: { tracker: { type: 'http', url: 'https://mcp.tracker.example/mcp' } } }));
  await mkdir(env.ARTEFFECT_HOME, { recursive: true });
  const ws = await Workspace.open();
  await ws.create({
    id: 'queue', name: 'Work queue', type: 'html',
    files: { 'index.html': PAGE, 'data/queue.json': '{"calls":0,"items":[]}' },
    dataSources: [{ file: 'data/queue.json', server: 'queue', tool: 'list_items', arguments: { limit: 3 }, every: '5m' }],
  });
  const port = await freePort();
  viewer = spawn(process.execPath, [cli, 'dev', '--port', String(port)], { env, stdio: 'ignore' });
  for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${port}/api/exhibits`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
  const add = await fetch(`http://127.0.0.1:${port}/api/connections`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify({ line: `${process.execPath} ${fake}`, name: 'queue' }) });
  assert.equal(add.status, 200, 'adds the server');

  browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/?view=classic#/queue`);
  const frame = page.frameLocator('#frame');
  await frame.locator('#calls').waitFor();

  // Asked once: nothing is called before Allow.
  const sheet = page.locator('#dashsheet.ld-scrim');
  await sheet.waitFor();
  assert.match(await sheet.textContent(), /Let “Work queue” read live data\?/);
  assert.match(await sheet.textContent(), /list_items/);
  assert.equal(await page.locator('#dashpill').textContent(), 'Not connected');
  if (shots) await page.screenshot({ path: join(shots, 'dash-allow.png') });
  await sheet.locator('[data-dashallow]').click();
  await sheet.waitFor({ state: 'detached' });

  // Live: the page shows the tool's answer, through arteffect.live, without reloading.
  await frame.locator('#calls', { hasText: /^[1-9]/ }).waitFor();
  await page.locator('#dashpill', { hasText: 'Live' }).waitFor();
  assert.equal(await frame.locator('#items li').count(), 3);
  // Allow can call the tool twice (its own call, then the page's follow-up fetch), and the page
  // hears about new answers on a 3 s poll. Wait for both to settle, so the count Update now
  // starts from is the server's last answer and the page shows it.
  const dashState = () => fetch(`http://127.0.0.1:${port}/api/dashboards/queue`).then((r) => r.json());
  for (let i = 0; i < 200 && (await dashState()).fetching; i++) await new Promise((r) => setTimeout(r, 50));
  const live = page.frame({ url: /\/a\/queue\// });
  const before = (await live.evaluate(() => fetch('data/queue.json', { cache: 'no-store' }).then((r) => r.json()))).calls;
  await frame.locator('#calls', { hasText: new RegExp(`^${before}$`) }).waitFor();
  const loads = await live.evaluate(() => window.loads);
  if (shots) await page.screenshot({ path: join(shots, 'dash-live.png') });

  // Sources menu: what it calls, and Update now.
  await page.locator('#dashsrc').click();
  const menu = page.locator('#dsrcmenu .ld-menu');
  await menu.waitFor();
  assert.match(await menu.textContent(), /list_items/);
  assert.match(await menu.textContent(), /data\/queue\.json/);
  if (shots) await page.screenshot({ path: join(shots, 'dash-sources.png') });
  await menu.locator('[data-dashfetch]').click();
  // At least one more call: a timer can land one too, and the page's poll may skip a number.
  await live.waitForFunction((b) => Number(document.getElementById('calls').textContent) > b, before);
  assert.equal(await live.evaluate(() => window.loads), loads, 'new data without reloading the page');

  // Interval: pick another, and pause.
  await page.locator('#dashevery').click();
  await page.locator('#deverymenu [data-dashevery="30s"]').click();
  await page.locator('#toast', { hasText: 'Updates every 30 seconds' }).waitFor();
  await page.locator('#dashevery').click();
  await page.locator('#deverymenu [data-dashpause]').click();
  await page.locator('#dashpill', { hasText: 'Paused' }).waitFor();
  await page.locator('#dashevery').click();
  await page.locator('#deverymenu [data-dashpause]').click();
  await page.locator('#dashpill', { hasText: 'Live' }).waitFor();

  // Save snapshot: a new version with the live numbers.
  await page.locator('[data-dashsnap]').click();
  await page.locator('#toast', { hasText: 'Saved the live data as a new version' }).waitFor();
  const saved = await ws.read('queue');
  assert.equal(JSON.parse(String(saved.files['data/queue.json'])).calls >= before + 1, true);

  // Settings › Connections: the server, its tools, the dashboard; Add server finds the agent's.
  await page.locator('#dashsrc').click();
  await page.locator('#dsrcmenu [data-dashset]').click();
  const sec = page.locator('section[data-setsec="connections"]');
  await sec.locator('.set-pjn', { hasText: 'queue' }).waitFor();
  await sec.locator('[data-cntool="list_items"]').waitFor();
  assert.match(await sec.textContent(), /Connected/);
  assert.match(await sec.textContent(), /close_item/);
  assert.equal(await sec.locator('[data-cntool="close_item"]').isChecked(), false, "a tool that changes things is off");
  assert.equal(await sec.locator('[data-cntool="list_items"]').isChecked(), true);
  assert.match(await sec.textContent(), /Work queue/);
  if (shots) await page.screenshot({ path: join(shots, 'connections.png') });
  await sec.locator('[data-cnadd]').click();
  await sec.locator('.cn-found', { hasText: 'tracker' }).waitFor();
  if (shots) await page.screenshot({ path: join(shots, 'connections-add.png') });
  await sec.locator('[data-cnaddok]').click();
  await sec.locator('.set-pjn', { hasText: 'tracker' }).waitFor();
  assert.deepEqual(errors, []);
  console.log(`Live dashboard check passed (${engineName}).`);
} finally {
  await browser?.close();
  if (viewer) { viewer.kill('SIGTERM'); await new Promise((r) => setTimeout(r, 200)); }
  await rm(home, { recursive: true, force: true });
}
