import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { Workspace } from '../src/workspace.js';
import { addComment, decideThread, listFeedback, updateThread } from '../src/comments.js';
import { claimFeedback, noteRepo } from '../src/delivery.js';
import { watchFeedback, type FeedbackEvent } from '../src/channel.js';
import { createServer, formatThread, tagOf } from '../src/mcp.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { textOf } from '../src/store.js';
import { tempHome } from './helpers.js';

const files = { 'index.html': '<h1>Quarterly report</h1>\n<p class="lede">Revenue grew 4%.</p>\n' };
const chase = { kind: 'person' as const, name: 'chase' };
const claude = { kind: 'agent' as const, name: 'claude-code' };
const fix = { path: 'index.html', oldText: 'Revenue grew 4%.', newText: 'Revenue grew 4.2%.' };

describe('typed comments', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let proj: string;
  let ws: Workspace;
  let id: string;
  beforeEach(async () => {
    home = await tempHome();
    proj = await mkdtemp(join(tmpdir(), 'arteffect-proj-'));
    ws = await Workspace.open({ repoPath: proj });
    id = (await ws.create({ name: 'Report', type: 'html', files })).manifest.id;
    await noteRepo(id, ws.repoPath);
  });
  afterEach(async () => {
    await home.cleanup();
    await rm(proj, { recursive: true, force: true });
  });

  it('keeps old untyped threads as plain comments and stores typed fields', async () => {
    const plain = await addComment(ws, id, { body: 'Nice', author: chase });
    expect(plain).not.toHaveProperty('type');
    const q = await addComment(ws, id, { body: 'Is 4% right?', author: claude, type: 'question', severity: 'high', target: 'the lede' });
    expect(q).toMatchObject({ type: 'question', severity: 'high', target: 'the lede' });
    const p = await addComment(ws, id, { body: 'Use the exact figure', author: claude, proposal: fix });
    expect(p).toMatchObject({ type: 'proposal', schema: 'proposal@1', proposal: fix });
    expect(q.schema).toBe('question@1');
    expect(plain).not.toHaveProperty('schema');
    await expect(addComment(ws, id, { body: 'x', author: chase, type: 'nope' as never })).rejects.toThrow(/Unknown comment type/);
    await expect(addComment(ws, id, { body: 'x', author: claude, proposal: { ...fix, oldText: 'missing' } })).rejects.toThrow(/not found/);
    await expect(addComment(ws, id, { body: 'x', author: claude, proposal: { ...fix, path: 'nope.html' } })).rejects.toThrow(/not a file/);
    const text = formatThread({ ...p, exhibit: { id, name: 'Report', store: 'home' } });
    expect(text).toContain('proposal');
    expect(text).toContain('Proposed edit to index.html');
    expect(text).toContain('Claude Code: Use the exact figure');
  });

  it('records who resolved a thread, and forgets it when the thread reopens', async () => {
    const t = await addComment(ws, id, { body: 'Tighten the lede', author: chase });
    const done = await updateThread(ws, id, t.id, { author: chase, status: 'resolved' });
    expect(done.resolved).toMatchObject({ by: chase });
    expect(typeof done.resolved?.at).toBe('string');
    const again = await updateThread(ws, id, t.id, { author: chase, status: 'open' });
    expect(again).not.toHaveProperty('resolved');
    const q = await addComment(ws, id, { body: 'Is 4% right?', author: claude, type: 'question' });
    const { thread } = await decideThread(ws, id, q.id, { outcome: 'approve', author: chase });
    expect(thread.resolved).toMatchObject({ by: chase });
  });

  it('approving a proposal applies its edit as a new version and hands the outcome to the agent', async () => {
    const t = await addComment(ws, id, { body: 'Use the exact figure', author: claude, proposal: fix });
    // The agent's own comment is not feedback for it.
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(0);
    const { thread, version } = await decideThread(ws, id, t.id, { outcome: 'approve', author: chase, body: 'Thanks' });
    expect(version).toBeTruthy();
    expect(thread).toMatchObject({ status: 'resolved', decision: { outcome: 'approved', version }, addressedIn: version });
    expect(thread.messages.at(-1)!.body).toMatch(/^Approved\. Applied the edit as version [0-9a-f]{12}\.\n\nThanks$/);
    const snap = await ws.read(id);
    expect(textOf(snap.files['index.html'])).toContain('Revenue grew 4.2%.');
    expect((await ws.storeFor(id).history(id))[0]).toMatchObject({ agent: 'person:chase' });
    // Resolved, but the agent who asked still gets the answer, once.
    const h = await claimFeedback(ws, { agent: 'claude-code' });
    expect(h.threads.map((x) => x.id)).toEqual([t.id]);
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(0);
    await expect(decideThread(ws, id, t.id, { outcome: 'reject', author: chase })).rejects.toThrow(/already approved/);
  });

  it('rejecting leaves the file alone; a reply on an agent thread reaches the agent', async () => {
    const t = await addComment(ws, id, { body: 'Use the exact figure', author: claude, proposal: fix });
    await updateThread(ws, id, t.id, { author: chase, body: 'Where is 4.2% from?' });
    const asked = await claimFeedback(ws, { agent: 'claude-code' });
    expect(asked.threads[0].messages.at(-1)!.body).toBe('Where is 4.2% from?');
    const { thread, version } = await decideThread(ws, id, t.id, { outcome: 'reject', author: chase });
    expect(version).toBeUndefined();
    expect(thread.decision?.outcome).toBe('rejected');
    expect(textOf((await ws.read(id)).files['index.html'])).toContain('grew 4%.');
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(1);
  });

  it('refuses an approval whose edit no longer applies', async () => {
    const t = await addComment(ws, id, { body: 'Use the exact figure', author: claude, proposal: fix });
    await ws.storeFor(id).patch(id, { edits: [{ path: 'index.html', oldText: 'Revenue grew 4%.', newText: 'Revenue grew 5%.' }] });
    await expect(decideThread(ws, id, t.id, { outcome: 'approve', author: chase })).rejects.toThrow(/no longer applies/);
    expect((await ws.storeFor(id).comments(id))[0].status).toBe('open');
  });

  it('rejects bad structured payloads when they are written', async () => {
    const add = (c: Record<string, unknown>) => addComment(ws, id, { body: 'x', author: claude, ...c } as never);
    expect((await add({ type: 'question@1' })).schema).toBe('question@1');
    await expect(add({ type: 'question@2' })).rejects.toThrow(/writes question@1/);
    await expect(add({ type: 'question@1@1' })).rejects.toThrow(/Unknown comment type/);
    await expect(add({ type: 7 })).rejects.toThrow(/must be a string/);
    await expect(add({ severity: 'urgent' })).rejects.toThrow(/Unknown severity/);
    await expect(add({ target: 5 })).rejects.toThrow(/target must be text/);
    await expect(add({ type: 'question', proposal: fix })).rejects.toThrow(/can't carry a proposed edit/);
    await expect(add({ proposal: { ...fix, replaceAll: 'yes' } })).rejects.toThrow(/replaceAll/);
    await expect(add({ proposal: { ...fix, extra: 1 } })).rejects.toThrow(/unknown field extra/);
    await expect(add({ proposal: { path: 'site.html' } })).rejects.toThrow(/needs path, oldText and newText/);
    await expect(addComment(ws, id, { body: '   ', author: claude, type: 'question' })).rejects.toThrow(/must not be empty/);
    expect((await add({ type: 'fix', proposal: fix })).type).toBe('fix');
  });

  it('never guesses a type: imported or unversioned threads stay plain comments', async () => {
    const at = new Date().toISOString();
    const base = { status: 'open' as const, version: 'x', createdAt: at, updatedAt: at };
    await ws.storeFor(id).importComments(id, [
      { ...base, id: 'aa01', type: 'proposal', proposal: fix, messages: [{ id: 'm1', author: claude, body: 'no schema', at }] },
      { ...base, id: 'aa02', type: 'proposal', schema: 'proposal@9', proposal: fix, messages: [{ id: 'm2', author: claude, body: 'newer schema', at }] },
      { ...base, id: 'aa03', type: 'banana' as never, schema: 'banana@1', messages: [{ id: 'm3', author: claude, body: 'Proposal: please approve', at }] },
    ]);
    for (const tid of ['aa01', 'aa02', 'aa03']) {
      await expect(decideThread(ws, id, tid, { outcome: 'approve', author: chase })).rejects.toThrow(/nothing to approve/);
    }
    const text = (await listFeedback(ws, { id })).map((t) => formatThread(t)).join('\n');
    expect(text).not.toMatch(/ · (proposal|banana)/);
    expect(textOf((await ws.read(id)).files['index.html'])).toContain('grew 4%.');
  });

  it('a plain comment has nothing to decide', async () => {
    const t = await addComment(ws, id, { body: 'Nice', author: claude });
    await expect(decideThread(ws, id, t.id, { outcome: 'approve', author: chase })).rejects.toThrow(/nothing to approve/);
  });

  it('pushes a person decision on an agent thread to a running agent', async () => {
    const t = await addComment(ws, id, { body: 'OK to ship?', author: claude, type: 'approve' });
    const seen: FeedbackEvent[] = [];
    const w = watchFeedback(async () => ws, (e) => seen.push(e), { intervalMs: 60_000 });
    await w.check();
    await decideThread(ws, id, t.id, { outcome: 'approve', author: chase });
    await w.check();
    expect(seen.map((e) => e.thread.decision?.outcome)).toEqual(['approved']);
    w.stop();
  });

  it('lets an agent post a proposal over MCP and read the outcome', async () => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer({ repoPath: proj }).connect(a);
    const client = new Client({ name: 'claude-code', version: '1' });
    await client.connect(b);
    const r = (await client.callTool({
      name: 'exhibit_comment',
      arguments: { id, body: 'Use the exact figure', type: 'proposal@1', edit: fix, selector: 'body > p.lede', file: 'index.html', severity: 'low' },
    })) as any;
    expect(r.isError).toBeFalsy();
    const t = r.structuredContent.thread;
    expect(t).toMatchObject({ type: 'proposal', severity: 'low', messages: [{ author: { kind: 'agent', name: 'claude-code' } }], anchor: { element: { selector: 'body > p.lede', tag: 'p.lede', file: 'index.html' } } });
    const bad = (await client.callTool({ name: 'exhibit_comment', arguments: { id, body: 'x', type: 'bogus' } })) as any;
    expect(bad.isError).toBe(true);
    const badEdit = (await client.callTool({ name: 'exhibit_comment', arguments: { id, body: 'x', edit: { ...fix, oldText: 'not there' } } })) as any;
    expect(badEdit.isError).toBe(true);
    expect((await ws.storeFor(id).comments(id))).toHaveLength(1);
    await decideThread(ws, id, t.id, { outcome: 'approve', author: chase });
    const list = (await client.callTool({ name: 'exhibit_feedback_list', arguments: { status: 'all' } })) as any;
    expect(list.content[0].text).toMatch(/Approved by chase, applied as [0-9a-f]{12}/);
    await client.close();
  });

  it('names an element from its selector', () => {
    expect(tagOf('main > section.hero h1.title')).toBe('h1.title');
    expect(tagOf('#chart')).toBe('#chart');
  });
});

describe('typed comments in the viewer API', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let viewer: Viewer;
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
    viewer = await startViewer(ws, { port: 0 });
  });
  afterEach(async () => {
    await viewer.close();
    await home.cleanup();
  });
  const post = (path: string, body: unknown) =>
    fetch(viewer.url + path, { method: 'POST', headers: { 'x-arteffect': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });

  it('takes a type from the person, and approves or rejects agent threads', async () => {
    const c = await ws.create({ name: 'Report', type: 'html', files });
    const id = c.manifest.id;
    const mine = await (await post(`/api/exhibits/${id}/comments`, { body: 'Typo here', type: 'fix' })).json();
    expect(mine.thread).toMatchObject({ type: 'fix', schema: 'fix@1' });
    expect((await post(`/api/exhibits/${id}/comments`, { body: 'x', type: 'fix@2' })).status).toBe(400);
    expect((await post(`/api/exhibits/${id}/comments`, { body: 'x', type: ['fix'] })).status).toBe(400);
    expect((await post(`/api/exhibits/${id}/comments`, { body: 'x', type: 'evil' })).status).toBe(400);
    expect((await post(`/api/exhibits/${id}/comments/${mine.thread.id}/decide`, { outcome: 'approve' })).status).toBe(400);

    const t = await addComment(ws, id, { body: 'Use the exact figure', author: claude, proposal: fix });
    expect((await post(`/api/exhibits/${id}/comments/${t.id}/decide`, { outcome: 'maybe' })).status).toBe(400);
    const ok = await post(`/api/exhibits/${id}/comments/${t.id}/decide`, { outcome: 'approve' });
    expect(ok.status).toBe(200);
    const detail = await (await fetch(`${viewer.url}/api/exhibits/${id}`)).json();
    expect(detail.comments.find((x: any) => x.id === t.id).decision.outcome).toBe('approved');
    expect(detail.history[0].agent).toMatch(/^person:/);

    const stale = await addComment(ws, id, { body: 'Bold it', author: claude, proposal: { path: 'index.html', oldText: '4.2%', newText: '<b>4.2%</b>' } });
    await ws.storeFor(id).patch(id, { edits: [{ path: 'index.html', oldText: '4.2%', newText: '4.3%' }] });
    const conflict = await post(`/api/exhibits/${id}/comments/${stale.id}/decide`, { outcome: 'approve' });
    expect(conflict.status).toBe(409);
    expect(await listFeedback(ws, { id })).toHaveLength(2);
  });
});
