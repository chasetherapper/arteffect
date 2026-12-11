import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { addComment } from '../src/comments.js';
import { claimFeedback, noteRepo } from '../src/delivery.js';
import { mayTake, setOwner, type RouteContext } from '../src/routing.js';
import {
  COMMENT_ENV,
  commentAgentArgv,
  commentAgentOn,
  commentSettings,
  noteCommentSession,
  RESUME_WITHIN_MS,
  sessionToResume,
  setCommentHost,
  setCommentSettings,
} from '../src/comment-agent.js';
import { commentQueue } from '../src/comment-queue.js';
import type { FeedbackItem } from '../src/comments.js';
import { tempHome } from './helpers.js';

const person = { kind: 'person' as const, name: 'chase' };

function thread(exhibit: string, body: string): FeedbackItem {
  return {
    id: 't1',
    exhibit: { id: exhibit, name: 'X', store: 'repo' },
    status: 'open',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: [{ id: 'm1', author: person, body, at: new Date().toISOString() }],
  } as FeedbackItem;
}

const ctx = (over: Partial<RouteContext> = {}): RouteContext => ({
  liveOn: () => new Set(['claude-code', 'codex']),
  ownerOf: () => 'claude-code',
  ledger: {},
  commentAgent: 'claude-code',
  ...over,
});

describe('routing to the comment agent', () => {
  it('gives a plain comment only to that exhibit’s comment agent', () => {
    const t = thread('ex-a', 'Make the title bigger');
    expect(mayTake(t, 'm1', { agent: 'claude-code' }, ctx())).toBe(false);
    expect(mayTake(t, 'm1', { agent: 'claude-code', inPane: true }, ctx())).toBe(false);
    expect(mayTake(t, 'm1', { agent: 'claude-code', commentFor: 'ex-a' }, ctx())).toBe(true);
    expect(mayTake(t, 'm1', { agent: 'claude-code', commentFor: 'ex-b' }, ctx())).toBe(false);
    // Off: any running agent, as before (the owner first).
    expect(mayTake(t, 'm1', { agent: 'claude-code' }, ctx({ commentAgent: undefined }))).toBe(true);
  });

  it('still honours a mention of another agent, and an owner the person picked', () => {
    expect(mayTake(thread('ex-a', '@Codex fix it'), 'm1', { agent: 'codex' }, ctx())).toBe(true);
    expect(mayTake(thread('ex-a', '@Codex fix it'), 'm1', { agent: 'claude-code', commentFor: 'ex-a' }, ctx())).toBe(false);
    // A mention of the comment agent's own kind is still its.
    expect(mayTake(thread('ex-a', '@Claude Code fix it'), 'm1', { agent: 'claude-code' }, ctx())).toBe(false);
    expect(mayTake(thread('ex-a', '@Claude Code fix it'), 'm1', { agent: 'claude-code', commentFor: 'ex-a' }, ctx())).toBe(true);
    const picked = ctx({ ownerOf: () => 'codex', ownerPickedAt: () => new Date().toISOString() });
    expect(mayTake(thread('ex-a', 'Fix it'), 'm1', { agent: 'codex' }, picked)).toBe(true);
  });
});

describe('the comment agent', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let proj: string;
  const saved = process.env[COMMENT_ENV];
  beforeEach(async () => {
    home = await tempHome();
    proj = await mkdtemp(join(tmpdir(), 'arteffect-proj-'));
  });
  afterEach(async () => {
    if (saved === undefined) delete process.env[COMMENT_ENV];
    else process.env[COMMENT_ENV] = saved;
    setCommentHost(home.dir, false);
    await home.cleanup();
    await rm(proj, { recursive: true, force: true });
  });

  it('is on while a workbench is open and the setting says so', () => {
    expect(commentSettings()).toEqual({ taker: 'comment-agent', agent: 'claude-code' });
    expect(commentAgentOn(home.dir)).toBe(false);
    setCommentHost(home.dir, true);
    expect(commentAgentOn(home.dir)).toBe(true);
    setCommentSettings({ taker: 'any' });
    expect(commentAgentOn(home.dir)).toBe(false);
    expect(() => setCommentSettings({ agent: 'cursor' })).toThrow();
  });

  it('keeps comments from other sessions and hands them to the exhibit’s comment agent', async () => {
    const ws = await Workspace.open({ repoPath: proj });
    const a = (await ws.create({ name: 'A', type: 'html', files: { 'index.html': 'x' }, provenance: { agent: 'claude-code' } })).manifest.id;
    const b = (await ws.create({ name: 'B', type: 'html', files: { 'index.html': 'x' }, provenance: { agent: 'claude-code' } })).manifest.id;
    await noteRepo(a, ws.repoPath);
    await noteRepo(b, ws.repoPath);
    setCommentHost(home.dir, true);
    await addComment(ws, a, { body: 'Bigger title', author: person });
    await addComment(ws, b, { body: 'Smaller title', author: person });
    expect((await commentQueue(ws)).map((w) => w.exhibit).sort()).toEqual([a, b].sort());
    // A busy session in the same project takes nothing.
    expect((await claimFeedback(ws, { agent: 'claude-code', session: 's-busy' })).count).toBe(0);
    // A's comment agent takes A's comment, and only A's.
    process.env[COMMENT_ENV] = a;
    const h = await claimFeedback(ws, { agent: 'claude-code' });
    expect(h.threads.map((t) => t.exhibit.id)).toEqual([a]);
    expect((await commentQueue(ws)).map((w) => w.exhibit)).toEqual([b]);
    // Picking an owner sends B's comment to that agent instead.
    delete process.env[COMMENT_ENV];
    setOwner(b, 'codex');
    expect(await commentQueue(ws)).toEqual([]);
    expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(1);
  });

  it('resumes an exhibit’s session within a day, then starts fresh', () => {
    noteCommentSession(home.dir, 'ex-a', { agent: 'claude-code', session: 'abc-123', folder: proj });
    expect(sessionToResume(home.dir, 'ex-a', 'claude-code', proj)).toBe('abc-123');
    expect(sessionToResume(home.dir, 'ex-a', 'codex', proj)).toBeUndefined();
    expect(sessionToResume(home.dir, 'ex-a', 'claude-code', '/elsewhere')).toBeUndefined();
    expect(sessionToResume(home.dir, 'ex-a', 'claude-code', proj, Date.now() + RESUME_WITHIN_MS + 1000)).toBeUndefined();
    expect(commentAgentArgv('claude-code', 'go', 'abc-123')).toEqual(['claude', '--resume', 'abc-123', 'go']);
    expect(commentAgentArgv('claude-code', 'go', undefined, 'new-id')).toEqual(['claude', '--session-id', 'new-id', 'go']);
    expect(commentAgentArgv('codex', 'go', 's1')).toEqual(['codex', 'resume', 's1', 'go']);
  });
});
