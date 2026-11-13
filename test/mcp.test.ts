import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createServer } from '../src/mcp.js';
import { tempHome } from './helpers.js';

describe('MCP server', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let client: Client;
  beforeEach(async () => {
    home = await tempHome();
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer().connect(a);
    client = new Client({ name: 'test-agent', version: '1.0.0' });
    await client.connect(b);
  });
  afterEach(async () => {
    await client.close();
    await home.cleanup();
  });

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args });
    return r as { isError?: boolean; content: { type: string; text: string }[]; structuredContent?: any };
  };

  it('lists the v1 tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'artifact_create', 'artifact_diff', 'artifact_history', 'artifact_list', 'artifact_move', 'artifact_patch', 'artifact_read', 'artifact_revert',
    ]);
  });

  it('runs create, patch, read, history, diff and revert end to end', async () => {
    const created = await call('artifact_create', {
      name: 'Release notes',
      type: 'markdown',
      files: { 'index.md': '# v1\n\n- First release\n' },
      tags: ['release'],
      provenance: { agent: 'test-agent', model: 'test-model' },
    });
    expect(created.isError).toBeFalsy();
    const { id, version: v1 } = created.structuredContent;

    const patched = await call('artifact_patch', {
      id,
      baseVersion: v1,
      edits: [{ path: 'index.md', oldText: '- First release', newText: '- First release\n- Faster startup' }],
      summary: 'Add startup note',
    });
    expect(patched.isError).toBeFalsy();
    const v2 = patched.structuredContent.version;

    const stale = await call('artifact_patch', { id, baseVersion: v1, edits: [{ path: 'index.md', oldText: '# v1', newText: '# v1.0' }] });
    expect(stale.isError).toBe(true);
    expect(stale.structuredContent.latest.version).toBe(v2);

    const read = await call('artifact_read', { id });
    expect(read.structuredContent.files['index.md']).toContain('Faster startup');

    const list = await call('artifact_list', { tag: 'release' });
    expect(list.structuredContent.artifacts).toHaveLength(1);

    const history = await call('artifact_history', { id });
    expect(history.structuredContent.versions.map((v: any) => v.summary)).toEqual(['Add startup note', 'Create Release notes']);

    const diff = await call('artifact_diff', { id, from: v1 });
    expect(diff.content[0].text).toContain('+- Faster startup');

    const reverted = await call('artifact_revert', { id, version: v1 });
    expect(reverted.isError).toBeFalsy();
    const after = await call('artifact_read', { id });
    expect(after.structuredContent.files['index.md']).not.toContain('Faster startup');

    const resource = await client.readResource({ uri: `arteffect://artifact/${id}` });
    expect(JSON.parse((resource.contents[0] as { text: string }).text).manifest.id).toBe(id);
  });

  it('returns readable errors', async () => {
    const r = await call('artifact_read', { id: 'does-not-exist' });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/No artifact/);
  });
});
