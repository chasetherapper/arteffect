import { randomBytes } from 'node:crypto';
import type { DataSource, Provenance } from './manifest.js';
import type { CommentMessage, CommentStatus, CommentThread } from './store.js';
import type { Workspace } from './workspace.js';
import { clearWorking } from './activity.js';

const newId = () => randomBytes(6).toString('hex');
const now = () => new Date().toISOString();

export interface NewComment {
  body: string;
  author: CommentMessage['author'];
  anchor?: CommentThread['anchor'];
}

function provenanceOf(author: CommentMessage['author']): Provenance {
  return author.kind === 'agent' ? { agent: author.name } : { agent: `person:${author.name}` };
}

function clean(body: string): string {
  const b = body.trim();
  if (!b) throw new Error('Comment body must not be empty');
  if (b.length > 10_000) throw new Error('Comment body is too long (10,000 characters max)');
  return b;
}

/** Starts a new comment thread on an exhibit, pinned to its latest version. */
export function addComment(ws: Workspace, id: string, c: NewComment): Promise<CommentThread> {
  const body = clean(c.body);
  return ws.storeFor(id).updateComments(id, `Comment on ${id}`, provenanceOf(c.author), (threads, version) => {
    const at = now();
    const thread: CommentThread = {
      id: newId(),
      status: 'open',
      version,
      anchor: c.anchor,
      messages: [{ id: newId(), author: c.author, body, at }],
      createdAt: at,
      updatedAt: at,
    };
    threads.push(thread);
    return thread;
  });
}

/**
 * Asks an agent for fresh live data: a comment thread marked as a refresh request, so it
 * reaches agents the way any comment does (hooks, `feedback check`, the channel push).
 * The agent calls each data source's MCP tool, saves the files as a new version and
 * replies. While one request is still open, asking again returns it instead of piling up.
 */
export async function requestRefresh(ws: Workspace, id: string, author: CommentMessage['author'], files?: string[]): Promise<{ thread: CommentThread; existing: boolean }> {
  const snap = await ws.storeFor(id).read(id);
  const sources = snap.manifest.dataSources ?? [];
  if (!sources.length) throw new Error(`${id} has no data sources to refresh`);
  const wanted = files?.length ? sources.filter((s) => files.includes(s.file)) : sources;
  if (!wanted.length) throw new Error(`None of those files is a data source of ${id}`);
  const open = (await ws.storeFor(id).comments(id)).find((t) => t.status === 'open' && t.anchor?.refresh);
  if (open) return { thread: open, existing: true };
  const thread = await addComment(ws, id, {
    author,
    body: refreshBody(wanted),
    anchor: { refresh: { files: wanted.map((s) => s.file) } },
  });
  return { thread, existing: false };
}

/** What a refresh request tells the agent: each file, the tool that fills it and how. */
export function refreshBody(sources: DataSource[]): string {
  const lines = sources.map((s) => {
    const args = s.arguments && Object.keys(s.arguments).length ? ` with arguments ${JSON.stringify(s.arguments)}` : '';
    return `- ${s.file}: call the "${s.tool}" tool on the "${s.server}" MCP server${args}.${s.instructions ? ` ${s.instructions.trim()}` : ''}`;
  });
  return [
    'Refresh the live data. For each file below, call its MCP tool, write the result into the file in the same shape the page already reads, and save all of them with exhibit_patch as one new version. Then reply with status "addressed" and what changed. If a tool is not connected, reply saying so instead.',
    ...lines,
  ].join('\n');
}

export interface ThreadUpdate {
  author: CommentMessage['author'];
  body?: string;
  status?: CommentStatus;
  /** With status "addressed": the version that addressed it. Defaults to the latest. */
  addressedIn?: string;
}

/** Replies to a thread and/or changes its status. */
export async function updateThread(ws: Workspace, id: string, threadId: string, u: ThreadUpdate): Promise<CommentThread> {
  const thread = await writeThread(ws, id, threadId, u);
  // An agent's reply ends its "working on it" heartbeat.
  if (u.author.kind === 'agent') await clearWorking(threadId);
  return thread;
}

function writeThread(ws: Workspace, id: string, threadId: string, u: ThreadUpdate): Promise<CommentThread> {
  const summary = u.status ? `Mark comment ${threadId} ${u.status}` : `Reply to comment ${threadId}`;
  return ws.storeFor(id).updateComments(id, summary, provenanceOf(u.author), (threads, version) => {
    const thread = threads.find((t) => t.id === threadId);
    if (!thread) throw new Error(`No comment thread ${threadId} on ${id}`);
    if (u.body === undefined && !u.status) throw new Error('Give a reply body, a status, or both');
    const at = now();
    if (u.body !== undefined) thread.messages.push({ id: newId(), author: u.author, body: clean(u.body), at });
    if (u.status) {
      thread.status = u.status;
      if (u.status === 'addressed') thread.addressedIn = u.addressedIn ?? version;
      if (u.status === 'open') delete thread.addressedIn;
    }
    thread.updatedAt = at;
    return thread;
  });
}

export interface FeedbackItem extends CommentThread {
  exhibit: { id: string; name: string; store: string };
}

/** Comment threads across exhibits, filtered by status (default: open). */
export async function listFeedback(ws: Workspace, opts: { id?: string; status?: CommentStatus | 'all' } = {}): Promise<FeedbackItem[]> {
  const status = opts.status ?? 'open';
  const exhibits = opts.id ? [await ws.storeFor(opts.id).list().then((l) => l.find((e) => e.id === opts.id)!)] : await ws.list();
  const out: FeedbackItem[] = [];
  for (const e of exhibits) {
    for (const t of await ws.storeFor(e.id).comments(e.id)) {
      if (status === 'all' || t.status === status) out.push({ ...t, exhibit: { id: e.id, name: e.name, store: e.store } });
    }
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
