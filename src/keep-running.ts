/**
 * A long-running arteffect process (the viewer, a comment shell's runner) does many small jobs on
 * timers: one that throws, or a promise nobody awaits that rejects, would otherwise end the
 * whole process, and the person finds a dead viewer some time later with nothing to say why.
 * This writes what went wrong to stderr (the viewer's log) and keeps the process going.
 *
 * Call it once the process is up: a failure to start should still end it.
 */
export function keepRunning(what: string, log: (line: string) => void = (line) => process.stderr.write(line + '\n')): void {
  /** When each failure was last said. */
  const said = new Map<string, number>();
  const report = (kind: string, err: unknown) => {
    const text = err instanceof Error ? (err.stack ?? err.message) : String(err);
    // The same failure on every tick of a timer is said once a minute, not every second.
    const now = Date.now();
    if (now - (said.get(text) ?? 0) < 60_000) return;
    if (said.size > 200) said.clear();
    said.set(text, now);
    try {
      log(`${new Date().toISOString()} ${what}: ${kind}, still running: ${text}`);
    } catch {
      // stderr is gone (its terminal closed): nothing to tell.
    }
  };
  process.on('uncaughtException', (err) => report('an error nothing caught', err));
  process.on('unhandledRejection', (err) => report('a failed job nothing waited for', err));
}
