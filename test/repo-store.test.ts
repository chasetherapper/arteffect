import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.js';
import { Workspace } from '../src/workspace.js';
import { addComment, listFeedback } from '../src/comments.js';
import * as git from '../src/git.js';
import { migrateRepo, share, shareStatus, unshare } from '../src/repo-history.js';
import { findExhibitRepos, repoHasExhibits } from '../src/repos.js';
import { tempHome, tempRepo } from './helpers.js';

const gitOut = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const md = (text: string) => ({ 'index.md': text });

describe('repo store (exhibits/ folder + refs/exhibits/history)', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let repo: Awaited<ReturnType<typeof tempRepo>>;
  beforeEach(async () => {
    home = await tempHome();
    repo = await tempRepo();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await home.cleanup();
    await repo.cleanup();
  });

  it('names folders after the exhibit, keeps the id in exhibit.json, and writes a README', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    const a = await ws.create({ name: 'Launch dashboard', type: 'markdown', files: md('# A') });
    const b = await ws.create({ name: 'Launch dashboard', type: 'markdown', files: md('# B') });
    const manifest = JSON.parse(await readFile(join(repo.dir, 'exhibits', 'launch-dashboard', 'exhibit.json'), 'utf8'));
    expect(manifest.id).toBe(a.manifest.id);
    expect(JSON.parse(await readFile(join(repo.dir, 'exhibits', 'launch-dashboard-2', 'exhibit.json'), 'utf8')).id).toBe(b.manifest.id);
    expect(await readFile(join(repo.dir, 'exhibits', 'README.md'), 'utf8')).toMatch(/one folder with an `exhibit.json`/);
  });

  it('records each save on the side ref with who made it and the branch', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    const a = await ws.create({ name: 'Plan', type: 'markdown', files: md('# v1'), provenance: { agent: 'claude-code', model: 'm', task: 'draft it' } });
    await ws.repo!.patch(a.manifest.id, { edits: [{ path: 'index.md', oldText: 'v1', newText: 'v2' }], provenance: { agent: 'codex' } });
    const h = await ws.repo!.history(a.manifest.id);
    expect(h.map((x) => x.agent)).toEqual(['codex', 'claude-code']);
    expect(h[1]).toMatchObject({ model: 'm', task: 'draft it' });
    const branch = gitOut(repo.dir, 'symbolic-ref', '--short', 'HEAD');
    expect(h[0].branch).toBe(branch);
    expect(await ws.repo!.diff(a.manifest.id, h[1].version)).toContain('+# v2');
    // The repo's own index stays empty: nothing was staged for the person.
    expect(gitOut(repo.dir, 'ls-files')).toBe('');
  });

  it('keeps working when the person commits exhibits/ and switches branches', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    const a = await ws.create({ name: 'Plan', type: 'markdown', files: md('# v1') });
    execFileSync('git', ['add', 'exhibits'], { cwd: repo.dir });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'Add plan'], { cwd: repo.dir });
    await ws.repo!.patch(a.manifest.id, { writes: [{ path: 'index.md', content: '# v2' }] });
    expect(gitOut(repo.dir, 'status', '--porcelain')).toBe('M exhibits/plan/index.md');
    // Checking out the committed file brings back v1, which reads as a new save.
    execFileSync('git', ['checkout', '--', 'exhibits'], { cwd: repo.dir });
    expect((await ws.read(a.manifest.id)).files['index.md']).toBe('# v1');
    const h = await ws.repo!.history(a.manifest.id);
    expect(h.map((x) => x.summary)).toEqual([`Files match ${h[2].version.slice(0, 12)} again (checkout or pull)`, 'Update Plan', 'Create Plan']);
  });

  it('follows an exhibit through a folder rename, and picks up exhibits other tools made', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    const a = await ws.create({ name: 'Plan', type: 'markdown', files: md('# Plan') });
    await rename(join(repo.dir, 'exhibits', 'plan'), join(repo.dir, 'exhibits', 'q3-plan'));
    expect((await ws.read(a.manifest.id)).files['index.md']).toBe('# Plan');
    expect(await ws.repo!.history(a.manifest.id)).toHaveLength(1);

    // An agent without arteffect follows the README.
    const dir = join(repo.dir, 'exhibits', 'notes');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'exhibit.json'), JSON.stringify({ specVersion: '0.1', id: 'notes', name: 'Notes', type: 'markdown', entry: 'index.md' }));
    await writeFile(join(dir, 'index.md'), '# Notes');
    expect((await ws.list()).map((x) => x.id).sort()).toEqual([a.manifest.id, 'notes'].sort());
    const notes = await ws.read('notes');
    expect(notes.manifest.name).toBe('Notes');
    expect((await ws.repo!.history('notes'))[0].summary).toBe('Add notes (made outside arteffect)');
  });

  it('keeps comments on the side ref, out of the working tree', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    const a = await ws.create({ name: 'Plan', type: 'markdown', files: md('# Plan') });
    await addComment(ws, a.manifest.id, { body: 'tighten this', author: { kind: 'person', name: 'chase' } });
    expect((await ws.repo!.comments(a.manifest.id)).map((t) => t.messages[0].body)).toEqual(['tighten this']);
    expect(existsSync(join(repo.dir, 'comments'))).toBe(false);
    expect(gitOut(repo.dir, 'show', `refs/exhibits/history:comments/${a.manifest.id}.json`)).toContain('tighten this');
    // A comment isn't an exhibit version.
    expect(await ws.repo!.history(a.manifest.id)).toHaveLength(1);
    expect((await ws.read(a.manifest.id)).version).toBe((await ws.repo!.history(a.manifest.id))[0].version);
  });

  it('walks history once per tip, while reading names and unversioned exhibits from disk', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    const store = ws.repo!;
    const a = await ws.create({ id: 'a', name: 'First', files: md('# First') });
    const b = await ws.create({ id: 'b', name: 'Second', files: md('# Second') });
    await addComment(ws, 'a', { author: { kind: 'person', name: 'Sam' }, body: 'Hi' });
    const log = vi.spyOn(git, 'gitIn');
    expect(await store.list()).toMatchObject([
      { id: 'a', version: a.version, updatedAt: gitOut(repo.dir, 'show', '-s', '--format=%aI', a.version) },
      { id: 'b', version: b.version, updatedAt: gitOut(repo.dir, 'show', '-s', '--format=%aI', b.version) },
    ]);
    const path = join(store.exhibitsDir, 'first', 'exhibit.json');
    await writeFile(path, JSON.stringify({ ...a.manifest, name: 'Renamed' }));
    expect((await store.list())[0]).toMatchObject({ name: 'Renamed', version: a.version });
    expect(log.mock.calls.filter(([, args]) => args[0] === 'log')).toHaveLength(1);

    const dir = join(store.exhibitsDir, 'new');
    await mkdir(dir);
    const file = join(dir, 'exhibit.json');
    await writeFile(file, JSON.stringify({ id: 'c', name: 'Untracked', entry: 'index.md' }));
    expect((await store.list())[2]).toMatchObject({ id: 'c', version: '', updatedAt: (await stat(file)).mtime.toISOString() });
    const writer = await Store.openRepo(repo.dir);
    const changed = await writer.patch('b', { writes: [{ path: 'index.md', content: '# New' }] });
    expect((await store.list())[1].version).toBe(changed.version);
  });

  it('reads feedback in one batch per repo, with missing comment files and a home exhibit', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    const author = { kind: 'person' as const, name: 'Sam' };
    await ws.create({ id: 'a', name: 'No comments', files: md('# A') });
    await ws.create({ id: 'b', name: 'Repo', files: md('# B') });
    await ws.create({ id: 'c', name: 'Home', files: md('# C'), store: 'home' });
    const c = await addComment(ws, 'c', { author, body: 'One' });
    const b = await addComment(ws, 'b', { author, body: 'Two' });
    const calls = vi.spyOn(git, 'gitIn');
    const batches = vi.spyOn(git, 'gitInBytes');
    expect(await listFeedback(ws)).toEqual([
      { ...c, exhibit: { id: 'c', name: 'Home', store: 'home' } },
      { ...b, exhibit: { id: 'b', name: 'Repo', store: 'repo' } },
    ]);
    expect(calls).not.toHaveBeenCalled();
    expect(batches).toHaveBeenCalledTimes(1);
    expect((await listFeedback(ws, { id: 'b' })).map((t) => t.id)).toEqual([b.id]);
    expect(batches).toHaveBeenCalledTimes(2);
    expect(batches.mock.calls[1][2]?.input?.toString().split('\n').filter(Boolean)).toHaveLength(1);
    await expect(listFeedback(ws, { id: 'missing' })).rejects.toThrow(/No exhibit/);
  });

  it('migrates a pre-standard .arteffect/ store, keeping versions and comments', async () => {
    const legacy = await Store.open(join(repo.dir, '.arteffect'), 'repo');
    const a = await legacy.create({ name: 'Old plan', type: 'markdown', files: md('# v1') });
    const v2 = await legacy.patch(a.manifest.id, { writes: [{ path: 'index.md', content: '# v2' }] });
    await legacy.updateComments(a.manifest.id, 'Comment', undefined, (threads, version) => {
      threads.push({ id: 'abc', status: 'open', version, messages: [{ id: 'm1', author: { kind: 'person', name: 'c' }, body: 'hi', at: new Date().toISOString() }], createdAt: '', updatedAt: '' });
    });
    // Until it's migrated, the repo keeps using the old store.
    expect((await Workspace.open({ repoPath: repo.dir })).repo!.layout).toBe('store');

    const r = await migrateRepo(repo.dir);
    expect(r.moved).toEqual([a.manifest.id]);
    const ws = await Workspace.open({ repoPath: repo.dir });
    expect(ws.repo!.layout).toBe('repo');
    const snap = await ws.read(a.manifest.id);
    expect(snap.files['index.md']).toBe('# v2');
    expect(snap.version).toBe(v2.version);
    expect(await ws.repo!.history(a.manifest.id)).toHaveLength(2);
    expect((await ws.repo!.comments(a.manifest.id))[0].messages[0].body).toBe('hi');
  });

  it('shares history through a remote only when asked, and merges two clones\' saves', async () => {
    const bare = await mkdtemp(join(tmpdir(), 'arteffect-remote-'));
    const other = await mkdtemp(join(tmpdir(), 'arteffect-clone-'));
    const run = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdio: 'pipe' });
    try {
      run(bare, 'init', '--quiet', '--bare');
      run(repo.dir, 'commit', '--quiet', '--allow-empty', '-m', 'init');
      run(repo.dir, 'remote', 'add', 'origin', bare);
      run(repo.dir, 'push', '--quiet', 'origin', 'HEAD');

      const ws = await Workspace.open({ repoPath: repo.dir });
      const a = await ws.create({ name: 'Plan', type: 'markdown', files: md('# Plan') });
      const b = await ws.create({ name: 'Spec', type: 'markdown', files: md('# Spec') });
      // Local by default: a plain push leaves the history behind.
      run(repo.dir, 'push', '--quiet', 'origin', 'HEAD');
      expect(gitOut(bare, 'for-each-ref', 'refs/exhibits')).toBe('');

      expect(await share(repo.dir)).toEqual({ changed: true, addedHead: true });
      expect((await shareStatus(repo.dir)).shared).toBe(true);
      run(repo.dir, 'push', '--quiet');
      expect(gitOut(bare, 'for-each-ref', '--format=%(refname)', 'refs/exhibits')).toBe('refs/exhibits/history');

      // A teammate's clone fetches it, comments on one exhibit and changes the other.
      run(other, 'clone', '--quiet', bare, '.');
      await share(other);
      run(other, 'fetch', '--quiet');
      await cpExhibits(repo.dir, other);
      const theirs = await Workspace.open({ repoPath: other });
      expect(await theirs.repo!.history(a.manifest.id)).toHaveLength(1);
      await addComment(theirs, a.manifest.id, { body: 'from teammate', author: { kind: 'person', name: 'sam' } });
      await theirs.repo!.patch(b.manifest.id, { writes: [{ path: 'index.md', content: '# Spec v2' }] });
      run(other, 'push', '--quiet');

      // Meanwhile this clone comments too; then fetches and folds both together.
      await addComment(ws, a.manifest.id, { body: 'from me', author: { kind: 'person', name: 'chase' } });
      run(repo.dir, 'fetch', '--quiet');
      const again = await Workspace.open({ repoPath: repo.dir });
      expect((await again.repo!.comments(a.manifest.id)).map((t) => t.messages[0].body).sort()).toEqual(['from me', 'from teammate']);
      const listed = await again.repo!.list();
      expect(listed.find((e) => e.id === b.manifest.id)?.version).toBe(b.version);
      // Their save shows in History, but the files here (not pulled yet) stay the latest version.
      expect((await again.repo!.history(b.manifest.id)).map((h) => h.summary)).toEqual(['Update Spec', 'Create Spec']);
      expect((await again.read(b.manifest.id)).files['index.md']).toBe('# Spec');
      expect(gitOut(repo.dir, 'log', '-1', '--format=%s', 'refs/exhibits/history')).toBe('Merge exhibit history from origin');
      // Once the branch brings their file, that's recorded as matching their save.
      const theirSave = (await again.repo!.history(b.manifest.id))[0].version;
      await writeFile(join(repo.dir, 'exhibits', 'spec', 'index.md'), '# Spec v2');
      expect((await again.read(b.manifest.id)).files['index.md']).toBe('# Spec v2');
      expect((await again.repo!.history(b.manifest.id))[0].summary).toBe(`Files match ${theirSave.slice(0, 12)} again (checkout or pull)`);

      await unshare(repo.dir);
      expect(gitOut(repo.dir, 'config', '--get-all', 'remote.origin.fetch')).toBe('+refs/heads/*:refs/remotes/origin/*');
      expect(() => gitOut(repo.dir, 'config', '--get-all', 'remote.origin.push')).toThrow();
    } finally {
      await rm(bare, { recursive: true, force: true });
      await rm(other, { recursive: true, force: true });
    }
  });

  it('finds repos with exhibits under a code folder', async () => {
    const root = await mkdtemp(join(tmpdir(), 'arteffect-code-'));
    try {
      for (const n of ['a', 'b', 'nested/c']) execFileSync('git', ['init', '--quiet', join(root, n)]);
      await mkdir(join(root, 'b', 'exhibits', 'x'), { recursive: true });
      await writeFile(join(root, 'b', 'exhibits', 'x', 'exhibit.json'), '{}');
      await mkdir(join(root, 'nested', 'c', 'exhibits', 'y'), { recursive: true });
      await writeFile(join(root, 'nested', 'c', 'exhibits', 'y', 'exhibit.json'), '{}');
      await mkdir(join(root, 'a', 'exhibits', 'photos'), { recursive: true });
      expect(findExhibitRepos([root])).toEqual([join(root, 'b'), join(root, 'nested', 'c')]);
      const ws = await Workspace.open({ repoPath: repo.dir });
      await ws.addRepos(findExhibitRepos([root]));
      expect(ws.repoStores().map((s) => s.repoRoot)).toHaveLength(3);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("leaves a repo's linked worktrees out of the scan", async () => {
    const root = await mkdtemp(join(tmpdir(), 'arteffect-code-'));
    try {
      const main = join(root, 'main');
      execFileSync('git', ['init', '--quiet', main]);
      await mkdir(join(main, 'exhibits', 'x'), { recursive: true });
      await writeFile(join(main, 'exhibits', 'x', 'exhibit.json'), '{}');
      execFileSync('git', ['-C', main, 'add', '.']);
      execFileSync('git', ['-C', main, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '-m', 'x']);
      execFileSync('git', ['-C', main, 'worktree', 'add', '--quiet', '--detach', join(root, 'review')]);
      expect(findExhibitRepos([root])).toEqual([main]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

/** The working-tree side: the teammate's clone checks out the exhibit files (as if committed). */
async function cpExhibits(from: string, to: string) {
  const { cp } = await import('node:fs/promises');
  await cp(join(from, 'exhibits'), join(to, 'exhibits'), { recursive: true });
}

describe('a git repo at the home folder', () => {
  it('is not read as an old repo store, so home exhibits list once', async () => {
    const repo = await tempRepo();
    const prevHome = process.env.ARTEFFECT_HOME;
    const prevConfig = process.env.ARTEFFECT_CONFIG;
    // The home store is <repo>/.arteffect, as ~/.arteffect is when ~ is a git repo.
    process.env.ARTEFFECT_HOME = join(repo.dir, '.arteffect');
    process.env.ARTEFFECT_CONFIG = join(repo.dir, 'test-config.json');
    try {
      const ws = await Workspace.open();
      const a = await ws.create({ name: 'Check', type: 'markdown', files: md('# hi'), store: 'home' });
      expect(repoHasExhibits(repo.dir)).toBe(false);
      await ws.addRepos([repo.dir]);
      const listed = (await ws.list()).filter((x) => x.id === a.manifest.id);
      expect(listed).toHaveLength(1);
      expect(ws.repoStores().every((s) => s.root !== ws.home.root)).toBe(true);
    } finally {
      if (prevHome === undefined) delete process.env.ARTEFFECT_HOME;
      else process.env.ARTEFFECT_HOME = prevHome;
      if (prevConfig === undefined) delete process.env.ARTEFFECT_CONFIG;
      else process.env.ARTEFFECT_CONFIG = prevConfig;
      await repo.cleanup();
    }
  });
});
