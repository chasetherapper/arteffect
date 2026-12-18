// A small MCP server over stdio for the live-dashboard tests: one read-only tool that
// counts its calls, one that isn't marked read-only, and one that fails.
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';

let calls = 0;
const server = new McpServer({ name: 'fake-queue', version: '1.0.0' });
server.registerTool(
  'list_items',
  { description: 'Lists the queue', inputSchema: z.object({ limit: z.number().optional() }), annotations: { readOnlyHint: true } },
  async ({ limit }) => {
    calls++;
    const items = Array.from({ length: Math.min(limit ?? 3, 3) }, (_, i) => ({ id: `q-${i + 1}`, title: `Item ${i + 1}` }));
    return { content: [{ type: 'text', text: JSON.stringify({ calls, items, token: process.env.FAKE_TOKEN ?? null }) }] };
  },
);
server.registerTool('close_item', { description: 'Closes an item', inputSchema: z.object({ id: z.string() }) }, async () => ({ content: [{ type: 'text', text: 'closed' }] }));
server.registerTool('broken', { description: 'Always fails', inputSchema: z.object({}), annotations: { readOnlyHint: true } }, async () => ({ isError: true, content: [{ type: 'text', text: 'the queue is down' }] }));
await server.connect(new StdioServerTransport());
