import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MODULE = pathToFileURL(resolve('dist/keep-running.js')).href;
const run = (body: string) => spawnSync(process.execPath, ['--input-type=module', '-e', `import { keepRunning } from ${JSON.stringify(MODULE)};\n${body}`], { encoding: 'utf8', timeout: 10_000 });

describe('a long-running process', () => {
  const jobs = `
    setTimeout(() => { throw new Error('timer broke'); }, 10);
    setTimeout(() => void Promise.reject(new Error('job failed')), 20);
    const again = setInterval(() => { throw new Error('every tick'); }, 5);
    setTimeout(() => { clearInterval(again); console.log('still here'); }, 200);`;

  it('ends on the first background error without the guard (what the viewer did)', () => {
    const r = run(`void keepRunning;${jobs}`);
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toContain('still here');
  });

  it('keeps going with it, and says what went wrong once', () => {
    const r = run(`keepRunning('viewer');${jobs}`);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('still here');
    expect(r.stderr).toMatch(/viewer: an error nothing caught, still running: Error: timer broke/);
    expect(r.stderr).toMatch(/viewer: a failed job nothing waited for, still running: Error: job failed/);
    expect(r.stderr.match(/every tick\n/g)).toHaveLength(1);
  });
});
