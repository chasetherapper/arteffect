import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { agentInbox, type FeedbackItem } from './comments.js';
import { commentFolderOf, commentSettings } from './comment-agent.js';
import { deliveries, exhibitRepos, isHeld } from './delivery.js';
import { forCommentAgent, readOwners } from './routing.js';
import type { Workspace } from './workspace.js';

/** One exhibit with comments waiting for its comment agent. */
export interface CommentWork {
  exhibit: string;
  name: string;
  /** Its comment shell's group: a project folder, or '' for Loose. */
  folder: string;
  /** When the oldest waiting comment was left. */
  since: string;
  /** The waiting person messages. */
  messageIds: string[];
}

const canonical = (p: string) => {
  try {
    return realpathSync.native(p);
  } catch {
    return resolve(p);
  }
};

/** An exhibit's comment shell group, as a canonical folder ('' for Loose). */
export function commentFolderFor(ws: Workspace, id: string, store: string, repos: Record<string, string[]>): string {
  const raw = commentFolderOf({ store, repoRoot: ws.storeFor(id).repoRoot, madeIn: repos[id] });
  return raw && canonical(raw);
}

/**
 * The comments no agent holds that go to the comment agent (routing.ts, forCommentAgent), by
 * exhibit, oldest first. With `folder`, only that comment shell's exhibits.
 */
export async function commentQueue(ws: Workspace, opts: { folder?: string; threads?: FeedbackItem[]; now?: number } = {}): Promise<CommentWork[]> {
  const agent = commentSettings().agent;
  const now = opts.now ?? Date.now();
  const [threads, ledger, repos] = await Promise.all([opts.threads ?? agentInbox(ws), deliveries(), exhibitRepos()]);
  const owners = readOwners();
  const ctx = { commentAgent: agent, ownerOf: () => undefined, ownerPickedAt: (id: string) => owners[id]?.at, ledger };
  const want = opts.folder === undefined ? undefined : opts.folder && canonical(opts.folder);
  const byExhibit = new Map<string, CommentWork>();
  for (const t of threads) {
    const ids = t.messages.filter((m) => m.author.kind === 'person' && !isHeld(ledger[m.id], now) && forCommentAgent(t, m.id, ctx)).map((m) => m.id);
    if (!ids.length) continue;
    const id = t.exhibit.id;
    let w = byExhibit.get(id);
    if (!w) {
      const folder = commentFolderFor(ws, id, t.exhibit.store, repos);
      if (want !== undefined && folder !== want) continue;
      byExhibit.set(id, (w = { exhibit: id, name: t.exhibit.name, folder, since: '', messageIds: [] }));
    }
    w.messageIds.push(...ids);
    for (const m of t.messages) if (ids.includes(m.id) && (!w.since || m.at < w.since)) w.since = m.at;
  }
  return [...byExhibit.values()].sort((a, b) => a.since.localeCompare(b.since));
}
