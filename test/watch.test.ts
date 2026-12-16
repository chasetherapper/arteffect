import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { AGENT_FLAGS } from '../src/agent-defaults.js';
import { addComment, listFeedback } from '../src/comments.js';
import { claimFeedback, deliveries, exhibitRepos, noteRepo } from '../src/delivery.js';
import { updateConfig } from '../src/config.js';
import type { Presence } from '../src/presence.js';
import { backoffMs, DEFAULT_RESUME, fillCommand, planWakes, readWatchConfig, runWake, setWatch, startWatcher, watchStatus, type WakePlan } from '../src/watch.js';
import { tempHome } from './helpers.js';

const chase = { kind: 'person' as const, name: 'chase' };
const LATER = 60_000; // past the grace period, inside the 15-minute lease

describe('arteffect watch', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let id: string;
  let proj: string;

  beforeEach(async () => {
    home = await tempHome();
    proj = await mkdtemp(join(tmpdir(), 'arteffect-proj-'));
    ws = await Workspace.open({ repoPath: proj });
    id = (await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' } })).manifest.id;
    await noteRepo(id, ws.repoPath);
  });
  afterEach(async () => {
    await home.cleanup();
    await rm(proj, { recursive: true, force: true });
  });

  /** A Codex session took a first comment (and answered it), then stopped; now a new comment waits. */
  async function stoppedSession(body = 'Make the heading blue') {
    await addComment(ws, id, { body: 'first', author: chase });
    await claimFeedback(ws, { agent: 'codex', session: 'thread-abc123' });
    const t = await addComment(ws, id, { body, author: chase });
    return t;
  }

  const plan = async (presence: Presence[] = [], now = Date.now() + LATER) =>
    planWakes({
      threads: await listFeedback(ws, { status: 'all' }),
      ledger: await deliveries(),
      presence,
      repos: await exhibitRepos(),
      repoPath: ws.repoPath,
      resume: DEFAULT_RESUME,
      now,
      cli: 'arteffect',
    });

  const livePresence = (repo: string): Presence => ({ pid: process.pid, agent: 'codex', repo, startedAt: new Date().toISOString(), seenAt: new Date().toISOString() });

  it('resumes the last session on the exhibit when no agent is live', async () => {
    const t = await stoppedSession();
    const plans = await plan();
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ exhibit: id, threads: [t.id], agent: 'codex', session: 'thread-abc123' });
    expect(plans[0].argv.slice(0, 4)).toEqual(['codex', 'exec', 'resume', 'thread-abc123']);
    expect(plans[0].argv[4]).toBe(`New feedback on arteffect exhibit ${id} (thread ${t.id}). Run \`arteffect feedback check --agent codex\` to read it, then make the change and reply in the thread as it describes.`);
  });

  it('skips the exhibit while an agent on its project is live', async () => {
    await stoppedSession();
    expect(await plan([livePresence(proj)])).toEqual([]);
    // An agent live on another project doesn't count.
    expect(await plan([livePresence(tmpdir())])).toHaveLength(1);
  });

  it('waits out the grace period, so a live hook can take the comment first', async () => {
    await stoppedSession();
    expect(await plan([], Date.now())).toEqual([]);
  });

  it('skips comments an agent already holds, and exhibits no resumable session touched', async () => {
    await stoppedSession();
    await claimFeedback(ws, { agent: 'cli' });
    expect(await plan()).toEqual([]);

    const other = (await ws.create({ name: 'Other', type: 'html', files: { 'index.html': 'x' } })).manifest.id;
    await noteRepo(other, ws.repoPath);
    await addComment(ws, other, { body: 'hi', author: chase });
    expect(await plan()).toEqual([]);
  });

  it.for([
    [1, ['-m', 'anthropic/claude-sonnet-4-5', '--variant', 'high']],
    [2, ['-m', 'anthropic/claude-sonnet-4-5#high']],
  ] as const)('wakes OpenCode %i with the model and effort picked in Settings', async ([major, flags], ctx) => {
    const version = vi.spyOn(AGENT_FLAGS.opencode, 'major').mockReturnValue(major);
    ctx.onTestFinished(() => { version.mockRestore(); });
    await addComment(ws, id, { body: 'first', author: chase });
    await claimFeedback(ws, { agent: 'opencode', session: 'ses_abc123' });
    await addComment(ws, id, { body: 'second', author: chase });
    const [p] = planWakes({
      threads: await listFeedback(ws, { status: 'all' }),
      ledger: await deliveries(),
      presence: [],
      repos: await exhibitRepos(),
      repoPath: ws.repoPath,
      resume: DEFAULT_RESUME,
      now: Date.now() + LATER,
      cli: 'arteffect',
      defaults: { opencode: { model: 'anthropic/claude-sonnet-4-5', effort: 'high' } },
    });
    expect(p.argv.slice(0, -1)).toEqual(['opencode', 'run', ...flags, '-s', 'ses_abc123']);
  });

  it('never puts comment text on the command line', async () => {
    const evil = '$(touch /tmp/pwned) `rm -rf ~` {session} {prompt} --dangerously-bypass ; codex exec';
    await stoppedSession(evil);
    const [p] = await plan();
    expect(p.argv.join('\u0000')).not.toContain('pwned');
    expect(p.argv.join('\u0000')).not.toContain('dangerously');
    expect(p.argv).toHaveLength(DEFAULT_RESUME.codex.length);
  });

  it('refuses session ids that could be read as options or shell syntax', async () => {
    await addComment(ws, id, { body: 'first', author: chase });
    await claimFeedback(ws, { agent: 'codex', session: '--config=evil' });
    await addComment(ws, id, { body: 'second', author: chase });
    expect(await plan()).toEqual([]);
  });

  it('fills placeholders once, without re-reading substituted values', () => {
    expect(fillCommand(['x', '--resume={session}', '{prompt}'], { session: 's1', prompt: 'p {session}', exhibit: 'e', thread: 't', repo: '/r' })).toEqual(['x', '--resume=s1', 'p {session}']);
  });

  it('backs off 1s doubling to 30s and gives up after 5 tries, recording the failure', async () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(backoffMs)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
    await stoppedSession();
    const [p] = await plan();
    const slept: number[] = [];
    let runs = 0;
    const s = await runWake(p, {
      run: async () => (runs++, { ok: false, error: 'codex: not found' }),
      sleep: async (ms) => void slept.push(ms),
      stillWaiting: async () => true,
    });
    expect(runs).toBe(5);
    expect(slept).toEqual([1000, 2000, 4000, 8000]);
    expect(s).toMatchObject({ state: 'failed', attempts: 5, error: 'codex: not found' });
    expect(await watchStatus()).toEqual([expect.objectContaining({ exhibit: id, state: 'failed', attempts: 5 })]);
  });

  it('opens a visible wake in the workbench when "In the app" is picked, else a terminal window', async () => {
    await stoppedSession();
    const input = { threads: await listFeedback(ws, { status: 'all' }), ledger: await deliveries(), presence: [], repos: await exhibitRepos(), repoPath: ws.repoPath, resume: DEFAULT_RESUME, now: Date.now() + LATER, cli: 'arteffect' };
    const [p] = planWakes({ ...input, visible: { terminal: 'app', platform: 'darwin' } });
    expect(p).toMatchObject({ visible: true, inApp: true });
    expect(p.argv[0]).toBe('osascript'); // the fallback
    const ran: string[][] = [];
    const run = async (argv: string[]) => (ran.push(argv), { ok: true });
    const opened: string[] = [];
    const s = await runWake(p, { run, launch: (spec, line) => (opened.push(line), spec.cwd === p.repo) });
    expect(s.state).toBe('resumed');
    expect(ran).toEqual([]);
    expect(opened[0]).toContain('codex resume');
    // No workbench open: the terminal window.
    await runWake(p, { run, launch: () => false });
    expect(ran.length).toBe(1);
    // Another terminal picked: never the app.
    const [q] = planWakes({ ...input, visible: { terminal: 'iterm', platform: 'darwin' } });
    expect(q.inApp).toBeUndefined();
    expect(planWakes({ ...input, visible: { terminal: 'default', platform: 'darwin' } })[0].inApp).toBeUndefined();
    // Nothing picked (D39): the app when a workbench is open, else the terminal window.
    expect(planWakes({ ...input, visible: { platform: 'darwin' } })[0]).toMatchObject({ visible: true, inApp: true });
  });

  it('runs a background wake as a hidden workbench shell when one is open, else headless (D42)', async () => {
    await stoppedSession();
    const input = { threads: await listFeedback(ws, { status: 'all' }), ledger: await deliveries(), presence: [], repos: await exhibitRepos(), repoPath: ws.repoPath, resume: DEFAULT_RESUME, now: Date.now() + LATER, cli: 'arteffect' };
    const [p] = planWakes({ ...input, inApp: {} });
    expect(p).toMatchObject({ inApp: true, background: true });
    expect(p.visible).toBeUndefined();
    expect(p.argv.slice(0, 3)).toEqual(['codex', 'exec', 'resume']); // headless stays the fallback
    expect(p.spec?.argv[0]).toBe('codex');
    const ran: string[][] = [];
    const run = async (argv: string[]) => (ran.push(argv), { ok: true });
    const asked: (boolean | undefined)[] = [];
    expect((await runWake(p, { run, launch: (_s, _l, o) => (asked.push(o?.background), true) })).state).toBe('resumed');
    expect(asked).toEqual([true]);
    expect(ran).toEqual([]);
    await runWake(p, { run, launch: () => false });
    expect(ran[0].slice(0, 3)).toEqual(['codex', 'exec', 'resume']);
    // Another terminal picked: background wakes stay headless.
    expect(planWakes({ ...input, inApp: { terminal: 'kitty' } })[0].inApp).toBeUndefined();
    expect(planWakes(input)[0].inApp).toBeUndefined();
  });

  it('stops retrying once an agent takes the comment, and records a success', async () => {
    await stoppedSession();
    const [p] = await plan();
    let runs = 0;
    const s = await runWake(p, { run: async () => (++runs < 3 ? { ok: false } : { ok: true }), sleep: async () => {}, stillWaiting: async () => true });
    expect(s).toMatchObject({ state: 'resumed', attempts: 3 });
    runs = 0;
    const s2 = await runWake(p, { run: async () => (runs++, { ok: false }), sleep: async () => {}, stillWaiting: async () => false });
    expect(runs).toBe(1);
    expect(s2.state).toBe('resumed');
  });

  it('is off by default and wakes each comment once when on', async () => {
    await stoppedSession();
    const calls: { argv: string[]; cwd: string }[] = [];
    const run = async (argv: string[], cwd: string) => (calls.push({ argv, cwd }), { ok: true });
    expect(readWatchConfig().enabled).toBeUndefined();
    const off = startWatcher(ws, { run, autostart: false });
    expect(await off.tick()).toEqual([]);
    off.stop();

    setWatch(true);
    updateConfig({ watch: { ...readWatchConfig(), graceMs: 0 } });
    const w = startWatcher(ws, { run, autostart: false, sleep: async () => {} });
    try {
      expect(await w.tick()).toHaveLength(1);
      await new Promise((r) => setTimeout(r, 50));
      expect(calls).toHaveLength(1);
      expect(calls[0].argv[3]).toBe('thread-abc123');
      expect(await w.tick()).toEqual([]);
      expect(JSON.parse(await readFile(join(home.dir, 'watch.json'), 'utf8')).wakes[id].state).toBe('resumed');
    } finally {
      w.stop();
    }
  });
});
