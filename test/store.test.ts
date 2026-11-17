import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { updateConfig } from '../src/config.js';
import { Store, VersionConflictError, applyEdit } from '../src/store.js';
import { Workspace } from '../src/workspace.js';
import { tempHome, tempRepo } from './helpers.js';

const page = '<!doctype html><title>Hi</title><h1>Hello</h1>';

describe('Store', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let store: Store;
  beforeEach(async () => {
    home = await tempHome();
    store = await Store.open(home.dir, 'home');
  });
  afterEach(() => home.cleanup());

  it('creates an exhibit with a manifest and a first version', async () => {
    const snap = await store.create({ name: 'Launch dashboard', type: 'html', files: { 'index.html': page }, provenance: { agent: 'test', model: 'm1', task: 'make a page' } });
    expect(snap.manifest.id).toMatch(/^launch-dashboard-[0-9a-f]{6}$/);
    expect(snap.manifest.entry).toBe('index.html');
    expect(snap.files['index.html']).toBe(page);
    const onDisk = JSON.parse(await readFile(join(home.dir, 'exhibits', snap.manifest.id, 'exhibit.json'), 'utf8'));
    expect(onDisk.specVersion).toBe('0.1');
    const [v] = await store.history(snap.manifest.id);
    expect(v).toMatchObject({ version: snap.version, agent: 'test', model: 'm1', task: 'make a page' });
  });

  it('rejects a missing entry file and paths that escape the folder', async () => {
    await expect(store.create({ name: 'x', type: 'html', files: { 'page.html': page } })).rejects.toThrow(/Entry file/);
    await expect(store.create({ name: 'x', type: 'html', files: { 'index.html': page, '../evil': 'x' } })).rejects.toThrow(/Invalid file path/);
    await expect(store.create({ name: 'x', type: 'html', files: { 'index.html': page, 'exhibit.json': '{}' } })).rejects.toThrow(/managed/);
  });

  it('patches with exact edits and records each version', async () => {
    const a = await store.create({ name: 'Page', type: 'html', files: { 'index.html': page } });
    const b = await store.patch(a.manifest.id, {
      baseVersion: a.version,
      edits: [{ path: 'index.html', oldText: 'Hello', newText: 'Hello, world' }],
      writes: [{ path: 'data/sales.json', content: '[1,2,3]' }],
      manifest: { data: { sales: 'data/sales.json' }, tags: ['demo'] },
      provenance: { agent: 'agent-b' },
    });
    expect(b.version).not.toBe(a.version);
    expect(b.files['index.html']).toContain('Hello, world');
    expect(b.manifest.data).toEqual({ sales: 'data/sales.json' });
    expect(b.manifest.provenance?.updatedBy).toEqual({ agent: 'agent-b' });
    expect((await store.history(a.manifest.id)).map((h) => h.version)).toEqual([b.version, a.version]);
    const old = await store.read(a.manifest.id, a.version.slice(0, 8));
    expect(old.files['index.html']).toBe(page);
    expect(await store.diff(a.manifest.id, a.version)).toContain('+<!doctype html><title>Hi</title><h1>Hello, world</h1>');
  });

  it('fails a patch written against an old version and returns the latest', async () => {
    const a = await store.create({ name: 'Page', type: 'html', files: { 'index.html': page } });
    await store.patch(a.manifest.id, { baseVersion: a.version, edits: [{ path: 'index.html', oldText: 'Hello', newText: 'Hi' }] });
    const err = await store
      .patch(a.manifest.id, { baseVersion: a.version, edits: [{ path: 'index.html', oldText: 'Hello', newText: 'Hey' }] })
      .catch((e) => e);
    expect(err).toBeInstanceOf(VersionConflictError);
    expect(err.current.files['index.html']).toContain('<h1>Hi</h1>');
  });

  it('serializes concurrent writes', async () => {
    const a = await store.create({ name: 'Counter', type: 'data', files: { 'data.json': '0' } });
    await Promise.all(
      Array.from({ length: 5 }, (_, i) => store.patch(a.manifest.id, { writes: [{ path: `f${i}.txt`, content: String(i) }] })),
    );
    const latest = await store.read(a.manifest.id);
    expect(Object.keys(latest.files).sort()).toEqual(['data.json', 'f0.txt', 'f1.txt', 'f2.txt', 'f3.txt', 'f4.txt']);
    expect(await store.history(a.manifest.id)).toHaveLength(6);
  });

  it('reverts to an earlier version as a new version', async () => {
    const a = await store.create({ name: 'Page', type: 'html', files: { 'index.html': page } });
    await store.patch(a.manifest.id, { writes: [{ path: 'extra.css', content: 'h1{}' }], edits: [{ path: 'index.html', oldText: 'Hello', newText: 'Bye' }] });
    const r = await store.revert(a.manifest.id, a.version);
    expect(r.files).toEqual(a.files);
    expect(await store.history(a.manifest.id)).toHaveLength(3);
  });

  it('commits edits made by hand before the next change', async () => {
    const a = await store.create({ name: 'Page', type: 'html', files: { 'index.html': page } });
    await writeFile(join(home.dir, 'exhibits', a.manifest.id, 'index.html'), '<h1>by hand</h1>');
    const r = await store.read(a.manifest.id);
    expect(r.files['index.html']).toBe('<h1>by hand</h1>');
    expect((await store.history(a.manifest.id))[0]).toMatchObject({ summary: 'Edit outside arteffect', agent: 'external' });
  });
});

describe('applyEdit', () => {
  it('requires a unique match unless replaceAll is set', () => {
    expect(() => applyEdit('a a', { path: 'f', oldText: 'a', newText: 'b' })).toThrow(/2 times/);
    expect(applyEdit('a a', { path: 'f', oldText: 'a', newText: 'b', replaceAll: true })).toBe('b b');
    expect(() => applyEdit('abc', { path: 'f', oldText: 'x', newText: 'y' })).toThrow(/not found/);
    expect(applyEdit('cost: X', { path: 'f', oldText: 'X', newText: '$& $1' })).toBe('cost: $& $1');
  });
});

describe('Workspace', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let repo: Awaited<ReturnType<typeof tempRepo>>;
  beforeEach(async () => {
    home = await tempHome();
    repo = await tempRepo();
  });
  afterEach(async () => {
    await home.cleanup();
    await repo.cleanup();
  });

  it('lists both stores and moves exhibits between them', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    const a = await ws.create({ name: 'Plan', type: 'markdown', files: { 'index.md': '# Plan' }, store: 'home' });
    const b = await ws.create({ name: 'Docs', type: 'markdown', files: { 'index.md': '# Docs' } });
    expect((await ws.list()).map((x) => [x.id, x.store]).sort()).toEqual([[a.manifest.id, 'home'], [b.manifest.id, 'repo']].sort());

    const moved = await ws.move(a.manifest.id, 'repo');
    expect(moved.store).toBe('repo');
    expect(ws.home.has(a.manifest.id)).toBe(false);
    expect((await ws.read(a.manifest.id)).files['index.md']).toBe('# Plan');
  });

  it('puts new exhibits in the repo\'s exhibits/ folder without touching its index or branches', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    await ws.create({ name: 'Docs', type: 'markdown', files: { 'index.md': '# Docs' } });
    const status = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: repo.dir, encoding: 'utf8' });
    expect(status.split('\n').filter(Boolean).sort()).toEqual(['?? exhibits/README.md', '?? exhibits/docs/exhibit.json', '?? exhibits/docs/index.md']);
    // Still no commit on the branch; the save went to the side ref.
    expect(() => execFileSync('git', ['log'], { cwd: repo.dir, stdio: 'pipe' })).toThrow();
    expect(execFileSync('git', ['log', '--format=%s', 'refs/exhibits/history'], { cwd: repo.dir, encoding: 'utf8' }).trim()).toBe('Create Docs');
  });

  it('keeps exhibits home outside a git repo, or when the config says so', async () => {
    const plain = await mkdtemp(join(tmpdir(), 'arteffect-plain-'));
    try {
      const ws = await Workspace.open({ repoPath: plain });
      expect(ws.repo).toBeUndefined();
      expect((await ws.create({ name: 'x', type: 'markdown', files: { 'index.md': 'x' } })).store).toBe('home');
      await expect(ws.create({ name: 'y', type: 'markdown', files: { 'index.md': 'y' }, store: 'repo' })).rejects.toThrow(/not in a git repository/);
      updateConfig({ defaultStore: 'home' });
      const inRepo = await Workspace.open({ repoPath: repo.dir });
      expect((await inRepo.create({ name: 'z', type: 'markdown', files: { 'index.md': 'z' } })).store).toBe('home');
    } finally {
      await rm(plain, { recursive: true, force: true });
    }
  });
});
