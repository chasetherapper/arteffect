import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultSessionDir, myPane, notePaneTouch, paneTouches, TOUCH_TTL_MS } from '../src/pane-env.js';
import { Workspace } from '../src/workspace.js';
import { addComment } from '../src/comments.js';
import { claimFeedback, noteRepo } from '../src/delivery.js';
import { markWorking } from '../src/activity.js';
import { withProgress } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

describe('which app shell a process runs in (D46)', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'arteffect-sess-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('reads the pane from a shell of ours, and ignores tty7’s and other terminals', async () => {
    const env = { TTY7_CONFIG_DIR: dir, TTY7_PANE: '7', HOME: dir };
    expect(myPane(env)).toBeUndefined(); // no marker: a tty7 pane, say
    await writeFile(join(dir, '.arteffect-session'), '');
    expect(myPane(env)).toBe(7);
    expect(myPane({ ...env, TTY7_PANE: 'x' })).toBeUndefined();
    expect(myPane({ HOME: dir })).toBeUndefined();
    // Our default dir counts even before the marker is there.
    expect(myPane({ HOME: '/h', XDG_DATA_HOME: '', TTY7_PANE: '3', TTY7_CONFIG_DIR: defaultSessionDir({ HOME: '/h' }) })).toBe(3);
    expect(defaultSessionDir({ ARTEFFECT_SESSION_DIR: '/s', HOME: '/h' })).toBe('/s');
  });

  it('remembers what each shell touched, for a while', async () => {
    await writeFile(join(dir, '.arteffect-session'), '');
    const home = join(dir, 'home');
    notePaneTouch(home, ['a', 'b'], { TTY7_CONFIG_DIR: dir, TTY7_PANE: '2' });
    notePaneTouch(home, ['b'], { TTY7_CONFIG_DIR: dir, TTY7_PANE: '5' });
    notePaneTouch(home, ['c'], { HOME: dir }); // not in a shell of ours: nothing
    expect(Object.fromEntries(Object.entries(paneTouches(home)).map(([k, v]) => [k, v.pane]))).toEqual({ a: 2, b: 5 });
    expect(paneTouches(home, Date.now() + TOUCH_TTL_MS + 1000)).toEqual({});
  });
});

describe('touches from agents in the app’s shells (D46)', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let proj: string;
  let sess: string;
  const saved: Record<string, string | undefined> = {};
  beforeEach(async () => {
    home = await tempHome();
    proj = await mkdtemp(join(tmpdir(), 'arteffect-proj-'));
    sess = await mkdtemp(join(tmpdir(), 'arteffect-sess-'));
    await writeFile(join(sess, '.arteffect-session'), '');
    for (const k of ['TTY7_CONFIG_DIR', 'TTY7_PANE']) saved[k] = process.env[k];
  });
  afterEach(async () => {
    for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v));
    await home.cleanup();
    await rm(proj, { recursive: true, force: true });
    await rm(sess, { recursive: true, force: true });
  });

  it('marks an exhibit an agent saved or took comments on from a shell, not a person’s save', async () => {
    const ws = await Workspace.open({ repoPath: proj });
    delete process.env.TTY7_CONFIG_DIR;
    const id = (await ws.create({ name: 'P', type: 'html', files: { 'index.html': 'x' }, provenance: { agent: 'claude-code' } })).manifest.id;
    expect(paneTouches(home.dir)).toEqual({});
    process.env.TTY7_CONFIG_DIR = sess;
    process.env.TTY7_PANE = '4';
    await ws.storeFor(id).patch(id, { writes: [{ path: 'index.html', content: 'y' }], provenance: { agent: 'person:chase' } });
    expect(paneTouches(home.dir)).toEqual({});
    await ws.storeFor(id).patch(id, { writes: [{ path: 'index.html', content: 'z' }], provenance: { agent: 'codex' } });
    expect(paneTouches(home.dir)[id].pane).toBe(4);
    process.env.TTY7_PANE = '9';
    await noteRepo(id, ws.repoPath);
    await addComment(ws, id, { body: 'hi', author: { kind: 'person', name: 'chase' } });
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(1);
    expect(paneTouches(home.dir)[id].pane).toBe(9);
  });

  it('names the shell an agent took a comment in, and the one it reports working from', async () => {
    const ws = await Workspace.open({ repoPath: proj });
    const id = (await ws.create({ name: 'P', type: 'html', files: { 'index.html': 'x' }, provenance: { agent: 'claude-code' } })).manifest.id;
    await noteRepo(id, ws.repoPath);
    const t = await addComment(ws, id, { body: 'hi', author: { kind: 'person', name: 'chase' } });
    const progress = async () => {
      const store = ws.storeFor(id);
      const [x] = await withProgress(home.dir, await store.comments(id), await store.history(id));
      return (x as { progress?: { state: string; pane?: number } }).progress;
    };
    process.env.TTY7_CONFIG_DIR = sess;
    process.env.TTY7_PANE = '3';
    await claimFeedback(ws, { agent: 'claude-code' });
    expect(await progress()).toMatchObject({ pane: 3 }); // picked, or changed: the create falls in the same second;
    process.env.TTY7_PANE = '6';
    await markWorking(t.id, 'claude-code', 'Looking');
    expect(await progress()).toMatchObject({ state: 'working', pane: 6 });
  });
});
