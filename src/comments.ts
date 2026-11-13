import { randomBytes } from 'node:crypto';
import type { Provenance } from './manifest.js';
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
