import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { tempHome, tempRepo } from './helpers.js';

// Counts real health checks; everything else in health.ts stays real.
const health = vi.hoisted(() => ({ checks: 0 }));
vi.mock('../src/health.js', async (original) => {
  const real = await original<typeof import('../src/health.js')>();
  return { ...real, healthCheck: (...a: Parameters<typeof real.healthCheck>) => (health.checks++, real.healthCheck(...a)) };
});

const canvas = (url: string) => JSON.stringify({ app: { url, start: 'npm run dev' }, pages: [{ id: 'p', name: 'P', artboards: [{ id: 'd', name: 'Desktop', path: '/', x: 0, y: 0, width: 1280, height: 800 }] }] });

/** What the viewer does again and again for open panes must stay cheap between changes. */
describe.skipIf(process.platform === 'win32')('viewer requests that repeat', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let repo: Awaited<ReturnType<typeof tempRepo>>;
  let ws: Workspace;
  let viewer: Viewer;
  let bin: string;
  let count: string;
  let path: string | undefined;
  const gits = () => {
    const n = existsSync(count) ? readFileSync(count, 'utf8').length : 0;
    if (n) execFileSync('truncate', ['-s', '0', count]);
    return n;
  };
  beforeEach(async () => {
    home = await tempHome();
    repo = await tempRepo();
    bin = await mkdtemp(join(tmpdir(), 'arteffect-gitcount-'));
    count = join(bin, 'count');
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    await writeFile(join(bin, 'git'), `#!/bin/sh\nprintf x >> '${count}'\nexec '${real}' "$@"\n`);
    await chmod(join(bin, 'git'), 0o755);
    path = process.env.PATH;
    process.env.PATH = bin + delimiter + path;
    ws = await Workspace.open({ repoPath: repo.dir });
    viewer = await startViewer(ws, { port: 0, watch: false });
    health.checks = 0;
  });
  afterEach(async () => {
    await viewer.close();
    process.env.PATH = path;
    await home.cleanup();
    await repo.cleanup();
    await rm(bin, { recursive: true, force: true });
  });

  it("a live board's two-second poll starts no git process, and follows a change to its app", async () => {
    const made = await ws.create({ name: 'App', type: 'canvas', files: { 'canvas.json': canvas('http://localhost:59991') } });
    const id = made.manifest.id;
    const poll = async () => (await fetch(`${viewer.url}/api/exhibits/${id}/live`)).json() as Promise<{ url: string; status: string }>;
    expect(await poll()).toMatchObject({ url: 'http://localhost:59991', status: 'down' });
    // Let the save's own change event pass, then poll as an open board does.
    await new Promise((r) => setTimeout(r, 1500));
    await poll();
    gits();
    for (let i = 0; i < 5; i++) expect((await poll()).url).toBe('http://localhost:59991');
    expect(gits()).toBe(0);
    // An agent points the board at another port: the poll says so once the change is announced.
    await ws.storeFor(id).patch(id, { writes: [{ path: 'canvas.json', content: canvas('http://localhost:59992') }], summary: 'Move the app' });
    await expect.poll(async () => (await poll()).url, { timeout: 8000, interval: 200 }).toBe('http://localhost:59992');
  }, 20_000);

  it('answers an exhibit that has no live app, or is gone, the same every time', async () => {
    const page = await ws.create({ name: 'Page', type: 'markdown', files: { 'index.md': '# Hi' } });
    for (let i = 0; i < 2; i++) {
      expect((await fetch(`${viewer.url}/api/exhibits/${page.manifest.id}/live`)).status).toBe(404);
      expect((await fetch(`${viewer.url}/api/exhibits/nope/live`)).status).toBe(404);
    }
  });

  it('panes opening together share one health check; Settings and Check again ask anew', async () => {
    const ask = async (q = '') => (await fetch(`${viewer.url}/api/health${q}`)).json() as Promise<{ issues: unknown[] }>;
    const all = await Promise.all([ask(), ask(), ask()]);
    expect(health.checks).toBe(1);
    expect(all[1]).toEqual(all[0]);
    expect(Array.isArray(all[0].issues)).toBe(true);
    await ask();
    expect(health.checks).toBe(1);
    await ask('?fresh=1');
    expect(health.checks).toBe(2);
    // The fresh answer is the one shared from then on.
    await ask();
    expect(health.checks).toBe(2);
  });
});
