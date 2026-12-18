import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { uptime } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { commentAgentOn, liveRunners, setCommentSettings } from '../src/comment-agent.js';
import { isWaiterCommand, wakeHook } from '../src/hooks.js';
import { liveWaiters } from '../src/presence.js';
import { commandOf, fromEarlierBoot, pidAlive, recordAlive } from '../src/procs.js';
import { callerStopped, readStopped } from '../src/routing.js';
import { couldBeWatcher, setWatch, startWatcher } from '../src/watch.js';
import { savedPanes } from '../src/workbench.js';
import { Workspace } from '../src/workspace.js';
import { tempHome } from './helpers.js';

/** A time before this machine last started. */
const beforeBoot = () => new Date(Date.now() - uptime() * 1000 - 3600_000);
/** Makes a file look as if it was last written before the machine restarted. */
const age = (file: string) => utimesSync(file, beforeBoot(), beforeBoot());
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid!;

/**
 * Files that name a process outlive it. After a restart (or once pids wrap round) the same
 * number belongs to some other program, and "is that pid alive?" says yes about a stranger.
 */
describe('records of processes from before a restart', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  /** A stand-in for the unrelated program that got the old pid. */
  let stranger: ChildProcess;
  beforeEach(async () => {
    home = await tempHome();
    stranger = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  });
  afterEach(async () => {
    stranger.kill('SIGKILL');
    await home.cleanup();
  });

  it('tells a record\'s own process from a later one with its pid', () => {
    const file = join(home.dir, 'r.json');
    writeFileSync(file, '{}');
    expect(recordAlive(stranger.pid, file)).toBe(true);
    expect(recordAlive(deadPid(), file)).toBe(false);
    expect(recordAlive(stranger.pid, join(home.dir, 'missing.json'))).toBe(false);
    age(file);
    expect(recordAlive(stranger.pid, file)).toBe(false);
    expect(recordAlive(stranger.pid, Date.now())).toBe(true);
    expect(recordAlive(stranger.pid, beforeBoot().getTime())).toBe(false);
    expect(fromEarlierBoot(NaN)).toBe(false);
    expect(pidAlive(process.pid)).toBe(true);
    for (const bad of [0, 1, -5, 1.5, '12', undefined, null]) expect(pidAlive(bad)).toBe(false);
    expect(commandOf(process.pid)).toContain('node');
    expect(commandOf(deadPid())).toBe('');
  });

  it('doesn\'t send comments to a comment agent no workbench is open for', () => {
    setCommentSettings({ taker: 'comment-agent' });
    const mark = join(home.dir, 'comment-agent.json');
    writeFileSync(mark, JSON.stringify({ pid: stranger.pid, at: new Date().toISOString() }));
    expect(commentAgentOn(home.dir)).toBe(true);
    age(mark);
    expect(commentAgentOn(home.dir)).toBe(false);
    const remote = join(home.dir, `comment-agent-remote-${stranger.pid}.json`);
    writeFileSync(remote, JSON.stringify({ pid: stranger.pid }));
    expect(commentAgentOn(home.dir)).toBe(true);
    age(remote);
    expect(commentAgentOn(home.dir)).toBe(false);
    expect(existsSync(remote)).toBe(false);
  });

  it('forgets comment shells, workbench shells and listening sessions that ended with the last start', () => {
    mkdirSync(join(home.dir, 'comment-agents'), { recursive: true });
    const runner = join(home.dir, 'comment-agents', 'abc.json');
    writeFileSync(runner, JSON.stringify({ pid: stranger.pid, folder: '/p', since: new Date().toISOString() }));
    expect(liveRunners(home.dir)).toHaveLength(1);
    age(runner);
    expect(liveRunners(home.dir)).toEqual([]);
    expect(existsSync(runner)).toBe(false);

    const report = join(home.dir, 'workbench.json');
    writeFileSync(report, JSON.stringify({ pid: stranger.pid, panes: [{ pane: 1, title: 'zsh', pids: [stranger.pid] }] }));
    expect(savedPanes(home.dir)).toHaveLength(1);
    age(report);
    expect(savedPanes(home.dir)).toEqual([]);

    mkdirSync(join(home.dir, 'hooks', 'waiting'), { recursive: true });
    const waiter = join(home.dir, 'hooks', 'waiting', 's1.json');
    writeFileSync(waiter, JSON.stringify({ pid: stranger.pid, agent: 'claude-code', session: 's1', since: new Date().toISOString() }));
    expect(liveWaiters(home.dir)).toHaveLength(1);
    age(waiter);
    expect(liveWaiters(home.dir)).toEqual([]);
    expect(existsSync(waiter)).toBe(false);
  });

  it('keeps an old stop by its session only, so a new session with its pid isn\'t stopped too', () => {
    const stops = (at: string) => writeFileSync(join(home.dir, 'stopped.json'), JSON.stringify({ sessions: [{ agent: 'claude-code', pid: process.pid, agentPid: process.pid, session: 'old-session', at }] }));
    stops(new Date().toISOString());
    expect(readStopped()).toEqual([expect.objectContaining({ pid: process.pid, session: 'old-session' })]);
    expect(callerStopped(readStopped())).toBe(true);
    // The same record from before a restart: this process only shares the old one's number.
    stops(beforeBoot().toISOString());
    expect(readStopped()).toEqual([{ agent: 'claude-code', session: 'old-session', at: expect.any(String) }]);
    expect(callerStopped(readStopped())).toBe(false);
    expect(callerStopped(readStopped(), 'old-session')).toBe(true);
  });

  it('a waiter never ends a program that only has an old waiter\'s pid', async () => {
    expect(isWaiterCommand('/usr/local/bin/node /Users/a/Coding/arteffect/dist/cli.js hook wake --agent claude-code --timeout 86340')).toBe(true);
    expect(isWaiterCommand('node /opt/homebrew/bin/arteffect hook wake --agent codex')).toBe(true);
    expect(isWaiterCommand('/Applications/Finder.app/Contents/MacOS/Finder')).toBe(false);
    expect(isWaiterCommand('vim notes-on-arteffect-hook-wake.md')).toBe(false);
    expect(isWaiterCommand('')).toBe(false);

    let ended: string | number | null = null;
    stranger.on('exit', (code, signal) => (ended = signal ?? code));
    mkdirSync(join(home.dir, 'hooks'), { recursive: true });
    writeFileSync(join(home.dir, 'hooks', 'wake-s1.pid'), String(stranger.pid));
    await wakeHook('codex', { session_id: 's1', cwd: home.dir }, { timeoutMs: 200, intervalMs: 50 });
    await new Promise((r) => setTimeout(r, 200));
    expect(ended).toBe(null);

    // A real earlier waiter of the session is still told to end.
    const waiter = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'arteffect', 'hook', 'wake', '--agent', 'codex'], { stdio: 'ignore' });
    try {
      const gone = new Promise<string | number | null>((r) => waiter.on('exit', (code, signal) => r(signal ?? code)));
      await new Promise((r) => setTimeout(r, 150));
      writeFileSync(join(home.dir, 'hooks', 'wake-s2.pid'), String(waiter.pid));
      await wakeHook('codex', { session_id: 's2', cwd: home.dir }, { timeoutMs: 200, intervalMs: 50 });
      expect(await gone).toBe('SIGTERM');
    } finally {
      waiter.kill('SIGKILL');
    }
  });
});

describe('the one comment watcher per machine', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let stranger: ChildProcess;
  let lock: string;
  const watcher = () => startWatcher(ws, { autostart: false, run: async () => ({ ok: true }) });
  const holder = () => Number(readFileSync(lock, 'utf8').split(' ')[0]);
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
    setWatch(true);
    lock = join(home.dir, 'watch.pid');
    stranger = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  });
  afterEach(async () => {
    stranger.kill('SIGKILL');
    await home.cleanup();
  });

  it('takes the watch from a lock left before a restart, though its pid runs again', async () => {
    writeFileSync(lock, String(stranger.pid));
    age(lock);
    const w = watcher();
    await w.tick();
    expect(holder()).toBe(process.pid);
    w.stop();
    expect(existsSync(lock)).toBe(false);
  });

  it('takes the watch from a watcher that stopped renewing its lock, and from one that is gone', async () => {
    writeFileSync(lock, `${stranger.pid} beat`);
    utimesSync(lock, new Date(Date.now() - 120_000), new Date(Date.now() - 120_000));
    const w = watcher();
    await w.tick();
    expect(holder()).toBe(process.pid);
    w.stop();
    writeFileSync(lock, `${deadPid()} beat`);
    const w2 = watcher();
    await w2.tick();
    expect(holder()).toBe(process.pid);
    w2.stop();
  });

  it('leaves the watch with a live watcher: one that renews its lock, or an older build\'s', async () => {
    for (const text of [`${stranger.pid} beat`, String(stranger.pid)]) {
      writeFileSync(lock, text);
      const w = watcher();
      await w.tick();
      expect(readFileSync(lock, 'utf8')).toBe(text);
      w.stop();
      expect(existsSync(lock)).toBe(true);
    }
    // An older build never renews: its lock stays its own however old, while it runs. (Old, but
    // from since this machine started: a CI runner may have been up for under a minute.)
    writeFileSync(lock, String(stranger.pid));
    const old = new Date(Date.now() - Math.min(120_000, (uptime() * 1000) / 2));
    utimesSync(lock, old, old);
    const w = watcher();
    await w.tick();
    expect(holder()).toBe(stranger.pid);
    w.stop();
  });

  it('takes the watch from an old lock whose pid is some other program now', async () => {
    expect(couldBeWatcher('/usr/local/bin/node /Users/a/Coding/arteffect/dist/cli.js dev --port 4400')).toBe(true);
    expect(couldBeWatcher('/Applications/arteffect.app/Contents/MacOS/arteffect')).toBe(true);
    expect(couldBeWatcher('node server.js')).toBe(true);
    expect(couldBeWatcher('')).toBe(true);
    expect(couldBeWatcher('/System/Library/CoreServices/Finder.app/Contents/MacOS/Finder')).toBe(false);
    expect(couldBeWatcher('sleep 30')).toBe(false);
    const other = spawn('sleep', ['30'], { stdio: 'ignore' });
    try {
      await new Promise((r) => setTimeout(r, 100));
      writeFileSync(lock, String(other.pid));
      const w = watcher();
      await w.tick();
      expect(holder()).toBe(process.pid);
      w.stop();
    } finally {
      other.kill('SIGKILL');
    }
  });

  it('renews its lock on every look, and gives way once another watcher holds it', async () => {
    const w = watcher();
    await w.tick();
    expect(readFileSync(lock, 'utf8')).toBe(`${process.pid} beat`);
    utimesSync(lock, new Date(Date.now() - 120_000), new Date(Date.now() - 120_000));
    await w.tick();
    expect(Date.now() - statSync(lock).mtimeMs).toBeLessThan(5000);
    // Held up past the limit (the machine slept), another viewer's watcher took over.
    writeFileSync(lock, `${stranger.pid} beat`);
    await w.tick();
    expect(holder()).toBe(stranger.pid);
    w.stop();
    expect(holder()).toBe(stranger.pid);
  });
});

describe('a viewer that is stopped', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => {
    home = await tempHome();
  });
  afterEach(() => home.cleanup());

  it('gives up the comment watch and ends promptly, even with a page still connected', async () => {
    setWatch(true);
    const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
    const port = await new Promise<number>((done) => {
      const s = createServer();
      s.listen(0, '127.0.0.1', () => {
        const p = (s.address() as AddressInfo).port;
        s.close(() => done(p));
      });
    });
    const viewer = spawn(process.execPath, [cli, 'dev', '--port', String(port)], { env: process.env, stdio: 'ignore' });
    const lock = join(home.dir, 'watch.pid');
    try {
      const exited = new Promise<number | null>((r) => viewer.on('exit', (code) => r(code)));
      // Its watcher takes the watch on its first look.
      for (let i = 0; i < 150 && !existsSync(lock); i++) await new Promise((r) => setTimeout(r, 100));
      expect(readFileSync(lock, 'utf8')).toBe(`${viewer.pid} beat`);
      // An open page holds an event stream, which never ends by itself.
      const page = new AbortController();
      const stream = await fetch(`http://127.0.0.1:${port}/api/events`, { signal: page.signal });
      expect(stream.status).toBe(200);
      const t = Date.now();
      viewer.kill('SIGTERM');
      expect(await exited).toBe(0);
      expect(Date.now() - t).toBeLessThan(4000);
      expect(existsSync(lock)).toBe(false);
      page.abort();
    } finally {
      viewer.kill('SIGKILL');
    }
  }, 30_000);
});
