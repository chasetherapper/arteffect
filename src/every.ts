// How often a live dashboard's source is called (dataSources[].every). No Node imports: the
// manifest checks it too.

/** The fastest a dashboard may ask: every 10 seconds. */
export const MIN_EVERY_MS = 10_000;

/**
 * "30s", "1m", "5m", "1h" to milliseconds; "open" (only when the dashboard is opened) to 0.
 * Undefined for anything else.
 */
export function parseEvery(every: string): number | undefined {
  const t = every.trim().toLowerCase();
  if (t === 'open') return 0;
  const m = /^(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hours?)$/.exec(t);
  if (!m) return undefined;
  const n = Number(m[1]) * (m[2].startsWith('s') ? 1000 : m[2].startsWith('m') ? 60_000 : 3_600_000);
  return n >= MIN_EVERY_MS && n <= 24 * 3_600_000 ? Math.round(n) : undefined;
}

