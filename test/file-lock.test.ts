import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { acquireFileLock, holderGone, writeFileAtomic } from '../src/file-lock.js';
import { addComment } from '../src/comments.js';
import { Workspace } from '../src/workspace.js';
import { tempHome } from './helpers.js';

/** The pid of a process that has exited. */
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid!;

describe('the store lock', () => {
  let dir: string;
  let lock: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'arteffect-lock-'));
    lock = join(dir, '.lock');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('is taken at once from a holder that crashed, in either build\'s format', async () => {
    for (const left of [String(deadPid()), `${deadPid()} ${hostname()} abc123`]) {
      writeFileSync(lock, left);
      const t = Date.now();
      const release = await acquireFileLock(lock, { timeoutMs: 2000 });
      expect(Date.now() - t).toBeLessThan(1000);
      expect(readFileSync(lock, 'utf8')).toMatch(new RegExp(`^${process.pid} `));
      await release();
      expect(existsSync(lock)).toBe(false);
    }
  });

  it('waits for a live holder, and for one on another machine', async () => {
    expect(holderGone(`${deadPid()} some-other-machine abc`)).toBe(false);
    expect(holderGone(String(process.pid))).toBe(false);
    expect(holderGone('')).toBe(false);
    expect(holderGone('not a pid')).toBe(false);
    const release = await acquireFileLock(lock);
    await expect(acquireFileLock(lock, { timeoutMs: 200 })).rejects.toThrow(/Timed out waiting for the store lock/);
    await release();
    await (await acquireFileLock(lock, { timeoutMs: 200 }))();
  });

  it('keeps a long save\'s lock: the holder touches it while it works', async () => {
    const release = await acquireFileLock(lock, { beatMs: 40 });
    // As old as a lock gets before it counts as abandoned; the holder's next touch renews it.
    utimesSync(lock, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    await new Promise((r) => setTimeout(r, 150));
    await expect(acquireFileLock(lock, { staleMs: 300, timeoutMs: 600 })).rejects.toThrow(/Timed out/);
    await release();
  });

  it('takes an untouched lock of a live process after it has stayed stale, and the old holder leaves the new lock alone', async () => {
    // A holder from a build that doesn't touch its lock (or one that hangs): beats far apart.
    const releaseOld = await acquireFileLock(lock, { beatMs: 3_600_000 });
    utimesSync(lock, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    const releaseNew = await acquireFileLock(lock, { staleMs: 500, timeoutMs: 5000 });
    await releaseOld();
    expect(existsSync(lock)).toBe(true);
    await releaseNew();
    expect(existsSync(lock)).toBe(false);
  });

  it('lets one of many waiters in at a time when a crashed holder\'s lock is taken', async () => {
    writeFileSync(lock, String(deadPid()));
    let inside = 0;
    let most = 0;
    await Promise.all(
      Array.from({ length: 12 }, async () => {
        const release = await acquireFileLock(lock, { timeoutMs: 8000 });
        most = Math.max(most, ++inside);
        await new Promise((r) => setTimeout(r, 5));
        inside--;
        await release();
      }),
    );
    expect(most).toBe(1);
    expect(await readdir(dir)).toEqual([]);
  });

  it('writes a file whole or not at all', async () => {
    const file = join(dir, 'a.json');
    await writeFileAtomic(file, 'one');
    await Promise.all([writeFileAtomic(file, 'two'), writeFileAtomic(file, 'two')]);
    expect(readFileSync(file, 'utf8')).toBe('two');
    await expect(writeFileAtomic(join(dir, 'missing', 'b.json'), 'x')).rejects.toThrow();
    expect(await readdir(dir)).toEqual(['a.json']);
  });
});

describe('a store whose last writer crashed', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => {
    home = await tempHome();
  });
  afterEach(() => home.cleanup());

  it('saves and takes comments straight away', async () => {
    const ws = await Workspace.open();
    const a = await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' } });
    writeFileSync(join(ws.home.root, '.lock'), String(deadPid()));
    const t = Date.now();
    await addComment(ws, a.manifest.id, { body: 'Still here?', author: { kind: 'person', name: 'Ada' } });
    await ws.create({ name: 'Next', type: 'html', files: { 'index.html': 'x' } });
    expect(Date.now() - t).toBeLessThan(5000);
    expect((await ws.home.comments(a.manifest.id))[0].messages[0].body).toBe('Still here?');
    expect((await readdir(join(ws.home.root, 'comments'))).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });
});

describe('state files saved by several requests at once', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => {
    home = await tempHome();
  });
  afterEach(() => home.cleanup());

  it('keeps every Settings change when frames save together', async () => {
    const { readSettings, updateSettings } = await import('../src/settings.js');
    await Promise.all([
      updateSettings(home.dir, { terminal: { fontSize: 15 } }),
      updateSettings(home.dir, { terminal: { shellArgs: '-l' } }),
      updateSettings(home.dir, { terminal: { cursorBlink: false } }),
      updateSettings(home.dir, { notify: { badge: false } }),
    ]);
    const s = await readSettings(home.dir);
    expect([s.terminal.fontSize, s.terminal.shellArgs, s.terminal.cursorBlink, s.notify.badge]).toEqual([15, '-l', false, false]);
    expect((await readdir(home.dir)).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('saves the sidebar layout asked for last, and fails none', async () => {
    const { readSidebar, writeSidebar } = await import('../src/sidebar.js');
    const saves = await Promise.allSettled(['a', 'b', 'c', 'd'].map((x) => writeSidebar(home.dir, { order: { '#groups': [x] }, pinned: [] })));
    expect(saves.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'fulfilled']);
    expect((await readSidebar(home.dir)).order['#groups']).toEqual(['d']);
  });

  it('keeps every thread\'s "working" mark and every wake\'s status', async () => {
    const { markWorking, readActivity } = await import('../src/activity.js');
    await Promise.all(['t1', 't2', 't3', 't4', 't5'].map((t) => markWorking(t, 'codex')));
    expect(Object.keys(await readActivity()).sort()).toEqual(['t1', 't2', 't3', 't4', 't5']);
    const { runWake, watchStatus } = await import('../src/watch.js');
    const plan = (exhibit: string) => ({ exhibit, threads: ['t'], messageIds: ['m'], agent: 'codex', session: 's-' + exhibit, repo: home.dir, argv: ['true'], env: {} });
    await Promise.all(['e1', 'e2', 'e3', 'e4'].map((e) => runWake(plan(e) as never, { run: async () => ({ ok: true }) })));
    expect((await watchStatus()).map((w) => w.exhibit).sort()).toEqual(['e1', 'e2', 'e3', 'e4']);
  });

  it('runs serial work in order, and goes on after one fails', async () => {
    const { serial } = await import('../src/file-lock.js');
    const seen: number[] = [];
    const slow = (n: number, ms: number) => serial('k', async () => {
      await new Promise((r) => setTimeout(r, ms));
      seen.push(n);
      if (n === 2) throw new Error('two');
      return n;
    });
    const out = await Promise.allSettled([slow(1, 30), slow(2, 1), slow(3, 1)]);
    expect(seen).toEqual([1, 2, 3]);
    expect(out.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });
});
