import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { addComment, listFeedback } from '../src/comments.js';
import { claimFeedback, deliveries, exhibitRepos, isFor, noteRepo } from '../src/delivery.js';
import { agentOfArgs, callerStopped, isStopped, mentionsIn, OWNER_GRACE_MS, ownerOf, placeOf, readStopped, resumeSession, setOwner, stopSession, type ProcTable } from '../src/routing.js';
import { DEFAULT_RESUME, planWakes } from '../src/watch.js';
import { summarizeAgents } from '../src/reconnect.js';
import { savePanes } from '../src/workbench.js';
import { spawn } from 'node:child_process';
import { tempHome } from './helpers.js';

const chase = { kind: 'person' as const, name: 'chase' };

describe('mentions', () => {
  it('reads the agents a comment @mentions', () => {
    expect(mentionsIn('@OpenCode make it blue')).toEqual(['opencode']);
    expect(mentionsIn('hey @Claude Code and @codex, look')).toEqual(['claude-code', 'codex']);
    expect(mentionsIn('@claude-code then @Claude again')).toEqual(['claude-code']);
    expect(mentionsIn('@open code please')).toEqual(['opencode']);
    expect(mentionsIn('mail me at chase@codex.dev or @codexy')).toEqual([]);
    expect(mentionsIn('no mention here')).toEqual([]);
  });
});

describe('routing comments to one agent', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let id: string;
  let proj: string;
  let clock: number;
  const advance = (ms: number) => vi.setSystemTime((clock += ms));

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    clock = Date.parse('2026-11-20T12:00:00Z');
    vi.setSystemTime(clock);
    home = await tempHome();
    proj = await mkdtemp(join(tmpdir(), 'arteffect-proj-'));
    ws = await Workspace.open({ repoPath: proj });
    id = (await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' }, provenance: { agent: 'opencode' } })).manifest.id;
    await noteRepo(id, ws.repoPath);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await home.cleanup();
    await rm(proj, { recursive: true, force: true });
  });

  /** An idle session listening for comments on the project (this test process stands in for it). */
  function listening(agent: string, session = `${agent}-1`) {
    const dir = join(home.dir, 'hooks', 'waiting');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${session}.json`), JSON.stringify({ pid: process.pid, agent, session, repo: realpathSync(proj), since: new Date().toISOString() }));
  }

  it('gives an @mentioned comment only to that agent', async () => {
    await addComment(ws, id, { body: '@Claude Code make it red', author: chase });
    expect((await claimFeedback(ws, { agent: 'opencode' })).count).toBe(0);
    expect((await claimFeedback(ws, { agent: 'cli' })).count).toBe(0);
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(1);
  });

  it('keeps a reply with the agent the thread mentioned', async () => {
    const t = await addComment(ws, id, { body: '@Codex make it red', author: chase });
    expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(1);
    const { updateThread } = await import('../src/comments.js');
    await updateThread(ws, id, t.id, { author: chase, body: 'darker please' });
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(0);
    expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(1);
  });

  it('offers an un-mentioned comment to the owner first while it runs', async () => {
    listening('opencode');
    await addComment(ws, id, { body: 'make it red', author: chase });
    expect(await isFor(ws, { agent: 'claude-code' }, (await listFeedback(ws))[0].id)).toBe(false);
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(0);
    // The owner had its chance; anyone may take it now.
    advance(OWNER_GRACE_MS + 1000);
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(1);
  });

  it('lets the owner take it at once, and anyone when the owner is not running', async () => {
    listening('opencode');
    await addComment(ws, id, { body: 'one', author: chase });
    expect((await claimFeedback(ws, { agent: 'opencode' })).count).toBe(1);
    rmWaiting();
    await addComment(ws, id, { body: 'two', author: chase });
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(1);
  });
  const rmWaiting = () => writeFileSync(join(home.dir, 'hooks', 'waiting', 'opencode-1.json'), '{');

  it('defaults the owner to the agent that made the exhibit', () => {
    // History comes newest first: Claude Code edited it after OpenCode made it.
    expect(ownerOf(id, [{ agent: 'claude-code' }, { agent: 'person:Chase' }, { agent: 'opencode' }])).toEqual({ agent: 'opencode', picked: false });
    expect(ownerOf(id, [{ agent: 'claude-code' }, { agent: 'person:Chase' }])).toEqual({ agent: 'claude-code', picked: false });
    expect(ownerOf(id, [{ agent: 'person:Chase' }])).toBeUndefined();
  });

  it('uses the owner a person picked over the one that made it', async () => {
    expect(ownerOf(id, [{ agent: 'opencode' }])).toEqual({ agent: 'opencode', picked: false });
    setOwner(id, 'claude-code');
    expect(ownerOf(id, [{ agent: 'opencode' }])).toEqual({ agent: 'claude-code', picked: true });
    listening('claude-code');
    await addComment(ws, id, { body: 'make it red', author: chase });
    expect((await claimFeedback(ws, { agent: 'opencode' })).count).toBe(0);
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(1);
    setOwner(id, undefined);
    expect(ownerOf(id, [{ agent: 'opencode' }])?.picked).toBe(false);
    expect(() => setOwner(id, 'nobody')).toThrow(/Unknown agent/);
  });

  it('sends a message without a mention to the agent mentioned in the same burst', async () => {
    listening('claude-code');
    const t = await addComment(ws, id, { body: 'make it red everywhere', author: chase });
    const { updateThread } = await import('../src/comments.js');
    await updateThread(ws, id, t.id, { author: chase, body: '@OpenCode' });
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(0);
    advance(OWNER_GRACE_MS + 1000);
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(0);
    expect((await claimFeedback(ws, { agent: 'opencode' })).count).toBe(2);
  });

  it('prefers an owner the person picked over an agent that had the thread before', async () => {
    listening('opencode');
    listening('claude-code');
    const t = await addComment(ws, id, { body: 'make the logo red', author: chase });
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(0);
    advance(OWNER_GRACE_MS + 1000);
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(1);
    const { updateThread } = await import('../src/comments.js');
    await updateThread(ws, id, t.id, { author: { kind: 'agent', name: 'claude-code' }, body: 'Done', status: 'addressed' });
    advance(1000);
    setOwner(id, 'opencode');
    advance(1000);
    await updateThread(ws, id, t.id, { author: chase, body: 'on every artboard too' });
    expect((await claimFeedback(ws, { agent: 'claude-code' })).count).toBe(0);
    expect((await claimFeedback(ws, { agent: 'opencode' })).count).toBe(1);
  });

  it('hands nothing to a stopped session', async () => {
    await addComment(ws, id, { body: 'make it red', author: chase });
    stopSession({ agent: 'claude-code', session: 'abc' });
    expect(readStopped()).toHaveLength(1);
    expect((await claimFeedback(ws, { agent: 'claude-code', session: 'abc' })).count).toBe(0);
    resumeSession({ session: 'abc' });
    expect((await claimFeedback(ws, { agent: 'claude-code', session: 'abc' })).count).toBe(1);
  });

  it('offers a comment to a session in a workbench shell first, within what mentions and the owner allow (D43)', async () => {
    // A Claude Code session in a workbench pane (a child process stands in for it); this
    // test process is a session elsewhere. OpenCode made the exhibit but isn't running.
    const child = spawn('sleep', ['30']);
    try {
      const dir = join(home.dir, 'hooks', 'waiting');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'pane.json'), JSON.stringify({ pid: child.pid, agent: 'claude-code', session: 'pane-1', repo: realpathSync(proj), since: new Date().toISOString() }));
      savePanes([{ pane: 3, title: 'claude', pids: [child.pid!] }]);
      await addComment(ws, id, { body: 'make it red', author: chase });
      expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(0);
      expect((await claimFeedback(ws, { agent: 'claude-code', session: 'elsewhere' })).count).toBe(0);
      advance(OWNER_GRACE_MS + 1000);
      expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(1);

      // A mention still decides: no Codex in the app, so Codex elsewhere takes it at once.
      await addComment(ws, id, { body: '@Codex make it blue', author: chase });
      expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(1);

      // The session in the pane takes it at once.
      savePanes([{ pane: 3, title: 'claude', pids: [child.pid!, process.pid] }]);
      await addComment(ws, id, { body: 'make it green', author: chase });
      expect((await claimFeedback(ws, { agent: 'claude-code', session: 'pane-1' })).count).toBe(1);

      // No workbench running: no preference.
      savePanes([]);
      await addComment(ws, id, { body: 'make it pink', author: chase });
      expect((await claimFeedback(ws, { agent: 'codex' })).count).toBe(1);
    } finally {
      child.kill();
    }
  });

  it('wakes the mentioned agent, not the last one', async () => {
    vi.useRealTimers();
    await addComment(ws, id, { body: 'first', author: chase });
    await claimFeedback(ws, { agent: 'claude-code', session: 'claude-1' });
    await addComment(ws, id, { body: 'second', author: chase });
    await claimFeedback(ws, { agent: 'codex', session: 'codex-1' });
    await addComment(ws, id, { body: '@Claude Code make it red', author: chase });
    const plan = async (presence = [] as never[], stopped = [] as never[]) =>
      planWakes({ threads: await listFeedback(ws, { status: 'all' }), ledger: await deliveries(), presence, repos: await exhibitRepos(), repoPath: ws.repoPath, resume: DEFAULT_RESUME, now: Date.now() + 60_000, cli: 'arteffect', stopped });
    const [p] = await plan();
    expect(p).toMatchObject({ agent: 'claude-code', session: 'claude-1' });
    expect(p.argv.join(' ')).toContain('feedback check --agent claude-code');
    // Codex being live doesn't stop the wake: the comment isn't for it.
    const codexLive = { pid: process.pid, agent: 'codex', repo: realpathSync(proj), startedAt: new Date().toISOString(), seenAt: new Date().toISOString() };
    expect(await plan([codexLive] as never)).toHaveLength(1);
    // A stopped session is never woken.
    expect(await plan([], [{ agent: 'claude-code', session: 'claude-1', at: new Date().toISOString() }] as never)).toEqual([]);
  });
});

describe('finding a session', () => {
  const table: ProcTable = new Map(
    [
      { pid: 1, ppid: 0, tty: '??', args: '/sbin/launchd' },
      { pid: 100, ppid: 1, tty: '??', args: '/Applications/Ghostty.app/Contents/MacOS/ghostty' },
      { pid: 200, ppid: 100, tty: 'ttys004', args: '/usr/bin/login -flp chase /bin/zsh' },
      { pid: 300, ppid: 200, tty: 'ttys004', args: '-zsh' },
      { pid: 400, ppid: 300, tty: 'ttys004', args: '/Users/me/.local/share/claude/versions/2.1.0/claude --resume abc' },
      { pid: 500, ppid: 400, tty: 'ttys004', args: 'node /usr/local/bin/arteffect mcp' },
      { pid: 600, ppid: 1, tty: '??', args: 'claude --resume x -p wake' },
      { pid: 700, ppid: 600, tty: '??', args: 'npm exec arteffect mcp' },
      { pid: 701, ppid: 700, tty: '??', args: 'node arteffect mcp' },
    ].map((p) => [p.pid, p]),
  );

  it('finds the agent process and the terminal it runs in', () => {
    expect(placeOf(500, table)).toEqual({ agentPid: 400, agent: 'claude-code', terminal: 'Ghostty', tty: 'ttys004', command: expect.stringContaining('claude --resume abc') });
  });

  it('says when a session runs in the background', () => {
    expect(placeOf(701, table)).toEqual({ agentPid: 600, agent: 'claude-code', command: 'claude --resume x -p wake' });
    // Never mistaken for the interactive Claude Code in the same folder.
    expect(placeOf(701, table, '/work/mess', () => new Map([[400, '/work/mess']])).tty).toBeUndefined();
  });

  it('finds the terminal of an agent that runs tools from a background process', () => {
    const t: ProcTable = new Map([
      ...table,
      // OpenCode: the TUI in Ghostty, and a server with no terminal that runs the MCP server.
      [800, { pid: 800, ppid: 300, tty: 'ttys007', args: '/opt/homebrew/bin/opencode' }],
      [810, { pid: 810, ppid: 1, tty: '??', args: '/opt/homebrew/bin/opencode serve' }],
      [811, { pid: 811, ppid: 810, tty: '??', args: 'node /usr/local/bin/arteffect mcp' }],
      // Another OpenCode in another folder.
      [900, { pid: 900, ppid: 300, tty: 'ttys009', args: 'opencode' }],
    ]);
    const cwds = (pids: number[]) => new Map(pids.map((p) => [p, p === 800 ? '/work/mess' : '/work/other']));
    expect(placeOf(811, t, '/work/mess', cwds)).toEqual({ agentPid: 810, agent: 'opencode', terminal: 'Ghostty', tty: 'ttys007', command: '/opt/homebrew/bin/opencode serve', viaFolder: true, shared: true });
    // Without the folder there is no telling which window it is.
    expect(placeOf(811, t, undefined, cwds)).toMatchObject({ agentPid: 810, agent: 'opencode' });
    expect(placeOf(811, t, undefined, cwds).tty).toBeUndefined();
  });

  it('walks up to the terminal when the agent process has none', () => {
    const t: ProcTable = new Map([
      ...table,
      [820, { pid: 820, ppid: 300, tty: 'ttys004', args: 'opencode' }],
      [821, { pid: 821, ppid: 820, tty: '??', args: 'opencode worker' }],
      [822, { pid: 822, ppid: 821, tty: '??', args: 'node arteffect mcp' }],
    ]);
    expect(placeOf(822, t)).toMatchObject({ agentPid: 820, agent: 'opencode', terminal: 'Ghostty', tty: 'ttys004' });
  });

  it('never takes the Claude desktop app for the agent', () => {
    const t: ProcTable = new Map([
      [15952, { pid: 15952, ppid: 1, tty: '??', args: '/Applications/Claude.app/Contents/MacOS/Claude' }],
      [52558, { pid: 52558, ppid: 15952, tty: '??', args: '/Applications/Claude.app/Contents/Helpers/disclaimer' }],
      [52559, { pid: 52559, ppid: 52558, tty: '??', args: '/Users/me/Library/Application Support/Claude/claude-code/2.1.0/claude --output-format stream-json' }],
      [52565, { pid: 52565, ppid: 52559, tty: '??', args: 'node /usr/local/bin/arteffect mcp' }],
    ]);
    expect(placeOf(52565, t)).toMatchObject({ agentPid: 52559, agent: 'claude-code', terminal: 'Claude' });
    expect(placeOf(52565, t).tty).toBeUndefined();
    expect(agentOfArgs('/Applications/Claude.app/Contents/MacOS/Claude')).toBeUndefined();
    expect(agentOfArgs('/Applications/Cursor.app/Contents/MacOS/Cursor')).toBeUndefined();
    // The Claude app ships the CLI in a bundle of its own.
    const bundled = '/Users/me/Library/Application Support/Claude/claude-code/2.1.0/claude.app/Contents/MacOS/claude';
    expect(agentOfArgs(bundled + ' --output-format stream-json')).toBe('claude-code');
    const t2: ProcTable = new Map([
      ...t,
      [52558, { pid: 52558, ppid: 15952, tty: '??', args: `/Applications/Claude.app/Contents/Helpers/disclaimer --wrap ${bundled}` }],
      [52559, { pid: 52559, ppid: 52558, tty: '??', args: bundled }],
    ]);
    expect(placeOf(52565, t2)).toMatchObject({ agentPid: 52559, agent: 'claude-code', terminal: 'Claude' });
  });

  it('knows agents by their program', () => {
    expect(agentOfArgs('opencode')).toBe('opencode');
    expect(agentOfArgs('/opt/homebrew/bin/codex resume')).toBe('codex');
    expect(agentOfArgs('node /usr/lib/node_modules/@anthropic-ai/claude-code/cli.js')).toBe('claude-code');
    expect(agentOfArgs('-zsh')).toBeUndefined();
    expect(agentOfArgs('/Users/c/Library/Application Support/Claude/claude-code/2.1.0/claude --resume x')).toBe('claude-code');
    expect(agentOfArgs('node /usr/local/bin/codex exec')).toBe('codex');
    expect(agentOfArgs('vim notes-about-claude')).toBeUndefined();
  });
});

describe('one row per session', () => {
  const at = new Date().toISOString();
  const presence = [
    { pid: 11, agent: 'claude-code', repo: '/work/mess', startedAt: at, seenAt: at },
    { pid: 21, agent: 'claude-code', repo: '/work/mess', startedAt: at, seenAt: at },
  ];
  const waiters = [{ pid: 12, agent: 'claude-code', session: 'build-session', repo: '/work/mess', since: at }];
  // MCP 11 and waiter 12 run under Claude Code 10; MCP 21 under another Claude Code, 20.
  const agentOf: Record<number, string> = { 11: 'pid:10', 12: 'pid:10', 21: 'pid:20' };

  it('keeps two sessions of one agent in one folder apart', () => {
    const { agents } = summarizeAgents({ presence, waiters, folders: ['/work/mess'], deliveries: [], history: [], sessionOf: (p) => agentOf[p] });
    expect(agents.map((a) => [a.state, a.session, a.pids])).toEqual(
      expect.arrayContaining([
        ['listening', 'build-session', [11, 12]],
        ['live', undefined, [21]],
      ]),
    );
    expect(agents).toHaveLength(2);
  });

  it('groups by agent and folder when processes are unknown', () => {
    expect(summarizeAgents({ presence, waiters, folders: ['/work/mess'], deliveries: [], history: [] }).agents).toHaveLength(1);
  });
});

describe('stopping one OpenCode session', () => {
  // OpenCode runs every session's tools (hooks, MCP servers) from one shared server.
  const server = 98719;
  const table: ProcTable = new Map(
    [
      { pid: 1, ppid: 0, tty: '??', args: '/sbin/launchd' },
      { pid: server, ppid: 1, tty: '??', args: '/opt/homebrew/bin/opencode serve --service' },
      { pid: 200, ppid: server, tty: '??', args: 'node /x/dist/cli.js mcp' },
      { pid: 300, ppid: server, tty: '??', args: 'node /x/dist/cli.js hook check --agent opencode' },
    ].map((p) => [p.pid, p]),
  );
  const at = new Date().toISOString();

  it('marks the shared server, so a stop never records it', () => {
    expect(placeOf(200, table)).toMatchObject({ agent: 'opencode', agentPid: server, shared: true });
  });

  it('does not stop every session when an old stop names the shared server', () => {
    const old = [{ agent: 'opencode', pid: 200, agentPid: server, session: 'ses_old', at }];
    // A hook for another session, under the same server: not stopped.
    expect(callerStopped(old, 'ses_new', table, 300)).toBe(false);
    expect(isStopped(old, { pid: server })).toBe(false);
    // The stopped session itself still is.
    expect(callerStopped(old, 'ses_old', table, 300)).toBe(true);
    expect(isStopped(old, { pid: 200 })).toBe(true);
  });

  it('still stops a Claude Code session by its own process', () => {
    const stopped = [{ agent: 'claude-code', pid: 200, agentPid: server, at }];
    expect(callerStopped(stopped, undefined, table, 300)).toBe(true);
  });
});
