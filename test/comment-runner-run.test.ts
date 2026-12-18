import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { liveRunners, setCommentSettings } from '../src/comment-agent.js';
import { addComment } from '../src/comments.js';
import { Workspace } from '../src/workspace.js';
import { tempHome } from './helpers.js';

const CLI = resolve('dist/cli.js');
const chase = { kind: 'person' as const, name: 'chase' };

/** The real runner (`arteffect comment-agent`), as a comment shell runs it, with a stand-in agent on its PATH. */
describe.skipIf(process.platform === 'win32')('the comment shell\'s runner, end to end', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let id: string;
  let bin: string;
  let runner: ChildProcess | undefined;
  let out = '';

  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
    id = (await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' } })).manifest.id;
    setCommentSettings({ taker: 'comment-agent' });
    // A workbench is open (this test stands in for its viewer).
    writeFileSync(join(home.dir, 'comment-agent.json'), JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
    bin = join(home.dir, 'bin');
    mkdirSync(bin);
    out = '';
  });
  afterEach(async () => {
    runner?.kill('SIGKILL');
    await home.cleanup();
  });

  const run = () => {
    // Only the stand-ins and the system's own tools: never an agent installed on this machine.
    const env = { ...process.env, PATH: `${bin}:/usr/bin:/bin`, HOME: home.dir };
    runner = spawn(process.execPath, [CLI, 'comment-agent', '--loose'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    runner.stdout!.on('data', (d) => (out += d));
    runner.stderr!.on('data', (d) => (out += d));
  };
  const until = async (what: () => boolean, ms = 15_000) => {
    for (const end = Date.now() + ms; Date.now() < end && !what(); ) await new Promise((r) => setTimeout(r, 100));
    return what();
  };
  const fakeAgent = (name: string, script: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`);
    chmodSync(join(bin, name), 0o755);
  };

  it('starts the agent for a waiting comment, tells it which exhibit, and waits again when it ends', async () => {
    const seen = join(home.dir, 'seen.txt');
    fakeAgent('claude', `printf '%s\\n' "$ARTEFFECT_COMMENT_EXHIBIT|$*" >> "${seen}"\nsleep 1`);
    await addComment(ws, id, { body: 'Make it blue', author: chase });
    run();
    expect(await until(() => existsSync(seen))).toBe(true);
    const said = readFileSync(seen, 'utf8');
    expect(said).toContain(`comment agent for arteffect exhibit ${id}`);
    expect(said).toContain('feedback check');
    // The comment itself is never on the command line.
    expect(said).not.toContain('Make it blue');
    expect(await until(() => liveRunners(home.dir).some((r) => r.exhibit === id && r.agent === 'claude-code'), 3000)).toBe(true);
    expect(await until(() => /Done with Page\. Waiting for comments/.test(out))).toBe(true);
    // The record is rewritten just after that line is printed, so wait for it rather than read it once.
    expect(await until(() => liveRunners(home.dir)[0]?.exhibit === undefined, 3000)).toBe(true);
    expect(runner!.exitCode).toBe(null);
  }, 40_000);

  it.skipIf(spawnSync('/bin/sh', ['-c', 'PATH=/usr/bin:/bin command -v claude']).status === 0)(
    'says so once and goes back to waiting when the agent can\'t be started, instead of starting it over and over',
    async () => {
      await addComment(ws, id, { body: 'Make it blue', author: chase });
      run();
      if (!(await until(() => /Couldn't start Claude Code \(claude\)/.test(out)))) throw new Error('runner said: ' + out);
      // Not shown as running the exhibit, still alive, and not retried on every look.
      expect(await until(() => liveRunners(home.dir).length === 1 && liveRunners(home.dir)[0].exhibit === undefined, 3000)).toBe(true);
      await new Promise((r) => setTimeout(r, 5000));
      expect(out.match(/Couldn't start/g)).toHaveLength(1);
      // And never "Done with Page": nothing was done.
      expect(out).not.toMatch(/Done with/);
      expect(runner!.exitCode).toBe(null);
    },
    40_000,
  );
});
