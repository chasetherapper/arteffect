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

  it('lists the tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'exhibit_board', 'exhibit_check', 'exhibit_comment', 'exhibit_create', 'exhibit_diff', 'exhibit_feedback_list', 'exhibit_feedback_reply', 'exhibit_feedback_working', 'exhibit_history', 'exhibit_kinds', 'exhibit_list', 'exhibit_move', 'exhibit_patch', 'exhibit_read', 'exhibit_revert',
    ]);
  });

  it('runs create, patch, read, history, diff and revert end to end', async () => {
    const created = await call('exhibit_create', {
      name: 'Release notes',
      type: 'markdown',
      files: { 'index.md': '# v1\n\n- First release\n' },
      tags: ['release'],
      provenance: { agent: 'test-agent', model: 'test-model' },
    });
    expect(created.isError).toBeFalsy();
    const { id, version: v1 } = created.structuredContent;

    const patched = await call('exhibit_patch', {
      id,
      baseVersion: v1,
      edits: [{ path: 'index.md', oldText: '- First release', newText: '- First release\n- Faster startup' }],
      summary: 'Add startup note',
    });
    expect(patched.isError).toBeFalsy();
    const v2 = patched.structuredContent.version;

    const stale = await call('exhibit_patch', { id, baseVersion: v1, edits: [{ path: 'index.md', oldText: '# v1', newText: '# v1.0' }] });
    expect(stale.isError).toBe(true);
    expect(stale.structuredContent.latest.version).toBe(v2);
    // The same {status, reason, message, next} as the CLI's --json errors, likeliest fix first.
    expect(stale.structuredContent).toMatchObject({ status: 'error', reason: 'version_conflict', conflict: true });
    expect(stale.structuredContent.next[0].tool).toEqual({ name: 'exhibit_read', arguments: { id } });
    expect(stale.content[0].text).toContain('Next:\n- exhibit_read');

    const missing = await call('exhibit_read', { id: 'no-such-exhibit' });
    expect(missing.isError).toBe(true);
    expect(missing.structuredContent).toMatchObject({ status: 'error', reason: 'exhibit_not_found' });
    expect(missing.structuredContent.next[0]).toMatchObject({ command: 'arteffect ls no-such-exhibit', tool: { name: 'exhibit_list' } });

    const read = await call('exhibit_read', { id });
    expect(read.structuredContent.files['index.md']).toContain('Faster startup');

    const list = await call('exhibit_list', { tag: 'release' });
    expect(list.structuredContent.exhibits).toHaveLength(1);

    const history = await call('exhibit_history', { id });
    expect(history.structuredContent.versions.map((v: any) => v.summary)).toEqual(['Add startup note', 'Create Release notes']);

    const diff = await call('exhibit_diff', { id, from: v1 });
    expect(diff.content[0].text).toContain('+- Faster startup');

    const reverted = await call('exhibit_revert', { id, version: v1 });
    expect(reverted.isError).toBeFalsy();
    const after = await call('exhibit_read', { id });
    expect(after.structuredContent.files['index.md']).not.toContain('Faster startup');

    const resource = await client.readResource({ uri: `arteffect://exhibit/${id}` });
    expect(JSON.parse((resource.contents[0] as { text: string }).text).manifest.id).toBe(id);
  });

  it('returns readable errors', async () => {
    const r = await call('exhibit_read', { id: 'does-not-exist' });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/No exhibit/);
  });
});
