import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { uptime } from 'node:os';

/**
 * Process ids kept in files (who holds the watch, which viewer has a workbench open, which
 * comment shell runs) outlive their process when it is killed or the machine restarts, and
 * the system hands the same number to another program later. "Is that pid alive?" then says
 * yes about a stranger. These helpers tell a record's own process from a later one.
 */

/** Whether a process with this id runs now (ours or someone else's). */
export function pidAlive(pid: unknown): pid is number {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** When this machine started, in ms. */
export function bootedAt(now = Date.now(), up: () => number = uptime): number {
  try {
    return now - up() * 1000;
  } catch {
    // An agent's sandbox may not let a program ask (Codex's on macOS refuses kern.boottime, and
    // the whole CLI died on it, so Codex asked to run every command outside its sandbox).
    // Unknown start: nothing counts as written before it.
    return 0;
  }
}

/** Clocks get set and uptime is rounded: a record this close to the start may be from either side of it. */
const BOOT_SLACK_MS = 10_000;

/** Whether something written at `ms` was written before this machine last started. */
export function fromEarlierBoot(ms: number, now = Date.now()): boolean {
  return Number.isFinite(ms) && ms < bootedAt(now) - BOOT_SLACK_MS;
}

/**
 * Whether the process a record names can still be the one that wrote it: it runs, and the
 * record was written since the machine started. `written` is the record's file (its last
 * write) or a time in ms.
 */
export function recordAlive(pid: unknown, written: string | number, now = Date.now()): pid is number {
  if (!pidAlive(pid)) return false;
  let at: number;
  if (typeof written === 'number') at = written;
  else {
    try {
      at = statSync(written).mtimeMs;
    } catch {
      return false;
    }
  }
  return !fromEarlierBoot(at, now);
}

/** A process's command line, or '' when it can't be read (no such process, no `ps`). */
export function commandOf(pid: number): string {
  try {
    return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).trim();
  } catch {
    return '';
  }
}
