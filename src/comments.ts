import { randomBytes } from 'node:crypto';
import type { DataSource, Provenance } from './manifest.js';
import { applyEdit, COMMENT_SCHEMA_VERSION, COMMENT_SEVERITIES, COMMENT_TYPES, commentType, isBinary, VersionConflictError } from './store.js';
import type { CommentMessage, CommentSeverity, CommentStatus, CommentThread, CommentType, ProposedEdit } from './store.js';
import type { Workspace } from './workspace.js';
import { clearWorking } from './activity.js';
import { checkLease, personMessageIds as personIds, settleLease, type LeaseHolder } from './delivery.js';
import { agentDisplayName } from './agent-names.js';

const newId = () => randomBytes(6).toString('hex');
const now = () => new Date().toISOString();

export interface NewComment {
  body: string;
  author: CommentMessage['author'];
  anchor?: CommentThread['anchor'];
  /** What the thread is for. Defaults to "comment" ("proposal" when it carries an edit). */
  type?: CommentType;
  severity?: CommentSeverity;
  target?: string;
  /** An exact find-and-replace edit a person can approve. Checked against the latest version. */
  proposal?: ProposedEdit;
}

/**
 * Throws unless `type` is a known comment type, given bare ("proposal") or with this
 * schema version ("proposal@1"). Undefined passes. Never guesses a type from other text.
 */
export function checkType(type: unknown): CommentType | undefined {
  if (type === undefined || type === null || type === '') return undefined;
  if (typeof type !== 'string') throw new Error('Comment type must be a string');
  const [name, version, ...more] = type.split('@');
  if (!COMMENT_TYPES.includes(name as CommentType) || more.length) throw new Error(`Unknown comment type "${type}" (use ${COMMENT_TYPES.join(', ')})`);
  if (version !== undefined && version !== String(COMMENT_SCHEMA_VERSION)) throw new Error(`Comment type "${type}": this version of arteffect writes ${name}@${COMMENT_SCHEMA_VERSION}`);
  return name as CommentType;
}

/** Types that may carry a proposed edit. */
const EDIT_TYPES: readonly CommentType[] = ['proposal', 'fix', 'data-change'];

function checkSeverity(s: unknown): CommentSeverity | undefined {
  if (s === undefined || s === null || s === '') return undefined;
  if (!COMMENT_SEVERITIES.includes(s as CommentSeverity)) throw new Error(`Unknown severity "${String(s)}" (use ${COMMENT_SEVERITIES.join(', ')})`);
  return s as CommentSeverity;
}

/** Whether a thread asks a person to decide: approve or reject. Only a known, versioned type does. */
export function decidable(t: Pick<CommentThread, 'type' | 'schema' | 'proposal'>): boolean {
  const type = commentType(t);
  return type === 'proposal' || type === 'question' || type === 'approve' || type === 'data-change' || (type === 'fix' && !!t.proposal);
}

/** Checks a proposed edit applies to a file's current text, and returns the edit as stored. */
function checkProposal(files: Record<string, unknown>, e: ProposedEdit): ProposedEdit {
  if (!e || typeof e !== 'object' || typeof e.path !== 'string' || typeof e.oldText !== 'string' || typeof e.newText !== 'string') {
    throw new Error('A proposed edit needs path, oldText and newText');
  }
  if (e.replaceAll !== undefined && typeof e.replaceAll !== 'boolean') throw new Error('Proposed edit: replaceAll must be true or false');
  const extra = Object.keys(e).filter((k) => !['path', 'oldText', 'newText', 'replaceAll'].includes(k));
  if (extra.length) throw new Error(`Proposed edit: unknown field ${extra.join(', ')}`);
  if (e.oldText.length > 50_000 || e.newText.length > 50_000) throw new Error('Proposed edit is too long (50,000 characters max per side)');
  if (!(e.path in files)) throw new Error(`Proposed edit: ${e.path} is not a file of this exhibit`);
  const content = files[e.path];
  if (isBinary(content as never)) throw new Error(`Proposed edit: ${e.path} is a binary file`);
  if (e.oldText === e.newText) throw new Error('Proposed edit: oldText and newText are the same');
  applyEdit(content as string, { ...e });
  return { path: e.path, oldText: e.oldText, newText: e.newText, ...(e.replaceAll ? { replaceAll: true } : {}) };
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
export async function addComment(ws: Workspace, id: string, c: NewComment): Promise<CommentThread> {
  const body = clean(c.body);
  const severity = checkSeverity(c.severity);
  if (c.target !== undefined && typeof c.target !== 'string') throw new Error('target must be text');
  const target = c.target?.trim() ? c.target.trim().slice(0, 500) : undefined;
  // A caller that sends an edit but no type is proposing it; the type never comes from the text.
  const type = checkType(c.type) ?? (c.proposal ? 'proposal' : undefined);
  if (c.proposal && !EDIT_TYPES.includes(type!)) throw new Error(`A ${type ?? 'comment'} can't carry a proposed edit (use ${EDIT_TYPES.join(', ')})`);
  const proposal = c.proposal ? checkProposal((await ws.storeFor(id).read(id)).files, c.proposal) : undefined;
  return ws.storeFor(id).updateComments(id, `Comment on ${id}`, provenanceOf(c.author), (threads, version) => {
    const at = now();
    const thread: CommentThread = {
      id: newId(),
      status: 'open',
      // A plain comment stays untyped, so its JSON matches what older tools wrote.
      ...(type && type !== 'comment' ? { type, schema: `${type}@${COMMENT_SCHEMA_VERSION}` } : {}),
      ...(severity ? { severity } : {}),
      ...(target ? { target } : {}),
      ...(proposal ? { proposal } : {}),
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
  /**
   * The id of the last message the replier read. If the thread has moved on since, the
   * update is refused (StaleReplyError) so the reply doesn't miss what came after.
   */
  afterMessage?: string;
  /**
   * For an agent: the lease epoch it was handed the thread with (see delivery.ts). Lets an
   * agent whose lease ran out and was taken over be told so instead of changing the status.
   */
  epoch?: number;
  /** For an agent: the name it took the hand-over under, if not its author name. */
  leaseAgent?: string;
}

/** Raised when a reply names an `afterMessage` and newer messages have arrived since. */
export class StaleReplyError extends Error {}

/** Replies to a thread and/or changes its status. */
export async function updateThread(ws: Workspace, id: string, threadId: string, u: ThreadUpdate): Promise<CommentThread> {
  if (u.author.kind !== 'agent') return writeThread(ws, id, threadId, u);
  const who: LeaseHolder = { agent: u.leaseAgent ?? u.author.name, ...(u.epoch !== undefined ? { epoch: u.epoch } : {}) };
  const before = (await ws.storeFor(id).comments(id)).find((t) => t.id === threadId);
  // An agent that lost its hand-over to another agent may still add a message, not change the status.
  if (u.status) await checkLease(personIds(before), who);
  const thread = await writeThread(ws, id, threadId, u);
  // An agent's reply ends its "working on it" heartbeat and settles its hand-over.
  await clearWorking(threadId);
  await settleLease(personIds(thread), who);
  // Marking the ask addressed ends its plan of new artboards, if it had one.
  // Loaded on use: plans.ts imports errors.ts, which imports this file.
  if (u.status === 'addressed') await import('./plans.js').then((m) => m.closePlansFor(ws, id, threadId, u.author.name)).catch(() => undefined);
  return thread;
}

function writeThread(ws: Workspace, id: string, threadId: string, u: ThreadUpdate): Promise<CommentThread> {
  const summary = u.status ? `Mark comment ${threadId} ${u.status}` : `Reply to comment ${threadId}`;
  return ws.storeFor(id).updateComments(id, summary, provenanceOf(u.author), (threads, version) => {
    const thread = threads.find((t) => t.id === threadId);
    if (!thread) throw new ThreadNotFoundError(id, threadId);
    if (u.body === undefined && !u.status) throw new Error('Give a reply body, a status, or both');
    if (u.afterMessage !== undefined) checkAfter(thread, u.afterMessage);
    const at = now();
    if (u.body !== undefined) thread.messages.push({ id: newId(), author: u.author, body: clean(u.body), at });
    // A person replying on an addressed thread is asking for more, so it opens again.
    if (!u.status && u.body !== undefined && u.author.kind === 'person' && thread.status === 'addressed') u = { ...u, status: 'open' };
    if (u.status) {
      thread.status = u.status;
      if (u.status === 'addressed') thread.addressedIn = u.addressedIn ?? version;
      if (u.status === 'open') delete thread.addressedIn;
      if (u.status === 'resolved') thread.resolved = { by: u.author, at };
      else delete thread.resolved;
    }
    thread.updatedAt = at;
    return thread;
  });
}

function checkAfter(thread: CommentThread, after: string): void {
  const i = thread.messages.findIndex((m) => m.id === after);
  if (i < 0) throw new StaleReplyError(`Message ${after} is not on thread ${thread.id}`);
  const newer = thread.messages.slice(i + 1);
  if (!newer.length) return;
  const last = newer[newer.length - 1];
  const who = (m: CommentMessage) => (m.author.kind === 'agent' ? agentDisplayName(m.author.name) : m.author.name);
  const snippet = (m: CommentMessage) => (m.body.length > 120 ? `${m.body.slice(0, 117)}...` : m.body);
  const list = newer.map((m) => `message ${m.id} from ${who(m)}: "${snippet(m)}"`).join('; ');
  throw new StaleReplyError(
    `Thread ${thread.id} moved on after message ${after}: ${list}. Read ${newer.length === 1 ? 'it' : 'them'}, then reply again with afterMessage ${last.id}.`,
  );
}

export interface Decision {
  outcome: 'approve' | 'reject';
  author: CommentMessage['author'];
  /** An optional note that goes to the agent with the decision. */
  body?: string;
}

/** Raised when an exhibit has no comment thread with that id. */
export class ThreadNotFoundError extends Error {
  constructor(
    readonly id: string,
    readonly thread: string,
  ) {
    super(`No comment thread ${thread} on ${id}`);
  }
}

/** Raised when an approved edit no longer applies to the latest version. */
export class ProposalConflictError extends Error {}

/**
 * A person approves or rejects a proposal, question or sign-off request. Approving a
 * proposed edit saves it as a new version credited to them. Either way a message from
 * them records the outcome, so it reaches the agent like any reply (hooks,
 * `feedback check`/`wait`, the MCP push), and the thread is resolved.
 */
export async function decideThread(ws: Workspace, id: string, threadId: string, d: Decision): Promise<{ thread: CommentThread; version?: string }> {
  const store = ws.storeFor(id);
  const t = (await store.comments(id)).find((x) => x.id === threadId);
  if (!t) throw new ThreadNotFoundError(id, threadId);
  if (t.decision) throw new Error(`Thread ${threadId} was already ${t.decision.outcome}`);
  if (!decidable(t)) throw new Error(`Thread ${threadId} has nothing to approve or reject; reply instead`);
  let version: string | undefined;
  if (d.outcome === 'approve' && t.proposal) {
    const before = await store.read(id);
    try {
      const next = await store.patch(id, {
        edits: [t.proposal],
        summary: `Apply proposal: ${t.messages[0].body.split('\n')[0].slice(0, 80)}`,
        provenance: { agent: `person:${d.author.name}`, task: `Approved a proposal from ${t.messages[0].author.kind === 'agent' ? agentDisplayName(t.messages[0].author.name) : t.messages[0].author.name}` },
      });
      version = next.version !== before.version ? next.version : undefined;
    } catch (err) {
      if (err instanceof VersionConflictError) throw err;
      throw new ProposalConflictError(`The proposed edit no longer applies to the latest version: ${(err as Error).message}. Ask the agent for a fresh proposal.`);
    }
  }
  const note = d.body?.trim() ? clean(d.body) : '';
  const word = d.outcome === 'approve' ? 'Approved' : 'Rejected';
  const applied = d.outcome === 'approve' && t.proposal ? (version ? ` Applied the edit as version ${version.slice(0, 12)}.` : ' The file already had this change.') : '';
  const body = `${word}.${applied}${note ? `\n\n${note}` : ''}`;
  const thread = await store.updateComments(id, `${word} ${threadId}`, provenanceOf(d.author), (threads) => {
    const x = threads.find((y) => y.id === threadId);
    if (!x) throw new ThreadNotFoundError(id, threadId);
    const at = now();
    x.messages.push({ id: newId(), author: d.author, body, at });
    x.decision = { outcome: d.outcome === 'approve' ? 'approved' : 'rejected', by: d.author, at, ...(version ? { version } : {}) };
    x.status = 'resolved';
    x.resolved = { by: d.author, at };
    if (version) x.addressedIn = version;
    x.updatedAt = at;
    return x;
  });
  return { thread, version };
}

/**
 * Whether new person messages on a thread should reach an agent: open threads, any thread
 * an agent started (so it hears a decision or reply even once the thread is resolved), and
 * an addressed thread a person has written on since (saved before replies reopened it).
 */
export function reachesAgent(t: CommentThread): boolean {
  if (t.status === 'open' || t.messages[0]?.author.kind === 'agent') return true;
  if (t.status !== 'addressed') return false;
  const lastAgent = t.messages.map((m) => m.author.kind).lastIndexOf('agent');
  return lastAgent >= 0 && lastAgent < t.messages.length - 1;
}

/** The threads agents are handed new person messages from (see reachesAgent). */
export async function agentInbox(ws: Workspace): Promise<FeedbackItem[]> {
  return (await listFeedback(ws, { status: 'all' })).filter(reachesAgent);
}

export interface FeedbackItem extends CommentThread {
  exhibit: { id: string; name: string; store: string };
}

/** Comment threads across exhibits, filtered by status (default: open). */
export async function listFeedback(ws: Workspace, opts: { id?: string; status?: CommentStatus | 'all' } = {}): Promise<FeedbackItem[]> {
  const status = opts.status ?? 'open';
  const stores = opts.id ? [ws.storeFor(opts.id)] : ws.stores();
  const groups = await Promise.all(stores.map(async (store) => ({ kind: store.kind, items: await store.listComments(opts.id) })));
  const out: FeedbackItem[] = [];
  const seen = new Set<string>();
  for (const { kind, items } of groups) {
    for (const { id, name, threads } of items) {
      // As in storeFor(), the first store wins if two clones have the same exhibit.
      if (seen.has(id)) continue;
      seen.add(id);
      for (const t of threads) {
        if (status === 'all' || t.status === status) out.push({ ...t, exhibit: { id, name, store: kind } });
      }
    }
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
