#!/usr/bin/env node
/**
 * Run after npm run build, with Playwright and Chromium (headless). A real viewer process is
 * stopped and started again, as after every rebuild: the open page must pick up the new
 * viewer's code, but never by reloading over something being typed.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Workspace } from '../dist/workspace.js';

const { chromium, webkit } = createRequire(import.meta.url)('playwright');
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const home = await mkdtemp(join(tmpdir(), 'arteffect-restart-'));
const freePort = () => new Promise((done) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => done(p)); }); });
let viewer, browser;
const env = { ...process.env, ARTEFFECT_HOME: home, ARTEFFECT_CONFIG: join(home, 'config.json') };
const start = async (port) => {
  viewer = spawn(process.execPath, [cli, 'dev', '--port', String(port)], { env, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://127.0.0.1:${port}/api/exhibits`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('The viewer did not start');
};
const stop = () => new Promise((done) => { viewer.once('exit', done); viewer.kill('SIGTERM'); });
try {
  Object.assign(process.env, { ARTEFFECT_HOME: home, ARTEFFECT_CONFIG: env.ARTEFFECT_CONFIG });
  await writeFile(env.ARTEFFECT_CONFIG, JSON.stringify({ onboarded: true, scanRoots: [] }));
  const ws = await Workspace.open();
  await ws.create({ id: 'alpha', name: 'Alpha', type: 'html', files: { 'index.html': '<h1>Alpha</h1>' } });
  const port = await freePort();
  await start(port);
  const engine = process.env.ENGINE === 'webkit' ? webkit : chromium;
  browser = await engine.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE });
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let loads = 0;
  page.on('load', () => loads++);
  await page.goto(`http://127.0.0.1:${port}/?view=classic#/alpha`);
  await page.locator('#frame[title="Alpha"]').waitFor();
  await page.locator('#conn.on').waitFor({ state: 'attached' });
  const restart = async () => { await stop(); await start(port); };

  // Nothing typed: the page reloads onto the new viewer by itself.
  const first = page.waitForEvent('load', { timeout: 20000 });
  await restart();
  await first;
  await page.locator('#frame[title="Alpha"]').waitFor();
  await page.locator('#conn.on').waitFor({ state: 'attached' });
  assert.equal(loads, 2, 'reloads when nothing would be lost');

  // A half-written comment: the restart leaves it alone.
  await page.locator('[data-tab="comments"]').click();
  const box = page.locator('#say-new');
  await box.fill('Half a thought, not sent yet');
  await restart();
  await page.locator('#toast.on', { hasText: 'arteffect was updated' }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(2500);
  assert.equal(loads, 2, 'no reload while a comment is being typed');
  assert.equal(await box.inputValue(), 'Half a thought, not sent yet');

  // Sent: the comment is kept by the new viewer, and the page reloads onto its code.
  const reloaded = page.waitForEvent('load', { timeout: 20000 });
  await box.press('Enter');
  await reloaded;
  await page.locator('#frame[title="Alpha"]').waitFor();
  assert.equal(loads, 3, 'reloads once the comment is sent');
  const threads = await ws.home.comments('alpha');
  assert.equal(threads.length, 1);
  assert.equal(threads[0].messages[0].body, 'Half a thought, not sent yet');
  assert.deepEqual(errors, []);
  console.log(`viewer restart check passed (${process.env.ENGINE === 'webkit' ? 'WebKit' : 'Chromium'})`);
} finally {
  await browser?.close();
  if (viewer && viewer.exitCode === null) await stop();
  await rm(home, { recursive: true, force: true });
}
