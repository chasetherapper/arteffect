import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { Workspace } from '../src/workspace.js';
import { addComment, StaleReplyError, updateThread } from '../src/comments.js';
import { claimFeedback, LEASE_MS, LeaseLostError, noteRepo, peekFeedback, personMessageIds, renewLease } from '../src/delivery.js';
import { handoverText } from '../src/hooks.js';
import { createServer } from '../src/mcp.js';
import { withProgress } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

const chase = { kind: 'person' as const, name: 'chase' };
const agent = (name: string) => ({ kind: 'agent' as const, name });

describe('comment hand-over leases', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let id: string;
  let proj: string;
  let clock: number;
  const advance = (ms: number) => vi.setSystemTime((clock += ms));

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    clock = Date.parse('2026-11-19T12:00:00Z');
    vi.setSystemTime(clock);
    home = await tempHome();
    proj = await mkdtemp(join(tmpdir(), 'arteffect-proj-'));
    ws = await Workspace.open({ repoPath: proj });
    id = (await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' } })).manifest.id;
    await noteRepo(id, ws.repoPath);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await home.cleanup();
    await rm(proj, { recursive: true, force: true });
  });

  const ledger = async () => JSON.parse(await readFile(join(home.dir, 'delivered.json'), 'utf8')).messages;
  const thread = async (threadId: string) => (await ws.storeFor(id).comments(id)).find((t) => t.id === threadId)!;

  it('hands a comment to the next agent once the lease runs out', async () => {
    const t = await addComment(ws, id, { body: 'Make it red', author: chase });
    const first = await claimFeedback(ws, { agent: 'claude-code' });
    expect(first.epochs).toEqual({ [t.id]: 1 });

    advance(LEASE_MS - 60_000);
    expect((await peekFeedback(ws)).count).toBe(0);
    expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(0);

    advance(2 * 60_000);
    expect((await peekFeedback(ws)).count).toBe(1);
    const second = await claimFeedback(ws, { agent: 'codex' });
    expect(second.ids).toEqual(first.ids);
    expect(second.epochs).toEqual({ [t.id]: 2 });
    expect(Object.values(await ledger())).toEqual([expect.objectContaining({ to: 'codex', epoch: 2, lapsed: ['claude-code'] })]);
    expect(handoverText(second, 'arteffect')).toContain(`Thread ${t.id} was handed to another agent before`);
    expect(handoverText(first, 'arteffect')).not.toContain('was handed to another agent before');
  });

  it('renews the lease on a working heartbeat', async () => {
    const t = await addComment(ws, id, { body: 'Make it red', author: chase });
    await claimFeedback(ws, { agent: 'claude-code' });
    advance(LEASE_MS - 60_000);
    expect(await renewLease(personMessageIds(await thread(t.id)), { agent: 'claude-code' })).toBe(true);
    advance(LEASE_MS - 60_000);
    expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(0);
    advance(2 * 60_000);
    expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(1);
  });

  it('renews through exhibit_feedback_working', async () => {
    const t = await addComment(ws, id, { body: 'Make it red', author: chase });
    await claimFeedback(ws, { agent: 'claude-code' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const server = createServer({ repoPath: proj });
    await server.connect(a);
    const client = new Client({ name: 'claude-code', version: '1' });
    await client.connect(b);
    advance(LEASE_MS - 60_000);
    const r = await client.callTool({ name: 'exhibit_feedback_working', arguments: { id, thread: t.id, note: 'On it' } });
    expect(r.isError).toBeFalsy();
    advance(LEASE_MS - 60_000);
    expect((await peekFeedback(ws)).count).toBe(0);
    await client.close();
  });

  it('settles the lease for good on a reply', async () => {
    const t = await addComment(ws, id, { body: 'Make it red', author: chase });
    await claimFeedback(ws, { agent: 'claude-code' });
    await updateThread(ws, id, t.id, { author: agent('claude-code'), body: 'Working on it, one question first' });
    expect(Object.values(await ledger())[0]).not.toHaveProperty('until');
    advance(LEASE_MS * 4);
    expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(0);
  });

  it('settles on a status change by the holder', async () => {
    const t = await addComment(ws, id, { body: 'Make it red', author: chase });
    await claimFeedback(ws, { agent: 'claude-code' });
    await updateThread(ws, id, t.id, { author: agent('claude-code'), status: 'addressed' });
    advance(LEASE_MS * 4);
    // Reopened by the person, the old message stays settled; only the new one is pending.
    await updateThread(ws, id, t.id, { author: chase, body: 'Still blue', status: 'open' });
    const h = await claimFeedback(ws, { agent: 'codex' });
    expect(h.count).toBe(1);
    expect(h.epochs).toEqual({ [t.id]: 1 });
  });

  it('lets an agent whose lease was taken over add a message but not change the status', async () => {
    const t = await addComment(ws, id, { body: 'Make it red', author: chase });
    await claimFeedback(ws, { agent: 'claude-code' });
    advance(LEASE_MS + 1000);
    const taken = await claimFeedback(ws, { agent: 'codex' });
    expect(taken.epochs![t.id]).toBe(2);

    // By name, and by the epoch it was handed.
    await expect(updateThread(ws, id, t.id, { author: agent('claude-code'), status: 'addressed' })).rejects.toThrow(LeaseLostError);
    await expect(updateThread(ws, id, t.id, { author: agent('agent'), body: 'Done', status: 'addressed', epoch: 1 })).rejects.toThrow(/codex has it now/);
    await expect(renewLease(personMessageIds(await thread(t.id)), { agent: 'claude-code' })).rejects.toThrow(LeaseLostError);
    expect((await thread(t.id)).status).toBe('open');

    // A message is fine, and doesn't settle codex's lease.
    await updateThread(ws, id, t.id, { author: agent('claude-code'), body: 'I had started on this' });
    expect(Object.values(await ledger())[0]).toHaveProperty('until');

    // The new holder can.
    await updateThread(ws, id, t.id, { author: agent('codex'), status: 'addressed', epoch: 2 });
    expect((await thread(t.id)).status).toBe('addressed');
  });

  it('refuses a reply when the thread moved on since afterMessage', async () => {
    const t = await addComment(ws, id, { body: 'Make it red', author: chase });
    const first = t.messages[0].id;
    await updateThread(ws, id, t.id, { author: chase, body: 'Actually, make it green' });
    const newer = (await thread(t.id)).messages[1];
    const err = await updateThread(ws, id, t.id, { author: agent('claude-code'), body: 'Made it red', status: 'addressed', afterMessage: first }).catch((e) => e);
    expect(err).toBeInstanceOf(StaleReplyError);
    expect(err.message).toContain(newer.id);
    expect(err.message).toContain('make it green');
    expect((await thread(t.id)).messages).toHaveLength(2);

    await updateThread(ws, id, t.id, { author: agent('claude-code'), body: 'Made it green', status: 'addressed', afterMessage: newer.id });
    expect((await thread(t.id)).status).toBe('addressed');
    await expect(updateThread(ws, id, t.id, { author: agent('claude-code'), body: 'x', afterMessage: 'nope' })).rejects.toThrow(/not on thread/);
  });

  it('refuses a stale reply through exhibit_feedback_reply', async () => {
    const t = await addComment(ws, id, { body: 'Make it red', author: chase });
    await updateThread(ws, id, t.id, { author: chase, body: 'Actually, green' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer({ repoPath: proj }).connect(a);
    const client = new Client({ name: 'claude-code', version: '1' });
    await client.connect(b);
    const r = await client.callTool({ name: 'exhibit_feedback_reply', arguments: { id, thread: t.id, body: 'Red now', afterMessage: t.messages[0].id } });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toContain('Actually, green');
    await client.close();
  });

  it('shows a comment whose lease ran out as waiting again in the viewer', async () => {
    await addComment(ws, id, { body: 'Make it red', author: chase });
    await claimFeedback(ws, { agent: 'claude-code' });
    const progress = async () => {
      const store = ws.storeFor(id);
      const [t] = await withProgress(home.dir, await store.comments(id), []);
      return (t as { progress?: { state: string } }).progress?.state;
    };
    expect(await progress()).toBe('picked');
    advance(LEASE_MS + 1000);
    expect(await progress()).toBe('waiting');
  });

  it('treats records written before leases as settled', async () => {
    const t = await addComment(ws, id, { body: 'Make it red', author: chase });
    await writeFile(
      join(home.dir, 'delivered.json'),
      JSON.stringify({ messages: { [t.messages[0].id]: { to: 'claude-code', at: '2025-01-01T00:00:00.000Z' } } }),
    );
    advance(LEASE_MS * 10);
    expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(0);
    await updateThread(ws, id, t.id, { author: agent('codex'), status: 'addressed' });
    expect((await thread(t.id)).status).toBe('addressed');
  });
});
