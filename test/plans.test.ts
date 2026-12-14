import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { Workspace } from '../src/workspace.js';
import { addComment, updateThread } from '../src/comments.js';
import { createServer, formatThread } from '../src/mcp.js';
import { failFrame, focusFrame, frameReady, layoutFrames, listPlans, postPlan, removeFrame, resumePlan, retryFrame, stopPlan } from '../src/plans.js';
import { tempHome } from './helpers.js';

const files = () => ({
  'canvas.json': JSON.stringify({ pages: [{ id: 'main', name: 'Main', artboards: [{ id: 'pricing', name: 'Pricing', file: 'boards/pricing.html', x: 0, y: 0, width: 480, height: 360 }] }] }),
  'boards/pricing.html': '<h1>Pro $12</h1>',
});
const person = { kind: 'person' as const, name: 'chase' };

describe('frame layout', () => {
  it('lays frames out in a row below the artboard, clear of anything there', () => {
    const near = { x: 0, y: 0, width: 480, height: 360 };
    expect(layoutFrames(near, 3, { width: 480, height: 360 }, [near])).toEqual([
      { x: 0, y: 424, width: 480, height: 360 },
      { x: 544, y: 424, width: 480, height: 360 },
      { x: 1088, y: 424, width: 480, height: 360 },
    ]);
    const blocked = layoutFrames(near, 1, { width: 480, height: 360 }, [near, { x: 0, y: 424, width: 480, height: 360 }]);
    expect(blocked[0].y).toBeGreaterThan(424);
  });
});

describe('plans of new artboards', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let id: string;
  let thread: string;
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
    id = (await ws.create({ name: 'Pricing', type: 'canvas', files: files() })).manifest.id;
    thread = (await addComment(ws, id, { body: 'Build 3 variations of this', author: person, anchor: { page: 'main', at: { x: 240, y: 430 }, near: 'pricing' } })).id;
  });
  afterEach(() => home.cleanup());

  it('tells the agent where an empty-space comment is and how to plan', async () => {
    const [t] = (await ws.home.comments(id));
    const text = formatThread({ ...t, exhibit: id } as never);
    expect(text).toMatch(/On empty canvas space at \(240, 430\), near artboard pricing/);
    expect(text).toMatch(/board plan .* --thread .* --near pricing/);
  });

  it('plans, focuses, lands and fails frames, then closes', async () => {
    const plan = await postPlan(ws, id, { thread, agent: 'claude-code', near: 'pricing', count: 3, name: 'Variation {n}' });
    expect(plan).toMatchObject({ status: 'open', page: 'main', agent: 'claude-code' });
    expect(plan.frames.map((f) => [f.id, f.name, f.status])).toEqual([
      ['new-1', 'Variation 1', 'drafting'],
      ['new-2', 'Variation 2', 'drafting'],
      ['new-3', 'Variation 3', 'drafting'],
    ]);
    // A plan is review state: nothing in canvas.json until a frame lands.
    expect(JSON.parse((await ws.read(id)).files['canvas.json'] as string).pages[0].artboards).toHaveLength(1);

    expect((await focusFrame(ws, id, 'new-2', 'claude-code', 'Trying a serif price')).focus).toBe('new-2');
    const { plan: after, snap } = await frameReady(ws, id, 'new-1', { file: 'boards/v1.html', content: '<h1>Dark</h1>' });
    expect(after.frames[0].status).toBe('ready');
    const boards = JSON.parse(snap.files['canvas.json'] as string).pages[0].artboards;
    expect(boards.find((b: { id: string }) => b.id === 'new-1')).toMatchObject({ name: 'Variation 1', file: 'boards/v1.html', x: 0, y: 424, width: 480, height: 360 });

    const failed = await failFrame(ws, id, 'new-3', 'No brand font here.', 'claude-code');
    expect(failed.frames[2]).toMatchObject({ status: 'failed', reason: 'No brand font here.' });
    // A person can retry or remove a failed frame.
    expect((await retryFrame(ws, id, 'new-3', person)).frames[2].status).toBe('drafting');
    expect((await removeFrame(ws, id, 'new-3', person)).frames.map((f) => f.id)).toEqual(['new-1', 'new-2']);

    await frameReady(ws, id, 'new-2', { file: 'boards/v2.html', content: '<h1>Serif</h1>' });
    expect(await listPlans(ws, id)).toEqual([]);
    expect((await listPlans(ws, id, { all: true }))[0].status).toBe('closed');
  });

  it('refuses frames that land on an existing artboard', async () => {
    await expect(postPlan(ws, id, { thread, agent: 'codex', frames: [{ id: 'x', name: 'X', x: 10, y: 10, width: 200, height: 200 }] })).rejects.toThrow(/overlap/i);
  });

  it('replaces the agent\'s open plan on the same thread', async () => {
    const a = await postPlan(ws, id, { thread, agent: 'codex', near: 'pricing', count: 2 });
    const b = await postPlan(ws, id, { thread, agent: 'codex', near: 'pricing', count: 4, width: 390, height: 844 });
    expect(b.id).toBe(a.id);
    expect(b.frames).toHaveLength(4);
    expect(b.frames[0]).toMatchObject({ width: 390, height: 844 });
    expect(await listPlans(ws, id)).toHaveLength(1);
  });

  it('stops a plan: the agent is told to stop, and Undo resumes it', async () => {
    const p = await postPlan(ws, id, { thread, agent: 'claude-code', near: 'pricing', count: 2 });
    await frameReady(ws, id, 'new-1', { file: 'boards/v1.html', content: '<h1>One</h1>' });
    const stopped = await stopPlan(ws, id, { plan: p.id }, person);
    expect(stopped.status).toBe('stopped');
    await expect(focusFrame(ws, id, 'new-2', 'claude-code')).rejects.toThrow(/stopped this plan/);
    await expect(frameReady(ws, id, 'new-2', { file: 'boards/v2.html', content: 'x' })).rejects.toThrow(/stopped this plan/);
    // What landed stays.
    expect(JSON.parse((await ws.read(id)).files['canvas.json'] as string).pages[0].artboards.map((b: { id: string }) => b.id)).toEqual(['pricing', 'new-1']);
    expect((await resumePlan(ws, id, p.id, person)).status).toBe('open');
  });

  it('closes the plan when the agent marks the comment addressed', async () => {
    await postPlan(ws, id, { thread, agent: 'claude-code', near: 'pricing', count: 2 });
    await frameReady(ws, id, 'new-1', { file: 'boards/v1.html', content: '<h1>One</h1>' });
    await updateThread(ws, id, thread, { author: { kind: 'agent', name: 'claude-code' }, body: 'Made one; the second needs a font.', status: 'addressed' });
    const [p] = await listPlans(ws, id, { all: true });
    expect(p.status).toBe('closed');
    expect(p.frames[1]).toMatchObject({ status: 'failed' });
  });

  it('drives the same flow over MCP with exhibit_board', async () => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer().connect(a);
    const client = new Client({ name: 'opencode', version: '1.0.0' });
    await client.connect(b);
    try {
      const call = async (args: Record<string, unknown>) => (await client.callTool({ name: 'exhibit_board', arguments: args })) as { isError?: boolean; structuredContent?: any; content: { text: string }[] };
      const planned = await call({ action: 'plan', id, thread, near: 'pricing', count: 2, name: 'Take {n}' });
      expect(planned.isError).toBeFalsy();
      expect(planned.structuredContent.plan.agent).toBe('opencode');
      const landed = await call({ action: 'ready', id, frame: 'new-1', file: 'boards/t1.html', content: '<h1>t1</h1>' });
      expect(landed.structuredContent.plan.frames[0].status).toBe('ready');
      const missing = await call({ action: 'fail', id, frame: 'new-2' });
      expect(missing.isError).toBe(true);
      expect(missing.content[0].text).toMatch(/needs reason/);
      const shown = await call({ action: 'show', id });
      expect(shown.content[0].text).toMatch(/1 of 2 ready/);
    } finally {
      await client.close();
    }
  });
});
