import { z } from 'zod';
import { NotFoundError, VersionConflictError } from './store.js';
import { ThreadNotFoundError } from './comments.js';

/**
 * Stable codes for why a command or tool failed. Agents branch on these, so never
 * rename one; add a new one instead. docs/errors.md lists them.
 */
export const ERROR_REASONS = [
  'exhibit_not_found',
  'version_not_found',
  'thread_not_found',
  'version_conflict',
  'already_exists',
  'not_in_repo',
  'unknown_command',
  'invalid_arguments',
  'timeout',
  'failed',
  'plan_not_found',
  'plan_stopped',
] as const;
export type ErrorReason = (typeof ERROR_REASONS)[number];

/** One way out of an error: a command to run (and the MCP tool that does the same, where there is one). */
export interface NextStep {
  /** The command as you'd type it in a shell. */
  command: string;
  /** The same command split into arguments, so nothing has to parse `command`. */
  argv: string[];
  /** When this is the right way out. */
  when: string;
  /** The MCP tool call that does the same, for agents that only have the tools. */
  tool?: { name: string; arguments: Record<string, unknown> };
}

/** The shape of every error: printed as JSON with --json, and the MCP tool error's structuredContent. */
export interface ErrorReport {
  status: 'error';
  reason: ErrorReason;
  message: string;
  next: NextStep[];
}

/** Misuse (unknown command, bad arguments) exits 2; anything that ran and failed exits 1. */
export const EXIT = { ok: 0, failed: 1, misuse: 2, interrupted: 130 } as const;

/** An error that already knows its reason and ways out. */
export class ArteffectError extends Error {
  constructor(
    readonly reason: ErrorReason,
    message: string,
    readonly next: NextStep[] = [],
  ) {
    super(message);
  }
}

const CLI = 'arteffect';

/** Builds a next step from the arguments after `arteffect`. */
export function step(args: string[], when: string, tool?: NextStep['tool']): NextStep {
  const argv = [CLI, ...args];
  return { command: argv.map(quote).join(' '), argv, when, ...(tool ? { tool } : {}) };
}

function quote(a: string): string {
  return /^[\w@%+=:,./<>|-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`;
}

const HELP_STEP = step(['--help'], 'to see every command and its arguments');

/** A misused command: wrong or missing arguments. Exits 2. */
export function usage(message: string, next: NextStep[] = [HELP_STEP]): ArteffectError {
  return new ArteffectError('invalid_arguments', message, next);
}

/** Turns anything thrown into a report with a stable reason and the likeliest fix first. */
export function describeError(err: unknown): ErrorReport {
  const report = (reason: ErrorReason, message: string, next: NextStep[] = []): ErrorReport => ({ status: 'error', reason, message, next });
  if (err instanceof ArteffectError) return report(err.reason, err.message, err.next);
  if (err instanceof VersionConflictError) {
    return report('version_conflict', err.message, [
      step(['show', err.id], 'to re-read the latest version, then apply your edits to it', { name: 'exhibit_read', arguments: { id: err.id } }),
      step(['diff', err.id, err.baseVersion, err.current.version], 'to see what changed since the version you edited', {
        name: 'exhibit_diff',
        arguments: { id: err.id, from: err.baseVersion, to: err.current.version },
      }),
    ]);
  }
  if (err instanceof ThreadNotFoundError) {
    return report('thread_not_found', err.message, [
      step(['feedback', 'list', '--id', err.id, '--status', 'all'], `to list the comment threads on ${err.id}`, {
        name: 'exhibit_feedback_list',
        arguments: { id: err.id, status: 'all' },
      }),
    ]);
  }
  if (err instanceof NotFoundError) {
    if (err.what === 'version' && err.id) {
      return report('version_not_found', err.message, [
        step(['log', err.id], `to list the versions of ${err.id}`, { name: 'exhibit_history', arguments: { id: err.id } }),
      ]);
    }
    if (err.what === 'repo') return report('not_in_repo', err.message);
    const query = err.id ? [err.id] : [];
    return report('exhibit_not_found', err.message, [
      step(['ls', ...query], err.id ? `to find exhibits whose id or name matches "${err.id}"` : 'to list the exhibits', {
        name: 'exhibit_list',
        arguments: err.id ? { query: err.id } : {},
      }),
      ...(err.id ? [step(['ls'], 'to list every exhibit', { name: 'exhibit_list', arguments: {} })] : []),
    ]);
  }
  if (err instanceof z.ZodError) return report('invalid_arguments', z.prettifyError(err));
  const message = err instanceof Error ? err.message : String(err);
  if (/already exists/.test(message)) return report('already_exists', message, [step(['ls'], 'to see the exhibits there are, and pick a different name or id')]);
  if (/^Not inside a git repository|is not in a git repository/.test(message)) return report('not_in_repo', message);
  if (/^Timed out/.test(message)) return report('timeout', message);
  return report('failed', message);
}

export function exitCodeFor(reason: ErrorReason): number {
  return reason === 'unknown_command' || reason === 'invalid_arguments' ? EXIT.misuse : EXIT.failed;
}

/** Human output: "error: <what and why>", then each way out as a command. */
export function formatError(r: ErrorReport): string {
  const lines = [`error: ${r.message}`];
  if (r.next.length) {
    const width = Math.min(48, Math.max(...r.next.map((n) => n.command.length)));
    lines.push('', 'next:');
    for (const n of r.next) lines.push(`  ${n.command.padEnd(width)}  ${n.when}`);
  }
  return lines.join('\n');
}

/** Edit distance, for suggesting the command someone meant. */
export function closest(word: string, options: readonly string[]): string | undefined {
  let best: string | undefined;
  let bestD = Infinity;
  for (const o of options) {
    const d = distance(word.toLowerCase(), o);
    if (d < bestD) [best, bestD] = [o, d];
  }
  return bestD <= (word.length <= 3 ? 1 : 2) ? best : undefined;
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}
