import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { existsSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { readConfig } from '../src/config.js';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

const md = (s: string) => ({ 'index.md': s });

/** A code folder holding one git repo with one exhibit in it. */
async function codeFolder(name: string) {
  const root = await mkdtemp(join(tmpdir(), 'arteffect-code-'));
  const repo = join(root, name);
  await mkdir(repo);
  execFileSync('git', ['init', '--quiet', repo]);
  const ws = await Workspace.open({ repoPath: repo });
  await ws.create({ name: `${name} notes`, type: 'markdown', files: md('# Notes'), store: 'repo' });
  return { root, repo };
}

describe('library folders in Settings', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let viewer: Viewer | undefined;
  const cleanup: string[] = [];
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`${viewer!.url}${path}`, { method: 'POST', headers: { 'x-arteffect': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as any };
  };

  beforeEach(async () => {
    home = await tempHome();
  });
  afterEach(async () => {
    await viewer?.close();
    viewer = undefined;
    await Promise.all(cleanup.splice(0).map((d) => rm(d, { recursive: true, force: true })));
    await home.cleanup();
  });

  it('adds and removes code folders in place, and the library follows', async () => {
    const a = await codeFolder('alpha');
    const b = await codeFolder('beta');
    cleanup.push(a.root, b.root);
    viewer = await startViewer(await Workspace.open(), { port: 0 });

    let r = await post('/api/setup/roots', { roots: [a.root, b.root] });
    expect(r.status).toBe(200);
    expect(r.body.added).toBe(2);
    expect(readConfig().scanRoots).toHaveLength(2);
    expect(r.body.library.repos.map((x: any) => x.name).sort()).toEqual(['alpha', 'beta']);
    expect(r.body.setup.roots.filter((x: any) => x.selected)).toHaveLength(2);

    r = await post('/api/setup/roots', { roots: [a.root] });
    expect(r.body.removed).toBe(1);
    expect(r.body.library.repos.map((x: any) => x.name)).toEqual(['alpha']);
    expect(r.body.library.exhibits.map((x: any) => x.name)).toEqual(['alpha notes']);

    expect((await post('/api/setup/roots', { roots: [join(a.root, 'nope')] })).status).toBe(400);
  });

  // A scan root typed as ~/Projects when the folder is ~/projects (macOS disks ignore case)
  // must still list the repo as spelled on disk, or the app's shells (which report the
  // on-disk path) land in a second section of the same name.
  it('lists a repo by its on-disk path when the scan root is typed in another case', async (ctx) => {
    const a = await codeFolder('alpha');
    cleanup.push(a.root);
    const typed = join(dirname(a.root), basename(a.root).toUpperCase());
    if (!existsSync(typed)) ctx.skip(); // a case-sensitive disk: nothing to merge
    viewer = await startViewer(await Workspace.open(), { port: 0 });

    const r = await post('/api/setup/roots', { roots: [typed] });
    expect(r.status).toBe(200);
    const onDisk = realpathSync.native(a.repo);
    expect(r.body.library.repos.map((x: any) => x.path)).toEqual([onDisk]);
    expect(r.body.library.exhibits.map((x: any) => x.repo)).toEqual([onDisk]);
  });

  it('drops a deleted repo on Rescan, without a restart', async () => {
    const a = await codeFolder('alpha');
    cleanup.push(a.root);
    viewer = await startViewer(await Workspace.open(), { port: 0 });
    await post('/api/setup/roots', { roots: [a.root] });

    await rm(a.repo, { recursive: true, force: true });
    const r = await post('/api/repos/rescan', {});
    expect(r.body).toMatchObject({ added: 0, removed: 1 });
    expect(r.body.repos).toEqual([]);
    expect(r.body.exhibits).toEqual([]);
  });
});
