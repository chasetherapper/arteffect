import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { addComment } from '../src/comments.js';
import { claimFeedback, noteRepo } from '../src/delivery.js';
import { readConfig, updateConfig } from '../src/config.js';
import { announce, announceWaiter, liveWaiters, type Presence } from '../src/presence.js';
import { installedTerminals, reconnect, reconnectArgv, reconnectConfig, reconnectPrompt, setTerminal, shellLine, summarizeAgents, terminalArgv, terminalId } from '../src/reconnect.js';
import { isWatched, planWakes, readWatchConfig, setExhibitWatch, setWakeVisible, watchActive } from '../src/watch.js';
import { startViewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

const chase = { kind: 'person' as const, name: 'chase' };
const T = (min: number) => new Date(Date.UTC(2026, 10, 20, 12, min)).toISOString();

describe('who is on an exhibit', () => {
  const folder = tmpdir();
  const base = { presence: [] as Presence[], waiters: [], folders: [folder], deliveries: [], history: [] };

  it('shows agents running on the exhibit project, not elsewhere', () => {
    const presence: Presence[] = [
      { pid: 1, agent: 'claude-code', repo: folder, startedAt: T(0), seenAt: T(5) },
      { pid: 2, agent: 'codex-mcp-client', repo: '/somewhere/else', startedAt: T(0), seenAt: T(5) },
    ];
    const s = summarizeAgents({ ...base, presence });
    expect(s.agents).toEqual([expect.objectContaining({ agent: 'claude-code', name: 'Claude Code', state: 'live' })]);
    expect(s.last).toBeUndefined();
  });

  it('marks an idle session waiting on comments as listening, once per agent and folder', () => {
    const presence: Presence[] = [
      { pid: 1, agent: 'claude-code', repo: folder, startedAt: T(0), seenAt: T(5) },
      { pid: 3, agent: 'claude-code', repo: folder, startedAt: T(1), seenAt: T(4) },
    ];
    const waiters = [{ pid: 9, agent: 'claude-code', session: 'abc-123', repo: folder, since: T(3) }];
    const s = summarizeAgents({ ...base, presence, waiters });
    expect(s.agents).toHaveLength(1);
    expect(s.agents[0]).toMatchObject({ state: 'listening', session: 'abc-123' });
  });

  it('falls back to the last agent, with its session from the delivery ledger', () => {
    const s = summarizeAgents({
      ...base,
      deliveries: [
        { to: 'codex', session: 'thread-1', repo: folder, at: T(10) },
        { to: 'cli', at: T(30) },
      ],
      history: [{ agent: 'codex', date: T(20) }, { agent: 'person:chase', date: T(40) }],
    });
    expect(s.agents).toEqual([]);
    expect(s.last).toMatchObject({ agent: 'codex', name: 'Codex', state: 'last', at: T(20), session: 'thread-1', canReconnect: true });
  });

  it('can reconnect a saver with no session (resumes the latest in the folder), but not an unknown agent', () => {
    const saver = summarizeAgents({ ...base, history: [{ agent: 'claude-code', date: T(1) }] }).last;
    expect(saver).toMatchObject({ canReconnect: true });
    expect(saver).not.toHaveProperty('session');
    expect(summarizeAgents({ ...base, history: [{ agent: 'cursor', date: T(1) }] }).last).toMatchObject({ name: 'Cursor', canReconnect: false });
    expect(summarizeAgents({ ...base, history: [{ agent: 'person:chase', date: T(1) }] }).last).toBeUndefined();
  });

  it('ignores session ids that are not safe on a command line', () => {
    const s = summarizeAgents({ ...base, deliveries: [{ to: 'claude-code', session: '--evil; rm -rf ~', repo: folder, at: T(1) }] });
    expect(s.last?.session).toBeUndefined();
  });
});

describe('reconnect commands', () => {
  it('resumes the session, adding the prompt only when comments wait', () => {
    expect(reconnectArgv({ agent: 'claude-code', session: 'abc' }, '')).toEqual(['claude', '--resume', 'abc']);
    const p = reconnectPrompt('page', 2, 'arteffect');
    expect(p).toContain('2 comments are waiting on arteffect exhibit page');
    expect(reconnectArgv({ agent: 'claude-code', session: 'abc' }, p)).toEqual(['claude', '--resume', 'abc', p]);
    expect(reconnectArgv({ agent: 'codex', session: 't-1' }, p)).toEqual(['codex', 'resume', 't-1']);
    expect(reconnectArgv({ agent: 'codex' }, '')).toEqual(['codex', 'resume', '--last']);
    expect(reconnectArgv({ agent: 'claude-code' }, '')).toEqual(['claude', '--continue']);
    expect(reconnectArgv({ agent: 'cursor', session: 'x' }, '')).toBeUndefined();
  });

  it('quotes the line and builds a terminal command per platform', () => {
    const line = shellLine(['claude', '--resume', 'abc', "Run it's check"], "/Users/me/My Project");
    expect(line).toBe(`cd '/Users/me/My Project' && claude --resume abc 'Run it'\\''s check'`);
    const mac = terminalArgv('cd /x && echo "hi"', 'darwin')!;
    expect(mac[0]).toBe('osascript');
    expect(mac).toContain('do script "cd /x && echo \\"hi\\""');
    expect(terminalArgv('ls', 'darwin', 'iTerm')!.join(' ')).toContain('iTerm');
    expect(terminalArgv('ls', 'linux')).toEqual(['x-terminal-emulator', '-e', 'sh', '-c', 'ls; exec "${SHELL:-sh}"']);
    expect(terminalArgv('ls', 'win32')).toBeUndefined();
    expect(terminalArgv('ls', 'win32', ['wt', 'sh', '-c', '{command}'])).toEqual(['wt', 'sh', '-c', 'ls']);
  });

  it('opens the terminal through the launcher, and hands back the command', async () => {
    const home = await tempHome();
    try {
      const seen: string[][] = [];
      const folder = realpathSync(tmpdir());
      const r = await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'darwin', launcher: async (a) => (seen.push(a), { ok: true }) });
      expect(r).toEqual({ ok: true, command: `cd ${folder} && claude --resume abc` });
      expect(seen[0][0]).toBe('osascript');
      const r2 = await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'win32' });
      expect(r2.ok).toBe(false);
      expect(r2.command).toContain('claude --resume abc');
    } finally {
      await home.cleanup();
    }
  });
});

describe('watching one exhibit', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => (home = await tempHome()));
  afterEach(() => home.cleanup());

  it('turns on for one exhibit without turning on the rest', () => {
    expect(watchActive(readWatchConfig())).toBe(false);
    setExhibitWatch('page', true);
    const cfg = readWatchConfig();
    expect(watchActive(cfg)).toBe(true);
    expect(isWatched(cfg, 'page')).toBe(true);
    expect(isWatched(cfg, 'other')).toBe(false);
    expect(cfg.resume?.['claude-code']).toBeDefined();
    setExhibitWatch('page', false);
    expect(readConfig().watch?.exhibits).toBeUndefined();
  });

  it('can leave one exhibit out while everything else is watched', () => {
    updateConfig({ watch: { enabled: true } });
    setExhibitWatch('quiet', false);
    const cfg = readWatchConfig();
    expect(isWatched(cfg, 'quiet')).toBe(false);
    expect(isWatched(cfg, 'page')).toBe(true);
  });

  it('only plans wakes for watched exhibits', () => {
    const threads = ['a', 'b'].map((id) => ({
      id: `t-${id}`, status: 'open', anchor: { kind: 'exhibit' }, createdAt: T(0), updatedAt: T(0),
      exhibit: { id, name: id, store: 'home' },
      messages: [{ id: `m-${id}`, at: T(0), body: 'x', author: chase }, { id: `m2-${id}`, at: T(5), body: 'y', author: chase }],
    }));
    const ledger = Object.fromEntries(threads.map((t) => [`m-${t.exhibit.id}`, { to: 'codex', session: `s-${t.exhibit.id}`, repo: tmpdir(), at: T(1), until: T(2) }]));
    const plans = planWakes({ threads: threads as never, ledger, presence: [], repos: {}, resume: { codex: ['codex', '{session}'] }, now: Date.parse(T(30)), watched: (id) => id === 'b' });
    expect(plans.map((p) => p.exhibit)).toEqual(['b']);
  });
});

describe('viewer', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let proj: string;
  beforeEach(async () => {
    home = await tempHome();
    proj = realpathSync(await mkdtemp(join(tmpdir(), 'arteffect-proj-')));
  });
  afterEach(async () => {
    await home.cleanup();
    await rm(proj, { recursive: true, force: true });
  });

  it('shows who is on an exhibit, reconnects the last one and toggles watching', async () => {
    const ws = await Workspace.open({ repoPath: proj });
    const id = (await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' }, provenance: { agent: 'claude-code' } })).manifest.id;
    await noteRepo(id, ws.repoPath);
    await addComment(ws, id, { body: 'first', author: chase });
    await claimFeedback(ws, { agent: 'claude-code', session: 'sess-42' });
    await addComment(ws, id, { body: 'Make it blue', author: chase });
    // "Opens a terminal" with a harmless command, so the test runs anywhere.
    updateConfig({ reconnect: { terminal: ['true', '{command}'] } });
    const viewer = await startViewer(ws, { port: 0, watch: false });
    const post = (p: string, body: unknown) => fetch(`${viewer.url}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
    try {
      let r = await (await fetch(`${viewer.url}/api/exhibits/${id}/agents`)).json();
      expect(r.agents).toEqual([]);
      expect(r.last).toMatchObject({ agent: 'claude-code', name: 'Claude Code', session: 'sess-42', canReconnect: true });
      expect(r.waiting).toBe(1);
      expect(r.watching).toBe(false);

      const rc = await (await post(`/api/exhibits/${id}/reconnect`, {})).json();
      expect(rc.ok).toBe(true);
      expect(rc.command).toMatch(/^cd .+ && claude --resume sess-42 'A comment is waiting on arteffect exhibit /);

      expect((await (await post(`/api/exhibits/${id}/watch`, { on: true })).json()).watching).toBe(true);
      const as = await (await post('/api/agent-settings', { wakeVisible: true })).json();
      expect(as.wakeVisible).toBe(true);
      expect((await post('/api/agent-settings', { terminal: 'not-a-terminal' })).status).toBe(400);
      expect((await (await post('/api/agent-settings', { terminal: 'kitty' })).json()).terminal).toBe('kitty');
      updateConfig({ reconnect: { terminal: ['true', '{command}'] } });
      expect(isWatched(readWatchConfig(), id)).toBe(true);

      const stop = announceWaiter(home.dir, { agent: 'claude-code', session: 'sess-42', repo: proj });
      const p = announce(home.dir, { agent: () => 'claude-code', repo: proj });
      r = await (await fetch(`${viewer.url}/api/exhibits/${id}/agents`)).json();
      expect(r.agents).toEqual([expect.objectContaining({ name: 'Claude Code', state: 'listening' })]);
      expect(r.last).toBeUndefined();
      p.stop();
      stop();
      expect(liveWaiters(home.dir)).toEqual([]);
      // Nothing to reconnect is refused rather than guessed.
      const other = (await ws.create({ name: 'Other', type: 'html', files: { 'index.html': 'x' } })).manifest.id;
      expect((await post(`/api/exhibits/${other}/reconnect`, {})).status).toBe(409);
    } finally {
      await viewer.close();
    }
  });
});

describe('terminal setting', () => {
  it('opens each terminal app in the login shell, staying open afterwards', () => {
    const z = '/bin/zsh';
    const run = [z, '-lc', 'cd /p && claude; exec /bin/zsh -l'];
    expect(terminalArgv('cd /p && claude', 'darwin', 'Ghostty', z)).toEqual(['open', '-na', 'Ghostty', '--args', '-e', ...run]);
    expect(terminalArgv('cd /p && claude', 'darwin', 'wezterm', z)).toEqual(['open', '-na', 'WezTerm', '--args', 'start', '--', ...run]);
    expect(terminalArgv('cd /p && claude', 'darwin', 'kitty', z)).toEqual(['open', '-na', 'kitty', '--args', ...run]);
    expect(terminalArgv('cd /p && claude', 'darwin', 'alacritty', z)).toEqual(['open', '-na', 'Alacritty', '--args', '-e', ...run]);
    expect(terminalArgv('cd /p && claude', 'darwin', 'iTerm2', z)![0]).toBe('osascript');
    expect(terminalArgv('cd /p && claude', 'darwin', 'nonsense', z)!.join(' ')).toContain('"Terminal"');
    expect(terminalArgv('cd /p && claude', 'linux', 'ghostty', z)).toEqual(['ghostty', '-e', ...run]);
    expect(terminalId('iTerm2')).toBe('iterm');
    expect(terminalId('Warp')).toBeUndefined();
  });

  it('lists Terminal first on macOS and the system default first on Linux', () => {
    expect(installedTerminals('darwin', '/nowhere')[0]).toEqual({ id: 'terminal', name: 'Terminal' });
    expect(installedTerminals('linux')[0]).toEqual({ id: 'default', name: 'System default' });
    expect(installedTerminals('win32')).toEqual([]);
  });

  it('saves the terminal and the visible-wake switch', async () => {
    const home = await tempHome();
    try {
      setTerminal('Ghostty');
      expect(reconnectConfig().terminal).toBe('ghostty');
      setTerminal(undefined);
      expect(readConfig().reconnect).toBeUndefined();
      expect(readWatchConfig().visible).toBeUndefined();
      setWakeVisible(true);
      expect(readWatchConfig().visible).toBe(true);
      setWakeVisible(false);
      expect(readWatchConfig().visible).toBeUndefined();
    } finally {
      await home.cleanup();
    }
  });

  it('plans a visible wake in the chosen terminal, and keeps agents without one in the background', () => {
    const mk = (agent: string, id: string) => ({
      thread: {
        id: `t-${id}`, status: 'open', anchor: { kind: 'exhibit' }, createdAt: T(0), updatedAt: T(0),
        exhibit: { id, name: id, store: 'home' },
        messages: [{ id: `m-${id}`, at: T(0), body: 'x', author: chase }, { id: `m2-${id}`, at: T(5), body: 'y', author: chase }],
      },
      rec: [`m-${id}`, { to: agent, session: `s-${id}`, repo: '/proj', at: T(1), until: T(2) }] as const,
    });
    const a = mk('claude-code', 'a'), b = mk('opencode', 'b');
    const plans = planWakes({
      threads: [a.thread, b.thread] as never,
      ledger: Object.fromEntries([a.rec, b.rec]),
      presence: [], repos: {}, now: Date.parse(T(30)),
      resume: { 'claude-code': ['claude', '--resume', '{session}', '-p', '{prompt}'], opencode: ['opencode', 'run', '-s', '{session}', '{prompt}'] },
      visible: { terminal: 'ghostty', platform: 'darwin' },
    });
    const pa = plans.find((p) => p.exhibit === 'a')!, pb = plans.find((p) => p.exhibit === 'b')!;
    expect(pa.visible).toBe(true);
    expect(pa.argv.slice(0, 5)).toEqual(['open', '-na', 'Ghostty', '--args', '-e']);
    expect(pa.argv.at(-1)).toMatch(/^cd \/proj && claude --resume s-a 'New feedback on arteffect exhibit a/);
    expect(pb.visible).toBeUndefined();
    expect(pb.argv[0]).toBe('opencode');
  });
});
