import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createServer } from '../src/mcp.js';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { tempHome, tempRepo } from './helpers.js';

type Result = { isError?: boolean; content: { type: string; text: string }[]; structuredContent?: any };

describe('edited by hand notice', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let repo: Awaited<ReturnType<typeof tempRepo>> | undefined;
  let client: Client;
  const connect = async (repoPath?: string) => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer({ repoPath }).connect(a);
    client = new Client({ name: 'agent', version: '1' });
    await client.connect(b);
  };
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as Result;
  const said = (r: Result) => r.content.map((c) => c.text).join('\n');
  const create = (store?: 'home' | 'repo') =>
    call('exhibit_create', { name: 'Notes', type: 'markdown', files: { 'index.md': '# One\n' }, provenance: { agent: 'claude-code' }, ...(store ? { store } : {}) });

  beforeEach(async () => {
    home = await tempHome();
  });
  afterEach(async () => {
    await client?.close();
    await repo?.cleanup();
    repo = undefined;
    await home.cleanup();
  });

  it('tells the agent on read and patch after a person edits in the viewer, and marks the history', async () => {
    await connect();
    const ws = await Workspace.open();
    const viewer: Viewer = await startViewer(ws, { port: 0 });
    try {
      const created = await create();
      const { id, version: agentSave } = created.structuredContent;
      const r = await fetch(`${viewer.url}/api/exhibits/${id}/source`, {
        method: 'POST',
        headers: { 'x-arteffect': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ content: '# One, by hand\n', baseVersion: agentSave, name: 'chase' }),
      });
      expect(r.status).toBe(200);

      const read = await call('exhibit_read', { id });
      expect(read.structuredContent.handEdits).toMatchObject({ since: agentSave, edits: [{ by: 'chase', files: ['index.md'] }] });
      expect(said(read)).toMatch(/Edited by hand.*\n- \w+ by chase: index\.md/);
      expect(said(read)).toContain(`exhibit_diff with id "${id}" and from "${agentSave}"`);

      // A patch written against the agent's old version is refused, and says why.
      const stale = await call('exhibit_patch', { id, baseVersion: agentSave, writes: [{ path: 'index.md', content: '# Two\n' }] });
      expect(stale.isError).toBe(true);
      expect(said(stale)).toContain('by chase: index.md');

      const patched = await call('exhibit_patch', { id, edits: [{ path: 'index.md', oldText: 'by hand', newText: 'kept' }], provenance: { agent: 'claude-code' } });
      expect(patched.isError).toBeFalsy();
      expect(patched.structuredContent.handEdits.edits[0]).toMatchObject({ by: 'chase', files: ['index.md'] });
      expect(said(patched)).toContain('Edited by hand');

      // The agent has saved on top, so the notice is gone.
      const again = await call('exhibit_read', { id });
      expect(again.structuredContent.handEdits).toBeUndefined();
      expect(said(again)).not.toContain('Edited by hand');

      const history = await call('exhibit_history', { id });
      expect(history.structuredContent.versions.map((v: { handEdit?: boolean }) => !!v.handEdit)).toEqual([false, true, false]);
      expect(said(history).split('\n')[1]).toContain('[hand edit]');
    } finally {
      await viewer.close();
    }
  });

  it('tells the agent when the files were edited on disk outside arteffect (home store)', async () => {
    await connect();
    const ws = await Workspace.open();
    const { id, version } = (await create('home')).structuredContent;
    await writeFile(join(ws.home.exhibitsDir, id, 'index.md'), '# Edited in an editor\n');
    const read = await call('exhibit_read', { id });
    expect(read.structuredContent.files['index.md']).toContain('Edited in an editor');
    expect(read.structuredContent.handEdits).toMatchObject({ since: version, edits: [{ by: 'someone outside arteffect', files: ['index.md'] }] });
    expect(said(read)).toContain('by someone outside arteffect: index.md');
  });

  it('tells the agent when the files were edited on disk outside arteffect (repo store), on patch too', async () => {
    repo = await tempRepo();
    await connect(repo.dir);
    const { id, version } = (await create('repo')).structuredContent;
    await writeFile(join(repo.dir, 'exhibits', 'notes', 'extra.md'), 'new file\n');
    const patched = await call('exhibit_patch', { id, edits: [{ path: 'index.md', oldText: 'One', newText: 'Two' }] });
    expect(patched.isError).toBeFalsy();
    expect(patched.structuredContent.handEdits).toMatchObject({ since: version, edits: [{ by: 'someone outside arteffect', files: ['extra.md'] }] });
    expect(said(patched)).toContain('by someone outside arteffect: extra.md');
    expect((await call('exhibit_read', { id })).structuredContent.handEdits).toBeUndefined();
  });

  it('says nothing when only the agent saved', async () => {
    await connect();
    const { id, version } = (await create()).structuredContent;
    const patched = await call('exhibit_patch', { id, baseVersion: version, edits: [{ path: 'index.md', oldText: 'One', newText: 'Two' }] });
    expect(patched.structuredContent.handEdits).toBeUndefined();
    expect(said(patched)).not.toContain('Edited by hand');
    const read = await call('exhibit_read', { id });
    expect(read.structuredContent.handEdits).toBeUndefined();
    expect(read.content).toHaveLength(1);
    const history = await call('exhibit_history', { id });
    expect(history.structuredContent.versions.every((v: { handEdit?: boolean }) => !v.handEdit)).toBe(true);
  });
});
