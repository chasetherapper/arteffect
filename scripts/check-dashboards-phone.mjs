#!/usr/bin/env node
/**
 * Run after npm run build (CI does, on every PR). Headless; see check-browser.mjs. A live
 * dashboard opened from a phone over Sharing (Tailscale): requests reach the viewer the way
 * `tailscale serve` forwards them, with the owner's login. The dashboard goes live and its
 * server is managed from there, but adding a server and signing in stay on the computer.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineName, launchBrowser } from './check-browser.mjs';

const fake = fileURLToPath(new URL('../test/fixtures/mcp/fake-server.mjs', import.meta.url));
const shots = process.env.ARTEFFECT_SHOTS;
const home = await mkdtemp(join(tmpdir(), 'arteffect-dashphone-'));
Object.assign(process.env, { ARTEFFECT_HOME: join(home, 'store'), ARTEFFECT_CONFIG: join(home, 'config.json'), ARTEFFECT_SECRETS: 'file' });
await writeFile(process.env.ARTEFFECT_CONFIG, JSON.stringify({ onboarded: true, scanRoots: [] }));
// Imported after the environment is set, so the store and config land in the temp folder.
const { Workspace } = await import('../dist/workspace.js');
const { startViewer } = await import('../dist/viewer/server.js');
const { saveServer } = await import('../dist/connections.js');

const ORIGIN = 'https://mac.tail1234.ts.net', CONTENT = 'https://mac.tail1234.ts.net:8443';
const tailnet = { origin: ORIGIN, contentOrigin: CONTENT, allow: ['owner@example'] };
const PAGE = `<!doctype html><html><head><title>Queue</title></head><body style="font:15px system-ui;margin:110px 20px"><h1>Work queue</h1><p>Calls: <b id="calls">-</b></p>
<script>arteffect.live('data/queue.json',function(d){document.getElementById('calls').textContent=d.calls})</script></body></html>`;
let viewer, browser;
try {
  const ws = await Workspace.open();
  await ws.create({ id: 'queue', name: 'Work queue', type: 'html', files: { 'index.html': PAGE, 'data/queue.json': '{"calls":0}' }, dataSources: [{ file: 'data/queue.json', server: 'queue', tool: 'list_items', every: '5m' }] });
  saveServer({ name: 'queue', command: process.execPath, args: [fake] });
  viewer = await startViewer(ws, { port: 0, tailnet });

  browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  // Stand in for `tailscale serve`: the phone's HTTPS requests reach the viewer with the owner's identity.
  const forward = (port) => async (route) => {
    const u = new URL(route.request().url());
    // The event stream never ends, so it can't be relayed whole; the page works without it.
    if (u.pathname === '/api/events') return route.abort();
    const res = await route.fetch({ url: `http://127.0.0.1:${port}${u.pathname}${u.search}`, headers: { ...route.request().headers(), 'x-forwarded-for': '100.64.0.2', 'x-forwarded-proto': 'https', 'tailscale-user-login': 'owner@example' } });
    await route.fulfill({ response: res });
  };
  await ctx.route(`${CONTENT}/**`, forward(viewer.contentPort));
  await ctx.route(`${ORIGIN}/**`, forward(viewer.appPort));
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${ORIGIN}/?view=classic#/queue`);
  const frame = page.frameLocator('#frame');
  await frame.locator('#calls').waitFor();

  // Allowed from the phone; the page gets live data.
  const sheet = page.locator('#dashsheet.ld-scrim');
  await sheet.waitFor();
  if (shots) await page.screenshot({ path: join(shots, 'phone-allow.png') });
  await sheet.locator('[data-dashallow]').click();
  await frame.locator('#calls', { hasText: /^[1-9]/ }).waitFor();
  await page.locator('#dashpill', { hasText: 'Live' }).waitFor();
  if (shots) await page.screenshot({ path: join(shots, 'phone-live.png') });

  // Settings › Connections from the phone: tools can be switched; no Add server, no Remove.
  await page.locator('#dashpill').click();
  // On a phone the interval and snapshot are in this menu.
  await page.locator('#dsrcmenu .ld-narrow [data-dashevery="30s"]').waitFor();
  if (shots) await page.screenshot({ path: join(shots, 'phone-menu.png') });
  await page.locator('#dsrcmenu [data-dashset]').click();
  const sec = page.locator('section[data-setsec="connections"]');
  await sec.locator('[data-cntool="list_items"]').waitFor();
  assert.equal(await sec.locator('[data-cnadd]').count(), 0, 'no Add server from the phone');
  assert.equal(await sec.locator('[data-cnremove]').count(), 0, 'no Remove from the phone');
  assert.match(await sec.textContent(), /Add servers on the computer running arteffect/);
  if (shots) await page.screenshot({ path: join(shots, 'phone-connections.png') });
  await sec.locator('[data-cntool="close_item"]').evaluate((el) => el.click());
  await page.waitForFunction(() => document.querySelector('[data-cntool="close_item"]')?.checked === true);
  const { readConnections } = await import('../dist/connections.js');
  assert.deepEqual(readConnections().servers[0].tools, { close_item: true }, 'the switch saved from the phone');
  assert.deepEqual(errors, []);
  await ctx.unrouteAll({ behavior: 'ignoreErrors' });
  console.log(`Live dashboard from a phone check passed (${engineName}).`);
} finally {
  await browser?.close();
  await viewer?.close();
  await rm(home, { recursive: true, force: true });
}
