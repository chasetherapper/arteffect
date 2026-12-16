import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { assertConformance, checkConformance, formatConformance } from '../src/conformance.js';
import { Workspace } from '../src/workspace.js';
import { addComment, decideThread, updateThread } from '../src/comments.js';
import { HISTORY_REF } from '../src/store.js';
import { tempHome, tempRepo } from './helpers.js';

const ROOT = join(import.meta.dirname, '..');
const FIXTURES = join(import.meta.dirname, 'fixtures', 'conformance');
const chase = { kind: 'person' as const, name: 'chase' };
const claude = { kind: 'agent' as const, name: 'claude-code' };

const errors = (r: Awaited<ReturnType<typeof checkConformance>>) => r.issues.filter((i) => i.level === 'error').map((i) => `${i.where}: ${i.message}`);

describe('conformance: fixtures', () => {
  it('passes on the example exhibits', async () => {
    const r = await assertConformance(join(ROOT, 'examples'), { warnings: true });
    expect(r.exhibits).toBeGreaterThanOrEqual(7);
  });

  it('passes on the valid fixtures with no warnings', async () => {
    const r = await assertConformance(join(FIXTURES, 'valid'), { warnings: true });
    expect(r).toMatchObject({ layout: 'folder', exhibits: 4, ok: true });
    const c = await assertConformance(join(FIXTURES, 'valid', 'comments.json'), { warnings: true });
    expect(c).toMatchObject({ layout: 'comments', threads: 4, ok: true });
  });

  const cases = readdirSync(join(FIXTURES, 'invalid')).sort();
  it('has invalid fixtures', () => expect(cases.length).toBeGreaterThanOrEqual(20));

  for (const name of cases) {
    it(`fails on invalid/${name} with a clear message`, async () => {
      const dir = join(FIXTURES, 'invalid', name);
      const { errors: expected } = JSON.parse(await readFile(join(dir, 'expect.json'), 'utf8')) as { errors: string[] };
      const files = await readdir(dir);
      const target = files.includes('comments.json') ? join(dir, 'comments.json') : dir;
      const r = await checkConformance(target);
      expect(r.ok).toBe(false);
      const found = errors(r).join('\n');
      for (const e of expected) expect(found).toContain(e);
      await expect(assertConformance(target)).rejects.toThrow(expected[0]);
    });
  }

  it('formats a report people can read', async () => {
    const r = await checkConformance(join(FIXTURES, 'invalid', 'missing-entry-file'));
    expect(formatConformance(r)).toBe('error   exhibits/a/exhibit.json: entry: file "index.html" is missing\n\nDoes not conform to exhibits/ format 0.1 (folder: 1 exhibit; 1 error)');
  });
});

describe('conformance: stores arteffect writes', () => {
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

  /** A store with a few exhibits and every kind of comment thread. */
  async function fill(ws: Workspace, store: 'home' | 'repo') {
    const page = (await ws.create({ name: 'Report', files: { 'index.html': '<p class="lede">Revenue grew 4%.</p>\n' }, store })).manifest.id;
    await ws.create({ name: 'Notes', type: 'markdown', files: { 'index.md': '# Notes\n' }, store });
    await addComment(ws, page, { body: 'Nice', author: chase });
    const q = await addComment(ws, page, { body: 'Is 4% right?', author: claude, type: 'question', severity: 'high', target: 'the lede' });
    await updateThread(ws, page, q.id, { author: chase, body: 'Yes', status: 'addressed' });
    const p = await addComment(ws, page, { body: 'Use the exact figure', author: claude, proposal: { path: 'index.html', oldText: 'Revenue grew 4%.', newText: 'Revenue grew 4.2%.' } });
    await decideThread(ws, page, p.id, { outcome: 'approve', author: chase });
    return page;
  }

  it('passes on a repo exhibits/ folder and its history ref', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    await fill(ws, 'repo');
    const r = await assertConformance(repo.dir, { warnings: true });
    expect(r).toMatchObject({ layout: 'repo', exhibits: 2, threads: 3, history: HISTORY_REF });
    expect(r.saves).toBeGreaterThan(2);
    // Pointing at exhibits/ itself finds the same repo.
    expect((await checkConformance(join(repo.dir, 'exhibits'))).history).toBe(HISTORY_REF);
  });

  it('passes on the home store', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    await fill(ws, 'home');
    const r = await assertConformance(home.dir, { warnings: true });
    expect(r).toMatchObject({ layout: 'store', exhibits: 2, threads: 3, history: 'history' });
  });

  it('fails when the history breaks the spec', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    const id = await fill(ws, 'repo');
    const git = (args: string[], input?: string) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo.dir, input, encoding: 'utf8' }).trim();
    // A thread pinned to a version that isn't a save, a manifest whose id differs from its
    // history key, and a save with no Arteffect-Exhibit trailer, all in one commit.
    const comments = JSON.parse(git(['show', `${HISTORY_REF}:comments/${id}.json`]));
    comments.threads[0].version = 'f'.repeat(40);
    const manifest = JSON.parse(git(['show', `${HISTORY_REF}:exhibits/${id}/exhibit.json`]));
    manifest.id = 'someone-else';
    const index = join(repo.dir, '.git', 'conformance-index');
    const env = { ...process.env, GIT_INDEX_FILE: index };
    const run = (args: string[], input?: string) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo.dir, input, env, encoding: 'utf8' }).trim();
    run(['read-tree', HISTORY_REF]);
    const blob = (s: string) => run(['hash-object', '-w', '--stdin'], s);
    run(['update-index', '--cacheinfo', `100644,${blob(JSON.stringify(comments))},comments/${id}.json`]);
    run(['update-index', '--cacheinfo', `100644,${blob(JSON.stringify(manifest))},exhibits/${id}/exhibit.json`]);
    run(['update-index', '--add', '--cacheinfo', `100644,${blob('x')},stray.txt`]);
    const tree = run(['write-tree']);
    const commit = run(['commit-tree', tree, '-p', HISTORY_REF, '-m', 'Hand-made save']);
    git(['update-ref', HISTORY_REF, commit]);
    await rm(index, { force: true });

    const alias = join(home.dir, 'linked-repo');
    await symlink(repo.dir, alias, 'dir');
    const r = await checkConformance(alias);
    expect(r).toMatchObject({ ok: false, layout: 'repo', history: HISTORY_REF });
    const found = errors(r).join('\n');
    expect(found).toContain(`${HISTORY_REF}:comments/${id}.json: threads[0]`);
    expect(found).toContain(`.version: "${'f'.repeat(40)}" is not a save in ${HISTORY_REF}`);
    expect(found).toContain(`${HISTORY_REF}:exhibits/${id}/exhibit.json: id is "someone-else" but history keys it as "${id}"`);
    expect(found).toContain(`${HISTORY_REF}@${commit.slice(0, 12)}: save has no Arteffect-Exhibit trailer`);
    expect(r.issues.find((i) => i.where === `${HISTORY_REF}:stray.txt`)?.level).toBe('warning');
  });

  it('fails when a store folder is not named by its id', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    const id = (await ws.create({ name: 'Report', files: { 'index.html': '<p>x</p>\n' }, store: 'home' })).manifest.id;
    const file = join(home.dir, 'exhibits', id, 'exhibit.json');
    const m = JSON.parse(await readFile(file, 'utf8'));
    await writeFile(file, JSON.stringify({ ...m, id: 'renamed' }));
    const found = errors(await checkConformance(home.dir)).join('\n');
    expect(found).toContain(`exhibits/${id}/exhibit.json: id: "renamed" but the folder is named "${id}"`);
  });
});
