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

  it('hands a reply on an addressed thread to the agent and reopens the thread', async () => {
    const t = await addComment(ws, id, { body: 'Make the logo red', author: chase });
    await claimFeedback(ws, { agent: 'opencode' });
    await updateThread(ws, id, t.id, { author: { kind: 'agent', name: 'opencode' }, body: 'Done', status: 'addressed' });
    const after = await updateThread(ws, id, t.id, { author: chase, body: 'Now on every artboard @OpenCode' });
    expect(after.status).toBe('open');
    const h = await claimFeedback(ws, { agent: 'opencode' });
    expect(h.count).toBe(1);
  });

  it('still hands over a reply saved on an addressed thread before replies reopened it', async () => {
    const t = await addComment(ws, id, { body: 'Make the logo red', author: chase });
    await claimFeedback(ws, { agent: 'opencode' });
    await updateThread(ws, id, t.id, { author: { kind: 'agent', name: 'opencode' }, body: 'Done', status: 'addressed' });
    // As an older build saved it: the person's reply, with the thread left addressed.
    await ws.storeFor(id).updateComments(id, 'reply', { agent: 'person:chase' }, (threads) => {
      const x = threads.find((y) => y.id === t.id)!;
      x.messages.push({ id: 'abc123', author: chase, body: 'Every artboard @OpenCode', at: new Date().toISOString() });
      return x;
    });
    expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(0);
    expect((await claimFeedback(ws, { agent: 'opencode' })).count).toBe(1);
  });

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

describe('one name per person', () => {
  it('shows older comments under any of their names as today\'s name', async () => {
    const { asMe } = await import('../src/viewer/server.js');
    const t = { id: 't', status: 'open', messages: [
      { id: 'a', author: { kind: 'person', name: 'chaseballard' }, body: 'make the logo red', at: '2026-11-05T00:00:00Z' },
      { id: 'b', author: { kind: 'agent', name: 'chaseballard' }, body: 'done', at: '2026-11-13T00:00:00Z' },
      { id: 'c', author: { kind: 'person', name: 'Dana' }, body: 'nice', at: '2026-11-14T00:00:00Z' },
    ] } as never;
    const [out] = asMe([t], new Set(['chaseballard', 'chasetherapper']), 'chasetherapper');
    expect(out.messages.map((m) => m.author.name)).toEqual(['chasetherapper', 'chaseballard', 'Dana']);
  });
});
