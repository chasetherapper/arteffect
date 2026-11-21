import { EVENT_TYPES, EventReader, formatCursor, matches, parseCursor, type EventFilter, type EventType, type ExhibitEvent, type LogSource } from './events.js';
import type { Workspace } from './workspace.js';

/** The event logs of every store a workspace shows. */
export function eventSources(ws: Workspace): () => LogSource[] {
  return () => ws.stores().map((s) => ({ key: s.key, file: s.eventsFile }));
}

/** Builds a filter from command-line style options. `by` may be "any" for no author filter. */
export function eventFilter(o: { id?: string; by?: string; type?: string }, defaults: { by?: 'person' | 'agent' } = {}): EventFilter {
  const by = o.by ?? defaults.by;
  if (by !== undefined && by !== 'any' && by !== 'person' && by !== 'agent') throw new Error('--by must be person, agent or any');
  const types = o.type
    ?.split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  for (const t of types ?? []) if (!EVENT_TYPES.includes(t as EventType)) throw new Error(`Unknown event type "${t}" (use ${EVENT_TYPES.join(', ')})`);
  return {
    ...(o.id ? { exhibit: o.id } : {}),
    ...(by && by !== 'any' ? { by } : {}),
    ...(types?.length ? { types: types as EventType[] } : {}),
  };
}

/** One line for a person reading `tail`. */
export function formatEvent(e: ExhibitEvent, cursor: string): string {
  const parts = [e.at, e.type, e.exhibit];
  if (e.thread) parts.push(`thread ${e.thread}`);
  if (e.message) parts.push(`message ${e.message}`);
  if (e.plan) parts.push(`plan ${e.plan}`);
  if (e.frame) parts.push(`frame ${e.frame}`);
  if (e.author) parts.push(`by ${e.author.kind} ${e.author.name}`);
  if (e.outcome) parts.push(e.outcome);
  else if (e.status) parts.push(`now ${e.status}`);
  if (e.version) parts.push(`version ${e.version.slice(0, 12)}`);
  return `${parts.join('  ')}  [cursor ${cursor}]`;
}

/**
 * Prints matching events as they are logged until `signal` aborts: from just after `after`
 * when given, else from now. Each line (or NDJSON object, with `json`) carries the cursor
 * to resume right after that event.
 */
export async function tail(
  ws: Workspace,
  opts: { after?: string; filter: EventFilter; json?: boolean; intervalMs?: number; signal?: AbortSignal },
  write: (line: string) => void,
): Promise<string> {
  const sources = eventSources(ws);
  const r = opts.after ? new EventReader(sources, parseCursor(opts.after)) : await EventReader.atEnd(sources);
  while (!opts.signal?.aborted) {
    for (const e of await r.read()) {
      const cursor = r.advance(e);
      if (!matches(e, opts.filter)) continue;
      write(opts.json ? JSON.stringify({ ...e, cursor }) : formatEvent(e, cursor));
    }
    await new Promise<void>((res) => {
      const t = setTimeout(res, opts.intervalMs ?? 500);
      opts.signal?.addEventListener('abort', () => (clearTimeout(t), res()), { once: true });
    });
  }
  return formatCursor(r.cursor);
}
