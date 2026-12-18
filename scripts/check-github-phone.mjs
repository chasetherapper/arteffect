#!/usr/bin/env node
/**
 * Run after npm run build (CI does, on every PR). Headless; see check-browser.mjs. The GitHub
 * Dashboard opened from the owner's phone over Sharing (Tailscale): it acts through this
 * computer's gh, so it opens for the tailnet's owner and is refused to other Sharing logins.
 * A stand-in gh answers the list query.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engineName, launchBrowser } from './check-browser.mjs';

const shots = process.env.ARTEFFECT_SHOTS;
const home = await mkdtemp(join(tmpdir(), 'arteffect-ghphone-'));
const repo = join(home, 'demo');
const bin = join(home, 'bin');
await mkdir(join(repo, 'exhibits'), { recursive: true });
await mkdir(bin);
execFileSync('git', ['init', '-q', repo]);
execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'https://github.com/acme/demo.git']);
const now = new Date().toISOString();
const pr = (number, title, extra = {}) => ({ number, title, state: 'OPEN', url: `https://github.com/acme/demo/pull/${number}`, createdAt: now, updatedAt: now, author: { login: 'octo' }, labels: { nodes: [{ name: 'design', color: 'a371f7' }] }, comments: { totalCount: 2 }, isDraft: false, reviewDecision: null, headRefName: 'claude/a-rather-long-branch-name-' + number, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] }, ...extra });
const list = { data: { repository: { open: { totalCount: 2 }, items: { totalCount: 2, nodes: [pr(12, 'Live dashboards and Connections from a phone over Sharing'), pr(11, 'Felt speed: one swap from the New tab page', { isDraft: true })] }, issues: { totalCount: 4 } } } };
await writeFile(join(home, 'list.json'), JSON.stringify(list));
// Answers only the list query; anything else fails the way gh would.
await writeFile(join(bin, 'gh'), `#!/bin/sh\ncase "$*" in *items:pullRequests*) cat "${join(home, 'list.json')}";; *) echo "not faked: $*" >&2; exit 1;; esac\n`);
await chmod(join(bin, 'gh'), 0o755);
Object.assign(process.env, { PATH: `${bin}:${process.env.PATH}`, ARTEFFECT_HOME: join(home, 'store'), ARTEFFECT_CONFIG: join(home, 'config.json') });
await writeFile(process.env.ARTEFFECT_CONFIG, JSON.stringify({ onboarded: true, scanRoots: [] }));
const { Workspace } = await import('../dist/workspace.js');
const { startViewer } = await import('../dist/viewer/server.js');
const { addDashboard, dashboardId } = await import('../dist/github.js');

const ORIGIN = 'https://mac.tail1234.ts.net', CONTENT = 'https://mac.tail1234.ts.net:8443';
const tailnet = { origin: ORIGIN, contentOrigin: CONTENT, allow: ['owner@example', 'guest@example'], owner: 'owner@example' };
let viewer, browser;
try {
  const ws = await Workspace.open({ repoPath: repo, createRepoStore: true });
  // An exhibit in the repo makes it a project of the library, where its dashboard is listed.
  await ws.create({ name: 'Notes', type: 'html', store: 'repo', files: { 'index.html': '<h1>Notes</h1>' } });
  addDashboard(ws.home.root, repo);
  const id = dashboardId(repo);
  viewer = await startViewer(ws, { port: 0, tailnet, live: false });
  browser = await launchBrowser();
  const phone = async (login) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const forward = (port) => async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname === '/api/events') return route.abort();
      if (u.hostname.endsWith('githubusercontent.com')) return route.abort();
      const res = await route.fetch({ url: `http://127.0.0.1:${port}${u.pathname}${u.search}`, headers: { ...route.request().headers(), 'x-forwarded-for': '100.64.0.2', 'x-forwarded-proto': 'https', 'tailscale-user-login': login } });
      await route.fulfill({ response: res });
    };
    await ctx.route(`${CONTENT}/**`, forward(viewer.contentPort));
    await ctx.route(`${ORIGIN}/**`, forward(viewer.appPort));
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${ORIGIN}/#/${id}`);
    return { ctx, page, errors };
  };

  // The owner's phone: the pull requests list.
  const own = await phone('owner@example');
  await own.page.getByText('Live dashboards and Connections from a phone over Sharing').first().waitFor();
  if (shots) await own.page.screenshot({ path: join(shots, 'gh-phone-owner.png') });
  const over = await own.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(over <= 1, `the page fits the phone's width (${over}px over)`);
  assert.deepEqual(own.errors, []);
  await own.ctx.close();

  // Someone else signed in to Sharing: refused, and said why.
  const guest = await phone('guest@example');
  await guest.page.getByText(/owner can open its GitHub Dashboard/).first().waitFor();
  if (shots) await guest.page.screenshot({ path: join(shots, 'gh-phone-guest.png') });
  await guest.ctx.close();
  console.log(`GitHub Dashboard from a phone check passed (${engineName}).`);
} finally {
  await browser?.close();
  await viewer?.close();
  await rm(home, { recursive: true, force: true });
}
