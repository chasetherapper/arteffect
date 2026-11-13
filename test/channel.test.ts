import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { Workspace } from '../src/workspace.js';
import { addComment, updateThread } from '../src/comments.js';
import { watchFeedback, type FeedbackEvent } from '../src/channel.js';
import { createServer, FEEDBACK_URI, notifyFeedback } from '../src/mcp.js';
import { tempHome } from './helpers.js';

const files = { 'index.html': '<h1>Home</h1>' };
const chase = { kind: 'person' as const, name: 'chase' };

describe('feedback push', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
  });
  afterEach(() => home.cleanup());

  it('reports only comments people leave after it starts', async () => {
    const c = await ws.create({ name: 'Page', type: 'html', files });
    await addComment(ws, c.manifest.id, { body: 'old', author: chase });
    const seen: FeedbackEvent[] = [];
    const w = watchFeedback(async () => ws, (e) => seen.push(e), { intervalMs: 60_000 });
    await w.check();
    expect(seen).toEqual([]);
    const t = await addComment(ws, c.manifest.id, { body: 'Bigger title', author: chase });
    await w.check();
    expect(seen.map((e) => [e.thread.id, e.isNew])).toEqual([[t.id, true]]);
    await updateThread(ws, c.manifest.id, t.id, { author: { kind: 'agent', name: 'claude' }, body: 'Done', status: 'addressed' });
    await w.check();
    expect(seen).toHaveLength(1);
    w.stop();
  });

  it('pushes a Claude channel event and a resource update to the connected client', async () => {
    const c = await ws.create({ name: 'Page', type: 'html', files });
    const server = createServer({ channel: true });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const got: { method: string; params?: any }[] = [];
    const client = new Client({ name: 'claude-code', version: '1' });
    (client as any).fallbackNotificationHandler = async (n: any) => { got.push(n); };
    await client.connect(b);
    expect(client.getServerCapabilities()?.experimental).toMatchObject({ 'claude/channel': {} });
    expect(client.getInstructions()).toContain('<channel source="arteffect">');
    await client.subscribeResource({ uri: FEEDBACK_URI });

    const t = await addComment(ws, c.manifest.id, { body: 'Make the button bigger', author: chase, anchor: { element: { selector: 'body > button', tag: 'button', text: 'Buy' } } });
    const w = watchFeedback(async () => ws, (e) => void notifyFeedback(server, e), { intervalMs: 60_000 });
    await w.check();
    await addComment(ws, c.manifest.id, { body: 'And blue', author: chase });
    await w.check();
    await new Promise((r) => setTimeout(r, 50));
    const channel = got.filter((n) => n.method === 'notifications/claude/channel');
    expect(channel).toHaveLength(1);
    expect(channel[0].params.content).toContain('And blue');
    expect(channel[0].params.meta).toEqual({ exhibit: c.manifest.id, thread: expect.any(String) });
    expect(got.some((n) => n.method === 'notifications/resources/updated' && n.params.uri === FEEDBACK_URI)).toBe(true);
    // The push never marks comments delivered, so hooks and `feedback check` still get them.
    const { peekFeedback } = await import('../src/delivery.js');
    expect((await peekFeedback(ws)).count).toBe(2);
    const r = await client.readResource({ uri: FEEDBACK_URI });
    expect((r.contents[0] as any).text).toContain('Selector: body > button');
    expect(t.id).toBeTruthy();
    w.stop();
    await client.close();
  });
});
