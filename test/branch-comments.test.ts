import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { Workspace, commentsGoOnBranch } from '../src/workspace.js';
import { addComment, listFeedback, updateThread } from '../src/comments.js';
import { tempHome, tempRepo } from './helpers.js';

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim();
const agent = { kind: 'agent' as const, name: 'claude-code' };
const person = { kind: 'person' as const, name: 'Chase' };

/** A cloud session (can push only its branch) hands comments to a person's clone through the branch. */
describe('comments that travel with the branch (exhibits/.comments/)', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let cloud: Awaited<ReturnType<typeof tempRepo>>;
  let mac: Awaited<ReturnType<typeof tempRepo>>;
  const was = process.env.ARTEFFECT_COMMENTS_ON_BRANCH;
  beforeEach(async () => {
    home = await tempHome();
    cloud = await tempRepo();
    mac = await tempRepo();
  });
  afterEach(async () => {
    if (was === undefined) delete process.env.ARTEFFECT_COMMENTS_ON_BRANCH;
    else process.env.ARTEFFECT_COMMENTS_ON_BRANCH = was;
    await home.cleanup();
    await cloud.cleanup();
    await mac.cleanup();
  });

  const inCloud = () => {
    process.env.ARTEFFECT_COMMENTS_ON_BRANCH = '1';
    return Workspace.open({ repoPath: cloud.dir });
  };
  const onMac = () => {
    process.env.ARTEFFECT_COMMENTS_ON_BRANCH = '0';
    return Workspace.open({ repoPath: mac.dir });
  };
  const push = () => {
    git(cloud.dir, 'add', '-A');
    git(cloud.dir, 'commit', '--quiet', '-m', 'exhibit + comments');
  };
  const pull = () => git(mac.dir, 'pull', '--quiet', cloud.dir, 'HEAD');

  it('is on in cloud sessions, GitHub Actions and Codespaces, and can be forced either way', () => {
    expect(commentsGoOnBranch({ CLAUDE_CODE_REMOTE: 'true' })).toBe(true);
    expect(commentsGoOnBranch({ GITHUB_ACTIONS: 'true' })).toBe(true);
    expect(commentsGoOnBranch({ CODESPACES: 'true' })).toBe(true);
    expect(commentsGoOnBranch({})).toBe(false);
    expect(commentsGoOnBranch({ CLAUDE_CODE_REMOTE: 'true', ARTEFFECT_COMMENTS_ON_BRANCH: '0' })).toBe(false);
    expect(commentsGoOnBranch({ ARTEFFECT_COMMENTS_ON_BRANCH: '1' })).toBe(true);
  });

  it('writes the cloud agent\'s comments next to the exhibits and brings them in on the other clone', async () => {
    const c = await inCloud();
    const snap = await c.create({ name: 'Review me', type: 'html', files: { 'index.html': '<h1 id="t">Hi</h1>' } });
    const id = snap.manifest.id;
    const t = await addComment(c, id, { author: agent, body: 'Is this title right?', type: 'question', anchor: { element: { selector: '#t', tag: 'h1#t' } } });
    const file = join(cloud.dir, 'exhibits', '.comments', `${id}.json`);
    expect(JSON.parse(await readFile(file, 'utf8')).threads.map((x: { id: string }) => x.id)).toEqual([t.id]);
    expect(existsSync(join(cloud.dir, 'exhibits', '.comments', 'README.md'))).toBe(true);
    // The .comments folder is not an exhibit.
    expect(await c.repo!.ids()).toEqual([id]);
    push();

    pull();
    const m = await onMac();
    const got = await m.storeFor(id).comments(id);
    expect(got).toHaveLength(1);
    expect(got[0].messages[0].body).toBe('Is this title right?');
    expect(got[0].type).toBe('question');
    // The cloud's save isn't in this clone, so the thread points at this clone's latest save.
    const local = (await m.storeFor(id).history(id))[0].version;
    expect(got[0].version).toBe(local);
    // Imported comments are recorded on this clone's history ref, not left only in the file.
    expect(git(mac.dir, 'show', `refs/exhibits/history:comments/${id}.json`)).toContain('Is this title right?');
    // The person's clone doesn't write the file back.
    expect(git(mac.dir, 'status', '--porcelain')).toBe('');
  });

  it('brings each version of the file in once, so what the person does afterwards sticks', async () => {
    const c = await inCloud();
    const id = (await c.create({ name: 'Two', type: 'markdown', files: { 'index.md': '# A' } })).manifest.id;
    const t = await addComment(c, id, { author: agent, body: 'First question' });
    push();
    pull();
    const m = await onMac();
    await m.storeFor(id).comments(id);
    await updateThread(m, id, t.id, { author: person, status: 'resolved', body: 'Done' });
    const again = await (await onMac()).storeFor(id).comments(id);
    expect(again[0].status).toBe('resolved');
    expect(again[0].messages.map((x) => x.body)).toEqual(['First question', 'Done']);

    // The agent follows up on the branch: the new message comes in and nothing is lost.
    const c2 = await inCloud();
    await new Promise((r) => setTimeout(r, 5));
    await updateThread(c2, id, t.id, { author: agent, body: 'One more thing' });
    const t2 = await addComment(c2, id, { author: agent, body: 'Second question' });
    push();
    pull();
    const after = await (await onMac()).storeFor(id).comments(id);
    expect(after.map((x) => x.id)).toEqual([t.id, t2.id]);
    expect(after[0].messages.map((x) => x.body)).toEqual(['First question', 'Done', 'One more thing']);
  });

  it('picks up a file that changes while the store is open (a pull with the viewer running)', async () => {
    const c = await inCloud();
    const id = (await c.create({ name: 'Live', type: 'markdown', files: { 'index.md': '# A' } })).manifest.id;
    push();
    pull();
    const m = await onMac();
    expect(await m.storeFor(id).comments(id)).toEqual([]);
    await addComment(c, id, { author: agent, body: 'Arrived later' });
    push();
    pull();
    expect((await listFeedback(m)).map((t) => t.messages[0].body)).toEqual(['Arrived later']);
    expect((await m.storeFor(id).comments(id)).map((x) => x.messages[0].body)).toEqual(['Arrived later']);
  });

  it('ignores files for exhibits this clone doesn\'t have, and malformed threads', async () => {
    const m = await onMac();
    const id = (await m.create({ name: 'Mine', type: 'markdown', files: { 'index.md': '# A' } })).manifest.id;
    execFileSync('mkdir', ['-p', join(mac.dir, 'exhibits', '.comments')]);
    await writeFile(join(mac.dir, 'exhibits', '.comments', 'nope-123456.json'), JSON.stringify({ threads: [{ id: 'x' }] }));
    await writeFile(join(mac.dir, 'exhibits', '.comments', `${id}.json`), JSON.stringify({ threads: [{ id: 'bad' }, null] }));
    const again = await onMac();
    expect(await again.storeFor(id).comments(id)).toEqual([]);
  });

  it('exports a clone\'s comments by hand with history export', async () => {
    const m = await onMac();
    const id = (await m.create({ name: 'By hand', type: 'markdown', files: { 'index.md': '# A' } })).manifest.id;
    await addComment(m, id, { author: person, body: 'Note' });
    expect(existsSync(join(mac.dir, 'exhibits', '.comments', `${id}.json`))).toBe(false);
    const files = await m.repo!.exportBranchComments();
    expect(files).toEqual([join(realpathSync(mac.dir), 'exhibits', '.comments', `${id}.json`)]);
    expect(JSON.parse(await readFile(files[0], 'utf8')).threads[0].messages[0].body).toBe('Note');
  });
});
