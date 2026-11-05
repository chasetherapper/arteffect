import { McpServer, ResourceTemplate, type CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { ArtifactTypeSchema, ProvenanceSchema } from './manifest.js';
import { VersionConflictError, type ArtifactSnapshot } from './store.js';
import { Workspace } from './workspace.js';

export const SERVER_NAME = 'arteffect';
export const SERVER_VERSION = '0.1.0';

const INSTRUCTIONS = `arteffect stores artifacts (HTML pages, Markdown documents, SVGs and data files) with full version history.
Artifacts live in a home store shared across every repo, or in the current repo's store when they belong with the code.
- Before making something new, call artifact_list to see if an artifact already exists that you should update instead.
- Edit with artifact_patch using exact find-and-replace edits, and pass the baseVersion you read so you never overwrite someone else's change.
- Pass provenance (your agent name, model and task) on every write so people can see who changed what.`;

const storeArg = z.enum(['home', 'repo']);
const repoArg = z
  .string()
  .optional()
  .describe('Absolute path of a repo to use instead of the one the server was started with');
const provenanceArg = ProvenanceSchema.optional().describe('Who is making this change: agent name, model and task');

const editSchema = z.object({
  path: z.string().describe('File inside the artifact, e.g. "index.html"'),
  oldText: z.string().describe('Exact text to replace. Must match exactly once unless replaceAll is true.'),
  newText: z.string(),
  replaceAll: z.boolean().optional(),
});

export interface ServerOptions {
  /** Repo whose store to include, besides the home store. */
  repoPath?: string;
}

/** Builds the arteffect MCP server. */
export function createServer(opts: ServerOptions = {}): McpServer {
  const workspaces = new Map<string, Promise<Workspace>>();
  const workspace = (repo?: string) => {
    const key = repo ?? opts.repoPath ?? '';
    if (!workspaces.has(key)) workspaces.set(key, Workspace.open({ repoPath: key || undefined }));
    return workspaces.get(key)!;
  };

  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: INSTRUCTIONS });

  server.registerTool(
    'artifact_create',
    {
      title: 'Create artifact',
      description:
        'Create a new artifact from a name, a type and its files. Returns its id and first version. Use store "repo" only when the artifact belongs with the current repo\'s code.',
      inputSchema: z.object({
        name: z.string().describe('Display name'),
        type: ArtifactTypeSchema.describe('html, markdown, svg or data'),
        files: z
          .record(z.string(), z.string())
          .describe('Map of relative file path to text content. Must include the entry file (index.html, index.md, index.svg or data.json by default).'),
        entry: z.string().optional().describe('File to render, if not the default for the type'),
        description: z.string().optional(),
        tags: z.array(z.string()).optional(),
        data: z.record(z.string(), z.string()).optional().describe('Named data files the page reads, e.g. {"sales": "data/sales.json"}'),
        network: z.array(z.string()).optional().describe('Hosts the page may load from, e.g. ["cdn.jsdelivr.net"]. Default none.'),
        store: storeArg.optional().describe('Where to keep it. Default "home".'),
        summary: z.string().optional().describe('One-line description of this version'),
        provenance: provenanceArg,
        repo: repoArg,
      }),
    },
    (args) =>
      run(async () => {
        const ws = await workspace(args.repo);
        const snap = await ws.create({
          ...args,
          permissions: args.network ? { network: args.network } : undefined,
        });
        return { content: [text(`Created ${snap.manifest.id} at version ${short(snap.version)} in the ${snap.store} store.`)], structuredContent: brief(snap) };
      }),
  );

  server.registerTool(
    'artifact_patch',
    {
      title: 'Edit artifact',
      description:
        'Change an artifact with exact find-and-replace edits, whole-file writes, deletions or manifest changes. All changes land together as one new version. Pass baseVersion from your last read; if the artifact changed since, the patch fails and returns the latest version.',
      inputSchema: z.object({
        id: z.string(),
        baseVersion: z.string().optional().describe('Version your edits are based on'),
        edits: z.array(editSchema).optional(),
        writes: z.array(z.object({ path: z.string(), content: z.string() })).optional().describe('Create or replace whole files'),
        deletes: z.array(z.string()).optional().describe('Files to remove'),
        name: z.string().optional(),
        description: z.string().optional(),
        tags: z.array(z.string()).optional(),
        entry: z.string().optional(),
        data: z.record(z.string(), z.string()).optional(),
        network: z.array(z.string()).optional(),
        summary: z.string().optional().describe('One-line description of this change'),
        provenance: provenanceArg,
        repo: repoArg,
      }),
    },
    (args) =>
      run(async () => {
        const ws = await workspace(args.repo);
        const store = ws.storeFor(args.id);
        const snap = await store.patch(args.id, {
          baseVersion: args.baseVersion,
          edits: args.edits,
          writes: args.writes,
          deletes: args.deletes,
          manifest: {
            name: args.name,
            description: args.description,
            tags: args.tags,
            entry: args.entry,
            data: args.data,
            permissions: args.network ? { network: args.network } : undefined,
          },
          summary: args.summary,
          provenance: args.provenance,
        });
        return { content: [text(`${args.id} is now at version ${short(snap.version)}.`)], structuredContent: brief(snap) };
      }),
  );

  server.registerTool(
    'artifact_read',
    {
      title: 'Read artifact',
      description: 'Return an artifact\'s manifest and files, at the latest version or a given one.',
      inputSchema: z.object({ id: z.string(), version: z.string().optional(), repo: repoArg }),
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const snap = await (await workspace(args.repo)).read(args.id, args.version);
        return { content: [text(JSON.stringify(full(snap), null, 2))], structuredContent: full(snap) };
      }),
  );

  server.registerTool(
    'artifact_list',
    {
      title: 'List artifacts',
      description: 'List artifacts across the home store and the repo store, newest first. Filter by text, tag, type or store.',
      inputSchema: z.object({
        query: z.string().optional().describe('Matches id, name, description and tags'),
        tag: z.string().optional(),
        type: ArtifactTypeSchema.optional(),
        store: storeArg.optional(),
        repo: repoArg,
      }),
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const items = await (await workspace(args.repo)).list(args);
        const lines = items.map((a) => `${a.id}  ${a.type}  ${a.store}  ${short(a.version)}  ${a.name}`);
        return {
          content: [text(lines.length ? lines.join('\n') : 'No artifacts yet.')],
          structuredContent: { artifacts: items },
        };
      }),
  );

  server.registerTool(
    'artifact_history',
    {
      title: 'Artifact history',
      description: 'List an artifact\'s versions, newest first, with who made each change.',
      inputSchema: z.object({ id: z.string(), limit: z.number().int().min(1).max(500).optional(), repo: repoArg }),
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const ws = await workspace(args.repo);
        const versions = await ws.storeFor(args.id).history(args.id, args.limit);
        const lines = versions.map((v) => `${short(v.version)}  ${v.date}  ${v.summary}${v.agent ? `  (${[v.agent, v.model].filter(Boolean).join(', ')})` : ''}`);
        return { content: [text(lines.join('\n'))], structuredContent: { id: args.id, versions } };
      }),
  );

  server.registerTool(
    'artifact_diff',
    {
      title: 'Diff artifact versions',
      description: 'Show a unified diff of an artifact between two versions. "to" defaults to the latest.',
      inputSchema: z.object({ id: z.string(), from: z.string(), to: z.string().optional(), repo: repoArg }),
      annotations: { readOnlyHint: true },
    },
    (args) =>
      run(async () => {
        const ws = await workspace(args.repo);
        const diff = await ws.storeFor(args.id).diff(args.id, args.from, args.to);
        return { content: [text(diff || 'No differences.')], structuredContent: { id: args.id, diff } };
      }),
  );

  server.registerTool(
    'artifact_revert',
    {
      title: 'Revert artifact',
      description: 'Restore an earlier version as a new version. Nothing in the history is lost.',
      inputSchema: z.object({ id: z.string(), version: z.string(), provenance: provenanceArg, repo: repoArg }),
    },
    (args) =>
      run(async () => {
        const ws = await workspace(args.repo);
        const snap = await ws.storeFor(args.id).revert(args.id, args.version, args.provenance);
        return { content: [text(`Reverted ${args.id} to ${short(args.version)}; new version ${short(snap.version)}.`)], structuredContent: brief(snap) };
      }),
  );

  server.registerTool(
    'artifact_move',
    {
      title: 'Move artifact',
      description: 'Move an artifact between the home store and the current repo\'s store. Earlier history stays where it was.',
      inputSchema: z.object({ id: z.string(), to: storeArg, provenance: provenanceArg, repo: repoArg }),
    },
    (args) =>
      run(async () => {
        const snap = await (await workspace(args.repo)).move(args.id, args.to, args.provenance);
        return { content: [text(`Moved ${args.id} to the ${args.to} store.`)], structuredContent: brief(snap) };
      }),
  );

  server.registerResource(
    'artifact',
    new ResourceTemplate('arteffect://artifact/{id}', {
      list: async () => {
        const items = await (await workspace()).list();
        return {
          resources: items.map((a) => ({
            uri: `arteffect://artifact/${a.id}`,
            name: a.id,
            title: a.name,
            description: a.description,
            mimeType: 'application/json',
          })),
        };
      },
    }),
    { title: 'Artifact', description: 'An artifact\'s manifest and files at its latest version', mimeType: 'application/json' },
    async (uri, vars) => {
      const id = String(vars.id);
      const snap = await (await workspace()).read(id);
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(full(snap), null, 2) }] };
    },
  );

  return server;
}

function text(t: string) {
  return { type: 'text' as const, text: t };
}

function short(v: string) {
  return v.slice(0, 12);
}

function brief(s: ArtifactSnapshot) {
  return { id: s.manifest.id, name: s.manifest.name, type: s.manifest.type, version: s.version, store: s.store, files: Object.keys(s.files) };
}

function full(s: ArtifactSnapshot) {
  return { version: s.version, store: s.store, manifest: s.manifest, files: s.files };
}

/** Runs a tool body, turning failures into tool errors the agent can read and act on. */
async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof VersionConflictError) {
      return { isError: true, content: [text(err.message)], structuredContent: { conflict: true, latest: full(err.current) } };
    }
    const message = err instanceof z.ZodError ? z.prettifyError(err) : err instanceof Error ? err.message : String(err);
    return { isError: true, content: [text(message)] };
  }
}
