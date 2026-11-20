import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { addComment, decideThread, updateThread } from '../src/comments.js';
import { EventReader, formatCursor, parseCursor, waitForEvent, type ExhibitEvent } from '../src/events.js';
import { eventFilter, eventSources, tail } from '../src/tail.js';
import { startViewer } from '../src/viewer/server.js';
import { tempHome, tempRepo } from './helpers.js';

const files = { 'index.html': '<h1>Home</h1>' };
const chase = { kind: 'person' as const, name: 'chase' };
const claude = { kind: 'agent' as const, name: 'claude' };

async function allEvents(ws: Workspace): Promise<ExhibitEvent[]> {
  return new EventReader(eventSources(ws)).read();
}

describe('event log', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
  });
  afterEach(() => home.cleanup());

  it('logs saves, comments, replies, status changes and decisions in order, without bodies', async () => {
    const c = await ws.create({ name: 'Page', type: 'html', files, provenance: { agent: 'claude' } });
    const id = c.manifest.id;
    const t = await addComment(ws, id, { body: 'Bigger title', author: chase });
    await updateThread(ws, id, t.id, { author: claude, body: 'Done', status: 'addressed' });
    await ws.home.patch(id, { writes: [{ path: 'index.html', content: '<h1>Big</h1>' }], provenance: { agent: 'person:chase' } });
    const p = await addComment(ws, id, { body: 'Swap it', author: claude, proposal: { path: 'index.html', oldText: 'Big', newText: 'Huge' } });
    const d = await decideThread(ws, id, p.id, { outcome: 'approve', author: chase });

    const events = await allEvents(ws);
    expect(events.map((e) => [e.type, e.author?.kind])).toEqual([
      ['exhibit.saved', 'agent'],
      ['comment.posted', 'person'],
      ['comment.replied', 'agent'],
      ['thread.status', 'agent'],
      ['exhibit.saved', 'person'],
      ['comment.posted', 'agent'],
      ['exhibit.saved', 'person'],
      ['proposal.decided', 'person'],
    ]);
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(events.every((e) => e.store === 'home' && e.exhibit === id)).toBe(true);
    expect(events[1]).toMatchObject({ thread: t.id, message: t.messages[0].id, version: c.version });
    expect(events[3]).toMatchObject({ thread: t.id, status: 'addressed' });
    expect(events[7]).toMatchObject({ thread: p.id, outcome: 'approved', status: 'resolved', version: d.version });
    expect(JSON.stringify(events)).not.toContain('Bigger title');
  });

  it('keeps sequence numbers gap-free with concurrent writers on one store', async () => {
    const c = await ws.create({ name: 'Page', type: 'html', files });
    const id = c.manifest.id;
    // A second workspace stands in for another process: it shares only the files and the file lock.
    const other = await Workspace.open();
    await Promise.all(
      Array.from({ length: 12 }, (_, i) => addComment(i % 2 ? other : ws, id, { body: `c${i}`, author: chase })),
    );
    const events = await allEvents(ws);
    expect(events.map((e) => e.seq)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
    expect(events.filter((e) => e.type === 'comment.posted')).toHaveLength(12);
    expect(new Set(events.map((e) => e.message).filter(Boolean)).size).toBe(12);
  });

  it('resumes after a cursor with no gaps and no duplicates', async () => {
    const c = await ws.create({ name: 'Page', type: 'html', files });
    const id = c.manifest.id;
    const start = formatCursor((await EventReader.atEnd(eventSources(ws))).cursor);
    expect(start).toBe('home:1');
    const a = await addComment(ws, id, { body: 'one', author: chase });
    await updateThread(ws, id, a.id, { author: claude, body: 'on it' });
    const b = await addComment(ws, id, { body: 'two', author: chase });

    const first = await waitForEvent(eventSources(ws), parseCursor(start), eventFilter({}, { by: 'person' }), { timeoutMs: 1 });
    expect(first.event).toMatchObject({ type: 'comment.posted', thread: a.id });
    expect(first.cursor).toBe('home:2');
    // The agent's reply in between is skipped by the filter, not lost from the cursor's view.
    const second = await waitForEvent(eventSources(ws), parseCursor(first.cursor), eventFilter({}, { by: 'person' }), { timeoutMs: 1 });
    expect(second.event).toMatchObject({ type: 'comment.posted', thread: b.id });
    expect(second.cursor).toBe('home:4');
    const third = await waitForEvent(eventSources(ws), parseCursor(second.cursor), eventFilter({}, { by: 'person' }), { timeoutMs: 1 });
    expect(third.event).toBeUndefined();
    expect(third.cursor).toBe('home:4');

    // Waiting picks up an event logged while it waits.
    const waiting = waitForEvent(eventSources(ws), parseCursor(third.cursor), eventFilter({}, { by: 'person' }), { timeoutMs: 5000, intervalMs: 20 });
    const later = await addComment(ws, id, { body: 'three', author: chase });
    expect((await waiting).event).toMatchObject({ thread: later.id });
  });

  it('filters by exhibit, author kind and type', async () => {
    const x = (await ws.create({ name: 'X', type: 'html', files })).manifest.id;
    const y = (await ws.create({ name: 'Y', type: 'html', files })).manifest.id;
    const t = await addComment(ws, x, { body: 'on x', author: chase });
    await addComment(ws, y, { body: 'on y', author: chase });
    await updateThread(ws, x, t.id, { author: claude, body: 'ok', status: 'resolved' });

    const lines: string[] = [];
    const stop = new AbortController();
    const run = tail(ws, { after: 'home:0', filter: eventFilter({ id: x, by: 'agent' }), json: true, intervalMs: 10, signal: stop.signal }, (l) => lines.push(l));
    await new Promise((r) => setTimeout(r, 100));
    stop.abort();
    const end = await run;
    expect(lines.map((l) => JSON.parse(l).type)).toEqual(['comment.replied', 'thread.status']);
    expect(JSON.parse(lines[1]).cursor).toBe('home:6');
    expect(end).toBe('home:6');

    const types = (await allEvents(ws)).filter((e) => eventFilter({ type: 'exhibit.saved,comment.posted' }).types!.includes(e.type));
    expect(types).toHaveLength(4);
    expect(() => eventFilter({ type: 'nope' })).toThrow(/Unknown event type/);
    expect(() => eventFilter({ by: 'robot' })).toThrow(/--by/);
    expect(() => parseCursor('home=1')).toThrow(/Bad cursor/);
  });

  it('shows a comment left through the viewer API in tail', async () => {
    const c = await ws.create({ name: 'Page', type: 'html', files });
    const viewer = await startViewer(ws, { port: 0 });
    const lines: string[] = [];
    const stop = new AbortController();
    try {
      const run = tail(ws, { filter: eventFilter({ by: 'person' }), json: true, intervalMs: 10, signal: stop.signal }, (l) => lines.push(l));
      await new Promise((r) => setTimeout(r, 50));
      const res = await fetch(`${viewer.url}/api/exhibits/${c.manifest.id}/comments`, {
        method: 'POST',
        headers: { 'x-arteffect': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ body: 'From the viewer' }),
      });
      expect(res.status).toBe(200);
      const { thread } = await res.json();
      for (let i = 0; i < 100 && !lines.length; i++) await new Promise((r) => setTimeout(r, 20));
      stop.abort();
      await run;
      expect(lines.map((l) => JSON.parse(l))).toMatchObject([{ type: 'comment.posted', thread: thread.id, author: { kind: 'person' } }]);
    } finally {
      stop.abort();
      await viewer.close();
    }
  });
});

describe('event log in a repo store', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let repo: Awaited<ReturnType<typeof tempRepo>>;
  beforeEach(async () => {
    home = await tempHome();
    repo = await tempRepo();
  });
  afterEach(async () => {
    await repo.cleanup();
    await home.cleanup();
  });

  it('keeps the log in git-ignored local state, keyed apart from the home store', async () => {
    const ws = await Workspace.open({ repoPath: repo.dir });
    const c = await ws.create({ name: 'Plan', type: 'html', files, store: 'repo' });
    await addComment(ws, c.manifest.id, { body: 'hi', author: chase });
    await ws.create({ name: 'Mine', type: 'html', files, store: 'home' });
    expect(existsSync(join(repo.dir, '.git', 'arteffect-events.jsonl'))).toBe(true);
    const tracked = execFileSync('git', ['ls-tree', '-r', '--name-only', 'refs/exhibits/history'], { cwd: repo.dir, encoding: 'utf8' });
    expect(tracked).not.toContain('events');
    const events = await allEvents(ws);
    const key = ws.repo!.key;
    expect(key).toMatch(/^repo-[0-9a-f]{8}$/);
    expect(events.filter((e) => e.store === key).map((e) => [e.seq, e.type])).toEqual([
      [1, 'exhibit.saved'],
      [2, 'comment.posted'],
    ]);
    expect(events.filter((e) => e.store === 'home').map((e) => e.seq)).toEqual([1]);
    const r = new EventReader(eventSources(ws));
    for (const e of await r.read()) r.advance(e);
    expect(formatCursor(r.cursor)).toBe(`home:1,${key}:2`);
  });
});
