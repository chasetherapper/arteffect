import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { addComment, updateThread } from '../src/comments.js';
import { claimFeedback, noteRepo } from '../src/delivery.js';
import { markWorking, readActivity } from '../src/activity.js';
import { withProgress } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

const chase = { kind: 'person' as const, name: 'chase' };
const claude = { kind: 'agent' as const, name: 'claude-code' };

describe('comment progress', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let id: string;
  let proj: string;
  beforeEach(async () => {
    home = await tempHome();
    proj = await mkdtemp(join(tmpdir(), 'arteffect-proj-'));
    ws = await Workspace.open({ repoPath: proj });
    id = (await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' } })).manifest.id;
    await noteRepo(id, ws.repoPath);
  });
  afterEach(async () => {
    await home.cleanup();
    await rm(proj, { recursive: true, force: true });
  });

  const progress = async () => {
    const store = ws.storeFor(id);
    const [t] = await withProgress(home.dir, await store.comments(id), await store.history(id));
    return (t as { progress?: { state: string; agent?: string; note?: string } }).progress;
  };

  it('goes waiting, picked up, working, changed, then clears on the reply', async () => {
    const t = await addComment(ws, id, { body: 'Make it red', author: chase });
    expect(await progress()).toEqual({ state: 'waiting' });

    await claimFeedback(ws, { agent: 'claude-code' });
    expect(await progress()).toMatchObject({ state: 'picked', agent: 'claude-code' });

    await markWorking(t.id, 'claude-code', 'Changing the heading color');
    expect(await progress()).toMatchObject({ state: 'working', note: 'Changing the heading color' });

    await updateThread(ws, id, t.id, { author: claude, body: 'Red now', status: 'addressed' });
    expect(await readActivity()).toEqual({});
    expect(await progress()).toBeUndefined();
  });

  it('shows an agent edit made after the hand-over', async () => {
    await addComment(ws, id, { body: 'Make it red', author: chase });
    await claimFeedback(ws, { agent: 'codex' });
    await new Promise((r) => setTimeout(r, 1100));
    await ws.storeFor(id).patch(id, { writes: [{ path: 'index.html', content: '<h1 style="color:red">Hi</h1>' }], provenance: { agent: 'codex' } });
    expect(await progress()).toMatchObject({ state: 'changed', agent: 'codex' });
  });
});
