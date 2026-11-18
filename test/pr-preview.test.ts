import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findBrowser } from '../src/export.js';
import { decodePng, diffImages, encodePng, type Image } from '../src/png.js';
import { changedExhibits, COMMENT_MARKER, commentBody, pushPreviewFiles, renderChanges, upsertComment, type GitHubContext, type PreviewItem } from '../src/pr-preview.js';
import { tempRepo } from './helpers.js';

const solid = (width: number, height: number, rgba: [number, number, number, number]): Image => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width, height, data };
};

describe('png', () => {
  it('round-trips RGBA through encode and decode', () => {
    const img = solid(3, 2, [10, 20, 30, 255]);
    img.data.set([200, 100, 50, 128], 4);
    const back = decodePng(encodePng(img));
    expect(back.width).toBe(3);
    expect(back.height).toBe(2);
    expect([...back.data]).toEqual([...img.data]);
  });

  it('marks changed pixels and counts area only one image covers', () => {
    const a = solid(4, 4, [255, 255, 255, 255]);
    const b = solid(4, 4, [255, 255, 255, 255]);
    b.data.set([0, 0, 0, 255], 0);
    const same = diffImages(a, a);
    expect(same.changed).toBe(0);
    const d = diffImages(a, b);
    expect(d.changed).toBe(1);
    expect([...d.image.data.slice(0, 3)]).toEqual([230, 0, 140]);
    const bigger = diffImages(a, solid(4, 6, [255, 255, 255, 255]));
    expect(bigger.image.height).toBe(6);
    expect(bigger.changed).toBe(8);
  });

  it('ignores differences under the threshold', () => {
    const a = solid(2, 2, [100, 100, 100, 255]);
    expect(diffImages(a, solid(2, 2, [110, 100, 100, 255])).changed).toBe(0);
    expect(diffImages(a, solid(2, 2, [140, 100, 100, 255])).changed).toBe(4);
  });

  it('rejects files that are not PNG', () => {
    expect(() => decodePng(new TextEncoder().encode('hello world'))).toThrow(/Not a PNG/);
  });
});

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();

async function exhibit(repo: string, folder: string, id: string, body: string) {
  const dir = join(repo, 'exhibits', folder);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'exhibit.json'), JSON.stringify({ specVersion: '0.1', id, name: `Exhibit ${id}`, type: 'html', entry: 'index.html' }));
  await writeFile(join(dir, 'index.html'), `<!doctype html><body style="margin:0;background:${body}"><h1>${id}</h1></body>`);
}

describe('changedExhibits', () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const c of cleanups.splice(0)) await c(); });

  async function repoWithChanges() {
    const r = await tempRepo();
    cleanups.push(r.cleanup);
    await exhibit(r.dir, 'kept', 'kept', 'white');
    await exhibit(r.dir, 'edited', 'edited', 'white');
    await exhibit(r.dir, 'gone', 'gone', 'white');
    await writeFile(join(r.dir, 'exhibits', 'README.md'), '# Exhibits\n');
    await writeFile(join(r.dir, 'code.ts'), 'export {}\n');
    git(r.dir, 'add', '-A');
    git(r.dir, 'commit', '-qm', 'base');
    const base = git(r.dir, 'rev-parse', 'HEAD');
    await exhibit(r.dir, 'edited', 'edited', 'red');
    await exhibit(r.dir, 'fresh', 'fresh', 'white');
    await rm(join(r.dir, 'exhibits', 'gone'), { recursive: true });
    await writeFile(join(r.dir, 'exhibits', 'README.md'), '# Exhibits, changed\n');
    await mkdir(join(r.dir, 'exhibits', 'not-an-exhibit'));
    await writeFile(join(r.dir, 'exhibits', 'not-an-exhibit', 'notes.txt'), 'hi');
    git(r.dir, 'add', '-A');
    git(r.dir, 'commit', '-qm', 'head');
    return { dir: r.dir, base, head: git(r.dir, 'rev-parse', 'HEAD') };
  }

  it('finds added, removed and changed exhibits, and nothing else', async () => {
    const { dir, base, head } = await repoWithChanges();
    const changes = await changedExhibits(dir, base, head);
    expect(changes.map((c) => [c.folder, c.status])).toEqual([['edited', 'changed'], ['fresh', 'added'], ['gone', 'removed']]);
    const edited = changes[0];
    expect(new TextDecoder().decode(edited.before!.files['index.html'])).toContain('white');
    expect(new TextDecoder().decode(edited.after!.files['index.html'])).toContain('red');
    expect(edited.after!.manifest.id).toBe('edited');
  });

  it('finds nothing when no exhibit changed', async () => {
    const r = await tempRepo();
    cleanups.push(r.cleanup);
    await exhibit(r.dir, 'a', 'a', 'white');
    git(r.dir, 'add', '-A');
    git(r.dir, 'commit', '-qm', 'base');
    await writeFile(join(r.dir, 'code.ts'), 'export {}\n');
    git(r.dir, 'add', '-A');
    git(r.dir, 'commit', '-qm', 'head');
    expect(await changedExhibits(r.dir, 'HEAD~1', 'HEAD')).toEqual([]);
  });

  it.skipIf(!findBrowser())('draws both sides and a diff', { timeout: 60_000 }, async () => {
    const { dir, base, head } = await repoWithChanges();
    const items = await renderChanges(await changedExhibits(dir, base, head), { width: 320, height: 200 });
    const edited = items.find((i) => i.folder === 'edited')!;
    expect(edited.before?.png).toBeDefined();
    expect(edited.after?.png).toBeDefined();
    expect(edited.diff!.ratio).toBeGreaterThan(0.5);
    const fresh = items.find((i) => i.folder === 'fresh')!;
    expect(fresh.before).toBeUndefined();
    expect(fresh.after?.png).toBeDefined();
    expect(fresh.diff).toBeUndefined();
  });
});

describe('commentBody', () => {
  const png = Buffer.from('x');
  const items: PreviewItem[] = [
    { folder: 'a', status: 'changed', name: 'A | <b>', type: 'html', before: { png }, after: { png }, diff: { png, ratio: 0.25, sizeChanged: false } },
    { folder: 'b', status: 'added', name: 'B', type: 'svg', after: { error: 'boom' } },
  ];

  it('has the marker, before/after/diff images and errors', () => {
    const body = commentBody(items, { head: 'abcdef1234', dir: 'pr-1/abc', url: (p) => `https://x/${p}` });
    expect(body.startsWith(COMMENT_MARKER)).toBe(true);
    expect(body).toContain('https://x/pr-1/abc/a-before.png');
    expect(body).toContain('https://x/pr-1/abc/a-after.png');
    expect(body).toContain('https://x/pr-1/abc/a-diff.png');
    expect(body).toContain('25% of pixels changed');
    expect(body).toContain('A \\| \\<b\\>');
    expect(body).toContain('_new exhibit_');
    expect(body).toContain('Could not draw: boom');
  });

  it('says when nothing changed', () => {
    expect(commentBody([], { head: 'abcdef1234', dir: '', url: (p) => p })).toContain('No exhibits changed as of abcdef1');
  });
});

describe('upsertComment', () => {
  function fakeGitHub(existing: { id: number; body: string }[]) {
    const calls: { method: string; path: string; body?: any }[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      const path = url.replace('https://api.test', '');
      calls.push({ method: init.method!, path, body: init.body ? JSON.parse(init.body as string) : undefined });
      const json = init.method === 'GET' ? existing : { id: 99 };
      return new Response(JSON.stringify(json), { status: init.method === 'POST' ? 201 : 200 });
    }) as typeof globalThis.fetch;
    const ctx: GitHubContext = { repo: 'o/r', pr: 7, token: 't', api: 'https://api.test', fetch };
    return { ctx, calls };
  }

  it('creates the comment the first time', async () => {
    const { ctx, calls } = fakeGitHub([{ id: 1, body: 'unrelated' }]);
    expect(await upsertComment(ctx, `${COMMENT_MARKER} hi`, true)).toBe('created');
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /repos/o/r/issues/7/comments?per_page=100&page=1', 'POST /repos/o/r/issues/7/comments']);
  });

  it('edits the existing comment on a new push', async () => {
    const { ctx, calls } = fakeGitHub([{ id: 1, body: 'unrelated' }, { id: 5, body: `${COMMENT_MARKER} old` }]);
    expect(await upsertComment(ctx, `${COMMENT_MARKER} new`, true)).toBe('updated');
    expect(calls[1]).toEqual({ method: 'PATCH', path: '/repos/o/r/issues/comments/5', body: { body: `${COMMENT_MARKER} new` } });
  });

  it('posts nothing for a PR without exhibit changes', async () => {
    const { ctx, calls } = fakeGitHub([]);
    expect(await upsertComment(ctx, `${COMMENT_MARKER} none`, false)).toBe('none');
    expect(calls.map((c) => c.method)).toEqual(['GET']);
  });
});

describe('pushPreviewFiles', () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const c of cleanups.splice(0)) await c(); });

  it('commits images to a branch that builds on itself, without touching the checkout', async () => {
    const remote = await tempRepo();
    const work = await tempRepo();
    cleanups.push(remote.cleanup, work.cleanup);
    git(remote.dir, 'config', 'receive.denyCurrentBranch', 'ignore');
    await writeFile(join(work.dir, 'a.txt'), 'a');
    git(work.dir, 'add', '-A');
    git(work.dir, 'commit', '-qm', 'init');
    git(work.dir, 'remote', 'add', 'origin', remote.dir);
    const headBefore = git(work.dir, 'rev-parse', 'HEAD');

    const first = await pushPreviewFiles(work.dir, { 'pr-1/aaa/x-after.png': Buffer.from([1, 2, 3]) }, { branch: 'previews', message: 'one' });
    const second = await pushPreviewFiles(work.dir, { 'pr-1/bbb/x-after.png': Buffer.from([4, 5]) }, { branch: 'previews', message: 'two' });
    expect(git(remote.dir, 'rev-parse', 'refs/heads/previews')).toBe(second);
    expect(git(remote.dir, 'rev-parse', `${second}^`)).toBe(first);
    expect(git(remote.dir, 'ls-tree', '-r', '--name-only', second).split('\n')).toEqual(['pr-1/aaa/x-after.png', 'pr-1/bbb/x-after.png']);
    expect(git(work.dir, 'rev-parse', 'HEAD')).toBe(headBefore);
    expect(git(work.dir, 'status', '--porcelain')).toBe('');
  });
});
