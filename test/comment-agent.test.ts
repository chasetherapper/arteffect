import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { addComment } from '../src/comments.js';
import { claimFeedback, noteRepo } from '../src/delivery.js';
import { commentAgentFor, mayTake, setOwner, type RouteContext } from '../src/routing.js';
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

  it('runs the comment agent as the agent a comment names, or the owner the person picked', () => {
    // A mention: that exhibit's comment agent, run as the named agent; no busy session.
    expect(mayTake(thread('ex-a', '@OpenCode fix it'), 'm1', { agent: 'opencode' }, ctx())).toBe(false);
    expect(mayTake(thread('ex-a', '@OpenCode fix it'), 'm1', { agent: 'opencode', commentFor: 'ex-a' }, ctx())).toBe(true);
    expect(mayTake(thread('ex-a', '@OpenCode fix it'), 'm1', { agent: 'claude-code', commentFor: 'ex-a' }, ctx())).toBe(false);
    expect(mayTake(thread('ex-a', '@Claude Code fix it'), 'm1', { agent: 'claude-code', commentFor: 'ex-a' }, ctx())).toBe(true);
    // A picked owner: the comment agent runs as the owner on that exhibit only.
    const picked = ctx({ ownerOf: (id) => (id === 'ex-a' ? 'opencode' : 'claude-code'), ownerPickedAt: (id) => (id === 'ex-a' ? new Date().toISOString() : undefined) });
    expect(commentAgentFor(thread('ex-a', 'Fix it'), 'm1', picked)).toBe('opencode');
    expect(commentAgentFor(thread('ex-b', 'Fix it'), 'm1', picked)).toBe('claude-code');
    expect(mayTake(thread('ex-a', 'Fix it'), 'm1', { agent: 'opencode', commentFor: 'ex-a' }, picked)).toBe(true);
    expect(mayTake(thread('ex-a', 'Fix it'), 'm1', { agent: 'claude-code', commentFor: 'ex-a' }, picked)).toBe(false);
    // An agent the comment agent can't be, or several, route as before.
    expect(commentAgentFor(thread('ex-a', '@Cursor fix it'), 'm1', ctx())).toBeUndefined();
    expect(mayTake(thread('ex-a', '@Cursor fix it'), 'm1', { agent: 'cursor' }, ctx())).toBe(true);
    expect(commentAgentFor(thread('ex-a', '@Codex @OpenCode fix it'), 'm1', ctx())).toBeUndefined();
    const cursorOwner = ctx({ ownerOf: () => 'cursor', ownerPickedAt: () => new Date().toISOString() });
    expect(commentAgentFor(thread('ex-a', 'Fix it'), 'm1', cursorOwner)).toBeUndefined();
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
    expect(setCommentSettings({ agent: 'opencode' }).agent).toBe('opencode');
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
    // Picking an owner runs B's comment agent as that agent; A stays Claude Code's.
    delete process.env[COMMENT_ENV];
    setOwner(b, 'opencode');
    expect((await commentQueue(ws)).map((w) => [w.exhibit, w.agent])).toEqual([[b, 'opencode']]);
    expect((await claimFeedback(ws, { agent: 'opencode', session: 's-oc' })).count).toBe(0);
    process.env[COMMENT_ENV] = b;
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(0);
    expect((await claimFeedback(ws, { agent: 'opencode' })).count).toBe(1);
    // An owner it can't run (Cursor) goes to that agent, as before.
    delete process.env[COMMENT_ENV];
    await addComment(ws, a, { body: 'And the footer', author: person });
    setOwner(a, 'cursor');
    expect(await commentQueue(ws)).toEqual([]);
    expect((await claimFeedback(ws, { agent: 'cursor' })).count).toBe(1);
  });

  it('resumes an exhibit’s session within a day, then starts fresh', () => {
    noteCommentSession(home.dir, 'ex-a', { agent: 'claude-code', session: 'abc-123', folder: proj });
    expect(sessionToResume(home.dir, 'ex-a', 'claude-code', proj)).toBe('abc-123');
    expect(sessionToResume(home.dir, 'ex-a', 'codex', proj)).toBeUndefined();
    // Kept per agent: an OpenCode session on the same exhibit doesn't replace it.
    noteCommentSession(home.dir, 'ex-a', { agent: 'opencode', session: 'ses_1', folder: proj });
    expect(sessionToResume(home.dir, 'ex-a', 'opencode', proj)).toBe('ses_1');
    expect(sessionToResume(home.dir, 'ex-a', 'claude-code', proj)).toBe('abc-123');
    expect(sessionToResume(home.dir, 'ex-a', 'claude-code', '/elsewhere')).toBeUndefined();
    expect(sessionToResume(home.dir, 'ex-a', 'claude-code', proj, Date.now() + RESUME_WITHIN_MS + 1000)).toBeUndefined();
    expect(commentAgentArgv('claude-code', 'go', 'abc-123')).toEqual(['claude', '--resume', 'abc-123', 'go']);
    expect(commentAgentArgv('claude-code', 'go', undefined, 'new-id')).toEqual(['claude', '--session-id', 'new-id', 'go']);
    expect(commentAgentArgv('codex', 'go', 's1')).toEqual(['codex', 'resume', 's1', 'go']);
    // Codex gets the folders arteffect's own commands write to, so it needn't ask to leave its sandbox.
    const roots = '-c';
    expect(commentAgentArgv('codex', 'go', undefined, undefined, undefined, ['/h/.arteffect', '/r/.git'])).toEqual(['codex', roots, 'sandbox_workspace_write.writable_roots=["/h/.arteffect", "/r/.git"]', 'go']);
    expect(commentAgentArgv('codex', 'go', 's1', undefined, undefined, ['/h/.arteffect'])).toEqual(['codex', 'resume', roots, 'sandbox_workspace_write.writable_roots=["/h/.arteffect"]', 's1', 'go']);
    // A path that could break out of the value is left out; other agents take none.
    expect(commentAgentArgv('codex', 'go', undefined, undefined, undefined, ['/a"]\nx', 'relative'])).toEqual(['codex', 'go']);
    expect(commentAgentArgv('claude-code', 'go', 'abc-123', undefined, undefined, ['/h/.arteffect'])).toEqual(['claude', '--resume', 'abc-123', 'go']);
  });
});

describe('the comment agent command', () => {
  it('runs OpenCode 2 with its own server in the shell, so the shell’s environment and status reach it', () => {
    expect(commentAgentArgv('opencode', 'p', undefined, undefined, 2)).toEqual(['opencode', '--standalone', '--prompt=p']);
    expect(commentAgentArgv('opencode', 'p', 'ses_1', undefined, 2)).toEqual(['opencode', '--standalone', '--session', 'ses_1', '--prompt=p']);
    expect(commentAgentArgv('opencode', 'p', undefined, undefined, 1)).toEqual(['opencode', '--prompt=p']);
  });
});

describe('what the comment agent is told', () => {
  it('tells Codex, and only Codex, that arteffect commands run inside its sandbox', async () => {
    const { commentPrompt } = await import('../src/comment-agent.js');
    expect(commentPrompt('x', 'Test', 'arteffect', 'codex')).toContain('do not ask to run them outside it');
    expect(commentPrompt('x', 'Test', 'arteffect', 'claude-code')).not.toContain('sandbox');
    expect(commentPrompt('x', 'Test', 'arteffect')).toBe(commentPrompt('x', 'Test', 'arteffect', 'opencode'));
  });
});
