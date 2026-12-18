import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { addComment, agentInbox, listFeedback, updateThread } from '../src/comments.js';
import { claimFeedback } from '../src/delivery.js';
import { tempHome, tempRepo } from './helpers.js';

/**
 * Every idle agent checks for comments every couple of seconds (the MCP server's comment
 * push, a waiting hook). A check with nothing new must not start git or re-read files, and
 * must still see a change another process makes straight away.
 */
describe.skipIf(process.platform === 'win32')('idle comment checks', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let repo: Awaited<ReturnType<typeof tempRepo>>;
  let bin: string;
  let count: string;
  let path: string | undefined;
  const sam = { kind: 'person' as const, name: 'Sam' };
  /** How many git processes ran since the last call. */
  const gits = () => {
    const n = existsSync(count) ? readFileSync(count, 'utf8').length : 0;
    if (n) execFileSync('truncate', ['-s', '0', count]);
    return n;
  };
  /** Files count as settled once their last change is a few seconds old; tests don't wait for that. */
  const settle = () => {
    const now = Date.now.bind(Date);
    vi.spyOn(Date, 'now').mockImplementation(() => now() + 10_000);
  };

  beforeEach(async () => {
    home = await tempHome();
    repo = await tempRepo();
    // A git that counts its runs, ahead of the real one on PATH.
    bin = await mkdtemp(join(tmpdir(), 'arteffect-gitcount-'));
    count = join(bin, 'count');
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    await writeFile(join(bin, 'git'), `#!/bin/sh\nprintf x >> '${count}'\nexec '${real}' "$@"\n`);
    await chmod(join(bin, 'git'), 0o755);
    path = process.env.PATH;
    process.env.PATH = bin + delimiter + path;
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    process.env.PATH = path;
    await home.cleanup();
    await repo.cleanup();
    await rm(bin, { recursive: true, force: true });
  });

  async function library() {
    const ws = await Workspace.open({ repoPath: repo.dir });
    await ws.create({ id: 'in-repo', name: 'In the repo', files: { 'index.md': '# A' }, store: 'repo' });
    await ws.create({ id: 'in-repo-2', name: 'Also in the repo', files: { 'index.md': '# B' }, store: 'repo' });
    await ws.create({ id: 'at-home', name: 'At home', files: { 'index.md': '# C' }, store: 'home' });
    await addComment(ws, 'in-repo', { author: sam, body: 'First' });
    await addComment(ws, 'at-home', { author: sam, body: 'Home first' });
    return ws;
  }

  it('starts no git process when nothing changed since the last check', async () => {
    const ws = await library();
    settle();
    const first = await agentInbox(ws);
    expect(first.map((t) => t.messages[0].body).sort()).toEqual(['First', 'Home first']);
    gits();
    for (let i = 0; i < 5; i++) expect(await agentInbox(ws)).toEqual(first);
    expect(gits()).toBe(0);
    // A waiting hook's whole check: nothing to hand over once it holds the comments, and no git.
    expect((await claimFeedback(ws, { agent: 'claude-code', session: 's1' }, undefined, { scoped: false })).count).toBe(2);
    gits();
    for (let i = 0; i < 3; i++) expect((await claimFeedback(ws, { agent: 'claude-code', session: 's1' }, undefined, { scoped: false })).count).toBe(0);
    expect(gits()).toBe(0);
  });

  it('sees a comment, a reply and a status change made by another process on the very next check', async () => {
    const ws = await library();
    settle();
    await agentInbox(ws);
    // Another process (the viewer, another agent) has its own Workspace.
    const other = await Workspace.open({ repoPath: repo.dir });
    await addComment(other, 'in-repo-2', { author: sam, body: 'Second' });
    await addComment(other, 'at-home', { author: sam, body: 'Home second' });
    let now = await agentInbox(ws);
    expect(now.map((t) => t.messages[0].body).sort()).toEqual(['First', 'Home first', 'Home second', 'Second']);
    const thread = now.find((t) => t.messages[0].body === 'First')!;
    await updateThread(other, 'in-repo', thread.id, { author: sam, body: 'And one more thing', status: 'resolved' });
    const home1 = now.find((t) => t.messages[0].body === 'Home first')!;
    await updateThread(other, 'at-home', home1.id, { author: sam, body: 'Home reply' });
    // A resolved thread leaves the agents' inbox; the full list still has it.
    expect((await agentInbox(ws)).some((t) => t.id === thread.id)).toBe(false);
    now = await listFeedback(ws, { status: 'all' });
    expect(now.find((t) => t.id === thread.id)).toMatchObject({ status: 'resolved', messages: [{ body: 'First' }, { body: 'And one more thing' }] });
    expect(now.find((t) => t.id === home1.id)!.messages.map((m) => m.body)).toEqual(['Home first', 'Home reply']);
  });

  it('sees comments after git packs the history ref away from its own file', async () => {
    const ws = await library();
    settle();
    await agentInbox(ws);
    execFileSync('git', ['pack-refs', '--all'], { cwd: repo.dir });
    expect((await agentInbox(ws)).length).toBe(2);
    const other = await Workspace.open({ repoPath: repo.dir });
    await addComment(other, 'in-repo', { author: sam, body: 'After packing' });
    execFileSync('git', ['pack-refs', '--all'], { cwd: repo.dir });
    expect((await agentInbox(ws)).map((t) => t.messages[0].body)).toContain('After packing');
  });

  it('sees a renamed exhibit and a hand-edited comments file', async () => {
    const ws = await library();
    settle();
    await agentInbox(ws);
    const manifest = join(repo.dir, 'exhibits', 'in-the-repo', 'exhibit.json');
    await writeFile(manifest, (await readFile(manifest, 'utf8')).replace('In the repo', 'Renamed by hand'));
    expect((await agentInbox(ws)).find((t) => t.exhibit.id === 'in-repo')!.exhibit.name).toBe('Renamed by hand');
    const comments = join(home.dir, 'comments', 'at-home.json');
    await writeFile(comments, (await readFile(comments, 'utf8')).replace('Home first', 'Home, edited'));
    expect((await agentInbox(ws)).find((t) => t.exhibit.id === 'at-home')!.messages[0].body).toBe('Home, edited');
  });

  it('reads an unchanged exhibit again without git, in a repo and at home', async () => {
    const ws = await library();
    settle();
    for (const id of ['in-repo', 'at-home']) {
      const first = await ws.read(id);
      gits();
      for (let i = 0; i < 4; i++) expect(await ws.read(id)).toEqual(first);
      expect(gits()).toBe(0);
    }
  });

  it('still saves an edit made outside arteffect as a version on the next read', async () => {
    const ws = await library();
    settle();
    for (const [id, file] of [['in-repo', join(repo.dir, 'exhibits', 'in-the-repo', 'index.md')], ['at-home', join(home.dir, 'exhibits', 'at-home', 'index.md')]] as const) {
      const before = await ws.read(id);
      await ws.read(id);
      await writeFile(file, '# Edited in an editor');
      const after = await ws.read(id);
      expect(after.files['index.md']).toBe('# Edited in an editor');
      expect(after.version).not.toBe(before.version);
      expect((await ws.storeFor(id).history(id))[0].summary).toBe('Edit outside arteffect');
      // A new file and a deleted file count too.
      await writeFile(join(file, '..', 'notes.md'), 'More');
      expect(Object.keys((await ws.read(id)).files).sort()).toEqual(['index.md', 'notes.md']);
      await rm(join(file, '..', 'notes.md'));
      expect(Object.keys((await ws.read(id)).files)).toEqual(['index.md']);
      // And the folder is in step again: no more git until something changes.
      await ws.read(id);
      gits();
      await ws.read(id);
      expect(gits()).toBe(0);
    }
  });

  it("reads another process's save on the very next read", async () => {
    const ws = await library();
    settle();
    const other = await Workspace.open({ repoPath: repo.dir });
    for (const id of ['in-repo', 'at-home']) {
      await ws.read(id);
      await ws.read(id);
      const saved = await other.storeFor(id).patch(id, { writes: [{ path: 'index.md', content: '# Saved elsewhere' }], summary: 'Agent save' });
      const now = await ws.read(id);
      expect(now.version).toBe(saved.version);
      expect(now.files['index.md']).toBe('# Saved elsewhere');
    }
  });
});
