import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { closest, describeError, formatError, ERROR_REASONS } from '../src/errors.js';
import { NotFoundError } from '../src/store.js';
import { ThreadNotFoundError } from '../src/comments.js';

// Runs the built CLI (npm ci builds dist/ via prepare), in a folder outside any git repo.
const CLI = resolve('dist/cli.js');
let dir: string;
let home: string;
const run = (...args: string[]) => {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, ARTEFFECT_HOME: home, ARTEFFECT_CONFIG: join(home, 'config.json') },
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'arteffect-errors-'));
  home = await mkdtemp(join(tmpdir(), 'arteffect-errors-home-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
  await rm(home, { recursive: true, force: true });
});

describe('CLI errors', () => {
  it('prints what went wrong and the ways out, and exits 1 when a command fails', () => {
    const r = run('show', 'no-such-exhibit');
    expect(r.code).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('error: No exhibit with id no-such-exhibit\n\nnext:\n  arteffect ls no-such-exhibit  to find exhibits whose id or name matches "no-such-exhibit"\n  arteffect ls                  to list every exhibit\n');
  });

  it('with --json, writes one JSON line on stderr and nothing on stdout', () => {
    const r = run('show', 'no-such-exhibit', '--json');
    expect(r.code).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr.trim().split('\n')).toHaveLength(1);
    const e = JSON.parse(r.stderr);
    expect(e).toMatchObject({ status: 'error', reason: 'exhibit_not_found', message: 'No exhibit with id no-such-exhibit' });
    expect(e.next[0]).toEqual({
      command: 'arteffect ls no-such-exhibit',
      argv: ['arteffect', 'ls', 'no-such-exhibit'],
      when: 'to find exhibits whose id or name matches "no-such-exhibit"',
      tool: { name: 'exhibit_list', arguments: { query: 'no-such-exhibit' } },
    });
  });

  it('exits 2 for an unknown command and suggests the one you meant', () => {
    const r = run('shwo');
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/^error: Unknown command "shwo"\n/);
    expect(r.stderr).toContain('arteffect show --help  if you meant show');
    const j = JSON.parse(run('shwo', '--json').stderr);
    expect(j.reason).toBe('unknown_command');
    expect(j.next.map((n: { command: string }) => n.command)).toEqual(['arteffect show --help', 'arteffect --help']);
  });

  it('exits 2 for missing or bad arguments', () => {
    const missing = run('show', '--json');
    expect(missing.code).toBe(2);
    expect(JSON.parse(missing.stderr)).toMatchObject({ reason: 'invalid_arguments', message: 'Usage: arteffect show <id> [--version v] [--out dir]' });
    expect(run('feedback', 'wait', '--timeout', 'soon').code).toBe(2);
  });

  it('exits 1 with reason timeout when feedback wait runs out', () => {
    const r = run('feedback', 'wait', '--timeout', '0.01', '--json');
    expect(r.code).toBe(1);
    expect(r.stdout).toBe('');
    const e = JSON.parse(r.stderr);
    expect(e.reason).toBe('timeout');
    expect(e.next[0].argv).toEqual(['arteffect', 'feedback', 'wait']);
  });

  it('names the thread and version that are missing', async () => {
    await writeFile(join(dir, 'a.md'), '# A\n');
    expect(run('create', '--name', 'Errors test', 'a.md').code).toBe(0);
    const id = run('ls').stdout.split(/\s+/)[0];
    const thread = JSON.parse(run('feedback', 'working', id, 'nope', '--json').stderr);
    expect(thread).toMatchObject({ reason: 'thread_not_found', next: [{ argv: ['arteffect', 'feedback', 'list', '--id', id, '--status', 'all'] }] });
    const version = JSON.parse(run('diff', id, 'deadbeef', '--json').stderr);
    expect(version).toMatchObject({ reason: 'version_not_found', next: [{ argv: ['arteffect', 'log', id] }] });
  });
});

describe('describeError', () => {
  it('gives every error a reason from the documented list', () => {
    for (const err of [new Error('boom'), new NotFoundError('x', 'exhibit', 'x'), new ThreadNotFoundError('a', 't'), 'a string']) {
      expect(ERROR_REASONS).toContain(describeError(err).reason);
    }
    expect(describeError(new Error('boom'))).toEqual({ status: 'error', reason: 'failed', message: 'boom', next: [] });
    expect(formatError(describeError(new Error('boom')))).toBe('error: boom');
  });

  it('quotes arguments that need it', () => {
    const r = describeError(new NotFoundError('No exhibit with id it\'s', 'exhibit', "it's"));
    expect(r.next[0].command).toBe(`arteffect ls 'it'\\''s'`);
  });

  it('suggests close commands only', () => {
    expect(closest('revrt', ['revert', 'ls'])).toBe('revert');
    expect(closest('frobnicate', ['log', 'ls'])).toBeUndefined();
  });
});
