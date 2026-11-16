import { listFeedback, type FeedbackItem } from './comments.js';
import type { Workspace } from './workspace.js';

export interface FeedbackEvent {
  /** The thread as formatted for the agent, with only the new messages counted as new. */
  thread: FeedbackItem;
  /** True when this is a new thread, false for a new reply on an existing one. */
  isNew: boolean;
}

export interface FeedbackWatcher {
  /** Checks once for new comments. Exposed for tests; the interval calls it too. */
  check(): Promise<void>;
  stop(): void;
}

/**
 * Watches open feedback and calls `onFeedback` for each comment a person left after the
 * watcher started. Comments that already existed are left to exhibit_feedback_list, so
 * restarting an agent never replays old feedback at it. Agent replies are skipped.
 */
export function watchFeedback(
  workspace: () => Promise<Workspace>,
  onFeedback: (e: FeedbackEvent) => void,
  opts: { intervalMs?: number } = {},
): FeedbackWatcher {
  let seen: Set<string> | undefined;
  let running: Promise<void> | undefined;
  let again = false;

  /** Runs one check. A call during a check waits for it and then runs one more, so its caller sees current comments. */
  function check(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await once();
        } while (again);
      } finally {
        running = undefined;
      }
    })();
    return running;
  }

  async function once() {
    try {
      const items = await listFeedback(await workspace());
      const first = !seen;
      seen ??= new Set();
      for (const t of items) {
        const fresh = t.messages.filter((m) => !seen!.has(m.id));
        for (const m of fresh) seen.add(m.id);
        if (first || !fresh.some((m) => m.author.kind === 'person')) continue;
        onFeedback({ thread: t, isNew: fresh.length === t.messages.length });
      }
    } catch {
      // A half-written file or a store that is not there yet: try again next tick.
    }
  }

  void check();
  const timer = setInterval(() => void check(), opts.intervalMs ?? 2000);
  timer.unref();
  return { check, stop: () => clearInterval(timer) };
}
