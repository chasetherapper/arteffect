import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { addComment } from '../src/comments.js';
import { claimFeedback, noteRepo } from '../src/delivery.js';
import { readConfig, updateConfig } from '../src/config.js';
import { announce, announceWaiter, liveWaiters, type Presence } from '../src/presence.js';
import { availableTerminal, claudeProjectDirs, claudeSessionsMentioning, freshPrompt, installedTerminals, isScratchFolder, launchSpec, launchTitle, reconnect, reconnectArgv, reconnectSpec, specLine, reconnectConfig, reconnectPrompt, setTerminal, shellLine, summarizeAgents, terminalArgv, terminalId } from '../src/reconnect.js';
import { isWatched, planWakes, readWatchConfig, setExhibitWatch, setWakeVisible, watchActive } from '../src/watch.js';
import { startViewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

// Only the apps created in the test home should affect terminal discovery.
vi.mock(import('node:fs'), async (original) => {
  const fs = await original();
  return { ...fs, existsSync: (path) => !String(path).startsWith('/Applications/') && fs.existsSync(path) };
});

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
    // The save at T(20) has no session; the hand-over at T(10) does, and that is what Reconnect resumes.
    expect(s.last).toMatchObject({ agent: 'codex', name: 'Codex', state: 'last', at: T(10), session: 'thread-1', canReconnect: true });
  });

  it('prefers a session from the agent log that worked on the exhibit, resumed from the folder it ran in', () => {
    const s = summarizeAgents({
      ...base,
      deliveries: [{ to: 'claude-code', session: 'old', repo: '/tmp/elsewhere', at: T(1) }],
      sessions: [{ agent: 'claude-code', session: 'abc-1', cwd: folder, at: T(9) }],
    });
    expect(s.last).toMatchObject({ session: 'abc-1', canReconnect: true, at: T(9) });
  });

  it('never offers a session the agent no longer has; offers a fresh one in the exhibit folder', () => {
    const s = summarizeAgents({
      ...base,
      deliveries: [{ to: 'claude-code', session: 'stale', repo: '/private/tmp/claude-5/bracket', at: T(1) }],
      resumable: () => false,
      freshFolder: folder,
    });
    expect(s.last).toMatchObject({ canReconnect: false, why: 'gone', canStartFresh: true });
    expect(s.last).not.toHaveProperty('session');
  });

  it('does not guess a session for a saver with none recorded, and knows which agents can start fresh', () => {
    const saver = summarizeAgents({ ...base, history: [{ agent: 'claude-code', date: T(1) }], freshFolder: folder }).last;
    expect(saver).toMatchObject({ canReconnect: false, why: 'none', canStartFresh: true });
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
    expect(reconnectArgv({ agent: 'claude-code' }, '')).toBeUndefined();
    const fp = freshPrompt('page', 0, 'arteffect');
    expect(reconnectArgv({ agent: 'claude-code' }, fp, undefined, true)).toEqual(['claude', fp]);
    expect(reconnectArgv({ agent: 'codex' }, fp, undefined, true)).toEqual(['codex', fp]);
    expect(reconnectArgv({ agent: 'opencode' }, fp, undefined, true)).toEqual(['opencode', '--prompt=' + fp]);
    expect(reconnectArgv({ agent: 'opencode' }, '', undefined, true)).toEqual(['opencode']);
    expect(reconnectArgv({ agent: 'cursor', session: 'x' }, '')).toBeUndefined();
  });

  it('quotes the line and builds a terminal command per platform', () => {
    const line = shellLine(['claude', '--resume', 'abc', "Run it's check"], "/Users/me/My Project");
    expect(line).toBe(`cd '/Users/me/My Project' && claude --resume abc 'Run it'\\''s check'`);
    const mac = terminalArgv('cd /x && echo "hi"', 'darwin')!;
    expect(mac[0]).toBe('osascript');
    expect(mac).toContain('do script "cd /x && echo \\"hi\\""');
    expect(terminalArgv('ls', 'darwin', 'iTerm')!.join(' ')).toContain('iTerm');
    expect(terminalArgv('ls', 'win32')).toBeUndefined();
    expect(terminalArgv('ls', 'win32', ['wt', 'sh', '-c', '{command}'])).toEqual(['wt', 'sh', '-c', 'ls']);
  });

  it('opens the terminal through the launcher, and hands back the command', async () => {
    const home = await tempHome();
    try {
      const seen: string[][] = [];
      const folder = realpathSync(tmpdir());
      const r = await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'darwin', launcher: async (a) => (seen.push(a), { ok: true }) });
      expect(r).toEqual({ ok: true, command: `cd ${folder} && claude --resume abc`, spec: { cwd: folder, argv: ['claude', '--resume', 'abc'], title: 'Claude Code', agent: 'claude-code' } });
      expect(seen[0][0]).toBe('osascript');
      const r2 = await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'win32' });
      expect(r2.ok).toBe(false);
      expect(r2.command).toContain('claude --resume abc');
    } finally {
      await home.cleanup();
    }
  });

  it('falls back to the default terminal when the chosen one is not installed', async () => {
    const home = await tempHome();
    try {
      setTerminal('Ghostty');
      const folder = realpathSync(tmpdir());
      // Not installed: straight to Terminal, and says so.
      const seen: string[][] = [];
      const r = await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'darwin', installed: () => false, launcher: async (a) => (seen.push(a), { ok: true }) });
      expect(r.ok).toBe(true);
      expect(r.note).toMatch(/^Ghostty isn’t installed, so it opened in Terminal/);
      expect(seen).toHaveLength(1);
      expect(seen[0][0]).toBe('osascript');
      // Looks installed, but macOS can't find it: one retry in Terminal.
      const seen2: string[][] = [];
      const r2 = await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', {
        platform: 'darwin', installed: () => true,
        launcher: async (a) => (seen2.push(a), a[0] === 'open' ? { ok: false, error: "Unable to find application named 'Ghostty'" } : { ok: true }),
      });
      expect(r2.ok).toBe(true);
      expect(r2.note).toContain('Ghostty');
      expect(seen2.map((a) => a[0])).toEqual(['open', 'osascript']);
      // Nothing opens: a clear error, with the command to copy.
      const r3 = await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'darwin', installed: () => true, launcher: async () => ({ ok: false, error: "Unable to find application named 'Ghostty'" }) });
      expect(r3.ok).toBe(false);
      expect(r3.error).toBe('Couldn’t open Ghostty: it isn’t installed. Copy the command, or pick a terminal in Settings › Agents');
      expect(r3.command).toContain('claude --resume abc');
      // Other failures don't retry.
      const seen4: string[][] = [];
      const r4 = await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'darwin', installed: () => true, launcher: async (a) => (seen4.push(a), { ok: false, error: 'boom' }) });
      expect(seen4).toHaveLength(1);
      expect(r4.error).toBe('Couldn’t open Ghostty (boom). Copy the command, or pick a terminal in Settings › Agents');
    } finally {
      await home.cleanup();
    }
  });

  it('opens a Mac terminal app by its path when it is installed', async () => {
    const home = await mkdtemp(join(tmpdir(), 'ae-apps-'));
    try {
      mkdirSync(join(home, 'Applications', 'Ghostty.app'), { recursive: true });
      const argv = terminalArgv('ls', 'darwin', 'ghostty', '/bin/zsh', undefined, home)!;
      expect(argv.slice(0, 3)).toEqual(['open', '-na', join(home, 'Applications', 'Ghostty.app')]);
      expect(availableTerminal('ghostty', 'darwin', home)).toBe('ghostty');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it('keeps only a configured terminal that is installed', () => {
    expect(availableTerminal('ghostty', 'darwin', '/nowhere')).toBeUndefined();
    expect(availableTerminal('terminal', 'darwin', '/nowhere')).toBe('terminal');
    expect(availableTerminal(['wt', '{command}'], 'darwin', '/nowhere')).toEqual(['wt', '{command}']);
    expect(availableTerminal(undefined, 'darwin')).toBeUndefined();
    const sys = (bins: string[]) => ({ onPath: (b: string) => bins.includes(b), env: {} });
    expect(availableTerminal('ghostty', 'linux', '/x', sys(['ghostty']))).toBe('ghostty');
    expect(availableTerminal('ghostty', 'linux', '/x', sys(['konsole']))).toBeUndefined();
  });
});

describe('in the app (D38)', () => {
  it('is a terminal choice, and a window opens it only when asked from the workbench', async () => {
    const home = await tempHome();
    try {
      expect(terminalId('app')).toBe('app');
      setTerminal('app');
      expect(reconnectConfig().terminal).toBe('app');
      // Anywhere but the workbench, the system default.
      expect(terminalArgv('ls', 'darwin', 'app')).toEqual(terminalArgv('ls', 'darwin'));
      const folder = realpathSync(tmpdir());
      const seen: string[][] = [];
      const launcher = async (a: string[]) => (seen.push(a), { ok: true });
      const r = await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'darwin', launcher, inApp: true });
      expect(r).toMatchObject({ ok: true, inApp: true, command: `cd ${folder} && claude --resume abc` });
      expect(seen).toEqual([]);
      const r2 = await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'darwin', launcher });
      expect(r2.inApp).toBeUndefined();
      expect(seen[0][0]).toBe('osascript');
      // Another terminal picked: the workbench asking doesn't matter.
      setTerminal('iterm');
      seen.length = 0;
      expect((await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'darwin', launcher, inApp: true })).inApp).toBeUndefined();
      expect(seen.length).toBe(1);
      // Nothing picked (D39): the workbench opens it when it asks; anywhere else, a window.
      setTerminal(undefined);
      seen.length = 0;
      expect((await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'darwin', launcher, inApp: true })).inApp).toBe(true);
      expect(seen).toEqual([]);
      expect((await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'darwin', launcher })).inApp).toBeUndefined();
      expect(seen.length).toBe(1);
      // The system default picked on purpose: always a window.
      expect(terminalId('default')).toBe('default');
      setTerminal('default');
      expect(reconnectConfig().terminal).toBe('default');
      seen.length = 0;
      expect((await reconnect({ agent: 'claude-code', session: 'abc', folder }, '', { platform: 'darwin', launcher, inApp: true })).inApp).toBeUndefined();
      expect(seen[0][0]).toBe('osascript');
      const sys = { onPath: (bin: string) => bin === 'xdg-terminal-exec', env: {} };
      expect(terminalArgv('ls', 'linux', 'default', '/bin/sh', sys)).toEqual(terminalArgv('ls', 'linux', undefined, '/bin/sh', sys));
    } finally {
      await home.cleanup();
    }
  });
});

describe('launch specs', () => {
  it('builds argv, cwd and title from the resume command', () => {
    const p = reconnectPrompt('page', 1, 'arteffect');
    const spec = reconnectSpec({ agent: 'claude-code', session: 'abc', folder: '/work/proj' }, p, { exhibit: 'page' })!;
    expect(spec).toEqual({ cwd: '/work/proj', argv: ['claude', '--resume', 'abc', p], title: 'Claude Code · page', exhibit: 'page', agent: 'claude-code' });
    expect(spec.host).toBeUndefined();
    expect(reconnectSpec({ agent: 'codex' }, freshPrompt('page', 0, 'arteffect'), { fresh: true, exhibit: 'page' })).toBeUndefined();
    expect(reconnectSpec({ agent: 'claude-code', folder: '/w' }, '')).toBeUndefined();
    const fresh = reconnectSpec({ agent: 'codex', folder: '/w' }, 'go', { fresh: true })!;
    expect(fresh.argv).toEqual(['codex', 'go']);
    expect(fresh.title).toBe('Codex');
    expect(fresh.exhibit).toBeUndefined();
  });

  it('titles "<agent> · <exhibit>" only when both are known', () => {
    expect(launchTitle('/w/proj', 'claude-code', 'page')).toBe('Claude Code · page');
    expect(launchTitle('/w/proj', 'claude-code')).toBe('Claude Code');
    expect(launchTitle('/w/proj', undefined, 'page')).toBe('page');
    expect(launchTitle('/w/proj')).toBe('proj');
    expect(launchSpec(['x'], '/w/proj', { agent: 'codex', exhibit: 'e1' }).title).toBe('Codex · e1');
  });

  it('derives the same shell line as before, and it round-trips awkward args through sh', async () => {
    const argv = ['claude', '--resume', 'abc', "Run it's check", 'two  spaces', 'say "hi"', '$HOME and `pwd` and $(id)', 'back\\slash', '', 'tab\there', 'new\nline'];
    const spec = launchSpec(argv, "/Users/me/My Project");
    expect(specLine(spec)).toBe(shellLine(argv, "/Users/me/My Project"));
    expect(specLine(launchSpec(['claude', '--resume', 'abc', "Run it's check"], '/Users/me/My Project'))).toBe(`cd '/Users/me/My Project' && claude --resume abc 'Run it'\\''s check'`);

    const base = await mkdtemp(join(tmpdir(), 'ae-spec-'));
    try {
      const dir = join(base, "it's a $dir");
      mkdirSync(dir);
      const out = execFileSync('/bin/sh', ['-c', specLine(launchSpec(['sh', '-c', 'pwd; printf "%s\\0" "$@"', 'sh', ...argv], dir))], { encoding: 'utf8' });
      const [cwd, ...rest] = out.split('\n');
      expect(cwd).toBe(realpathSync(dir));
      expect(rest.join('\n').split('\0').slice(0, -1)).toEqual(argv);
    } finally {
      await rm(base, { recursive: true, force: true });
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
    delete process.env.CLAUDE_CONFIG_DIR;
    await home.cleanup();
    await rm(proj, { recursive: true, force: true });
  });

  it('finds the Claude Code session that worked on the exhibit, and offers a fresh one when the recorded session is gone', async () => {
    process.env.CLAUDE_CONFIG_DIR = join(home.dir, 'claude');
    // A real project (a git repo), so a new session may start there even though tests live in a temp folder.
    execFileSync('git', ['init', '--quiet', proj]);
    const ws = await Workspace.open({ repoPath: proj });
    const id = (await ws.create({ name: 'Mounting bracket', type: 'html', files: { 'index.html': 'x' }, provenance: { agent: 'claude-code' } })).manifest.id;
    await noteRepo(id, ws.repoPath);
    // A comment once taken by a session in a temp folder that Claude Code no longer has.
    await addComment(ws, id, { body: 'first', author: chase });
    await claimFeedback(ws, { agent: 'claude-code', session: 'stale-1' });
    updateConfig({ reconnect: { terminal: ['true', '{command}'] } });
    const viewer = await startViewer(ws, { port: 0, watch: false });
    const post = (p: string, body: unknown) => fetch(`${viewer.url}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
    try {
      let r = await (await fetch(`${viewer.url}/api/exhibits/${id}/agents`)).json();
      expect(r.last).toMatchObject({ canReconnect: false, why: 'gone', canStartFresh: true });
      expect((await post(`/api/exhibits/${id}/reconnect`, {})).status).toBe(409);
      const fresh = await (await post(`/api/exhibits/${id}/reconnect`, { fresh: true })).json();
      expect(fresh.ok).toBe(true);
      expect(fresh.command).toContain(`claude 'Pick up work on arteffect exhibit ${id}.`);

      // A Claude Code session in the project folder whose log mentions the exhibit.
      const dir = claudeProjectDirs(proj)[0];
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'f00d-1.jsonl'), JSON.stringify({ cwd: proj, message: `arteffect show ${id}` }) + '\n');
      writeFileSync(join(dir, 'other-2.jsonl'), JSON.stringify({ cwd: proj, message: 'unrelated' }) + '\n');
      expect(claudeSessionsMentioning(proj, id, { ttlMs: 0 }).map((x) => x.session)).toEqual(['f00d-1']);
      claudeSessionsMentioning(proj, id, { ttlMs: 0 });
      r = await (await fetch(`${viewer.url}/api/exhibits/${id}/agents`)).json();
      expect(r.last).toMatchObject({ session: 'f00d-1', canReconnect: true });
    } finally {
      await viewer.close();
    }
  });

  it('shows who is on an exhibit, reconnects the last one and toggles watching', async () => {
    const ws = await Workspace.open({ repoPath: proj });
    const id = (await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' }, provenance: { agent: 'claude-code' } })).manifest.id;
    await noteRepo(id, ws.repoPath);
    await addComment(ws, id, { body: 'first', author: chase });
    // The session ran on this profile; its hook inherits the variable.
    process.env.CLAUDE_CONFIG_DIR = join(home.dir, 'claude');
    await claimFeedback(ws, { agent: 'claude-code', session: 'sess-42' });
    await addComment(ws, id, { body: 'Make it blue', author: chase });
    // Claude Code still has that session, in the folder it ran in.
    const dir = claudeProjectDirs(proj)[0];
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'sess-42.jsonl'), '{}\n');
    // "Opens a terminal" with a harmless command, so the test runs anywhere.
    updateConfig({ reconnect: { terminal: ['true', '{command}'] } });
    const viewer = await startViewer(ws, { port: 0, watch: false });
    const post = (p: string, body: unknown) => fetch(`${viewer.url}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
    try {
      let r = await (await fetch(`${viewer.url}/api/exhibits/${id}/agents`)).json();
      expect(r.agents).toEqual([]);
      expect(r.last).toMatchObject({ agent: 'claude-code', name: 'Claude Code', session: 'sess-42', canReconnect: true, folderName: proj.split('/').pop() });
      expect(r.waiting).toBe(1);
      expect(r.watching).toBe(false);

      const rc = await (await post(`/api/exhibits/${id}/reconnect`, {})).json();
      expect(rc.ok).toBe(true);
      expect(rc.command).toMatch(/^cd .+ && CLAUDE_CONFIG_DIR=\S+ claude --resume sess-42 'A comment is waiting on arteffect exhibit /);
      expect(rc.spec).toMatchObject({ argv: ['claude', '--resume', 'sess-42', expect.stringContaining('A comment is waiting')], title: `Claude Code · ${id}`, exhibit: id, agent: 'claude-code', env: { CLAUDE_CONFIG_DIR: expect.any(String) } });
      expect(shellLine(rc.spec.argv, rc.spec.cwd, rc.spec.env)).toBe(rc.command);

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
      expect(r.agents[0].place.pane).toBeUndefined();
      // The workbench says this process runs in its pane 7 (D41): the session is shown there.
      expect((await post('/api/workbench/panes', { panes: 'x' })).status).toBe(400);
      expect((await post('/api/workbench/panes', { panes: [{ pane: 3, title: 'fish', pids: [] }, { pane: 7, title: 'claude', pids: [1, process.pid] }] })).status).toBe(200);
      r = await (await fetch(`${viewer.url}/api/exhibits/${id}/agents`)).json();
      expect(r.agents[0].place).toMatchObject({ pane: 7, paneTitle: 'claude' });
      // The owner picker knows Claude Code runs in the app, where comments go first (D43).
      expect(r.mentionable.find((m: { key: string }) => m.key === 'claude-code')).toMatchObject({ live: true, inApp: true });
      expect(r.mentionable.find((m: { key: string }) => m.key === 'codex').inApp).toBeUndefined();
      await post('/api/workbench/panes', { panes: [] });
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

describe('scratch folders', () => {
  it('treats temp and scratchpad folders as no place to start new work, unless they are a git repo', async () => {
    expect(isScratchFolder('/private/tmp/claude-501/-Users-me-mess/abc/scratchpad/bracket', '/var/folders/x')).toBe(true);
    expect(isScratchFolder('/var/folders/ab/T/x', '/nowhere')).toBe(true);
    expect(isScratchFolder('/Users/me/Coding/mess', '/var/folders/x')).toBe(false);
    expect(isScratchFolder('/tmpfiles/x', '/nowhere')).toBe(false);
    const repo = await mkdtemp(join(tmpdir(), 'arteffect-git-'));
    expect(isScratchFolder(repo)).toBe(true);
    mkdirSync(join(repo, '.git'));
    expect(isScratchFolder(repo)).toBe(false);
    await rm(repo, { recursive: true, force: true });
  });
});

describe('terminal setting', () => {
  it('finds the Linux system default without assuming a distro', () => {
    const sys = (bins: string[], env: NodeJS.ProcessEnv = {}) => ({ onPath: (b: string) => bins.includes(b), env });
    const sh = '/bin/sh';
    const run = [sh, '-lc', 'ls; exec /bin/sh -l'];
    // freedesktop's launcher wins: it already knows the person's choice
    expect(terminalArgv('ls', 'linux', undefined, sh, sys(['xdg-terminal-exec', 'x-terminal-emulator', 'kitty'], { TERMINAL: 'foot' }))).toEqual(['xdg-terminal-exec', ...run]);
    // then $TERMINAL, with its own flags when we know it, -e when we don't
    expect(terminalArgv('ls', 'linux', undefined, sh, sys(['x-terminal-emulator'], { TERMINAL: 'foot' }))).toEqual(['foot', ...run]);
    expect(terminalArgv('ls', 'linux', undefined, sh, sys([], { TERMINAL: '/usr/bin/gnome-terminal' }))).toEqual(['/usr/bin/gnome-terminal', '--', ...run]);
    expect(terminalArgv('ls', 'linux', undefined, sh, sys([], { TERMINAL: 'st' }))).toEqual(['st', '-e', ...run]);
    // then Debian's alternative, then whatever known terminal is installed
    expect(terminalArgv('ls', 'linux', undefined, sh, sys(['x-terminal-emulator', 'kitty']))).toEqual(['x-terminal-emulator', '-e', ...run]);
    expect(terminalArgv('ls', 'linux', undefined, sh, sys(['konsole', 'ghostty']))).toEqual(['ghostty', '-e', ...run]);
    // nothing at all: no argv, so the viewer offers Copy command
    expect(terminalArgv('ls', 'linux', undefined, sh, sys([]))).toBeUndefined();
  });

  it('names what the Linux system default resolves to in Settings', () => {
    const sys = (bins: string[], env: NodeJS.ProcessEnv = {}) => ({ onPath: (b: string) => bins.includes(b), env });
    expect(installedTerminals('linux', '/home/x', sys(['ghostty', 'konsole'], { TERMINAL: 'ghostty' }))).toEqual([
      { id: 'default', name: 'System default (Ghostty)' }, { id: 'ghostty', name: 'Ghostty' }, { id: 'konsole', name: 'Konsole' },
    ]);
    expect(installedTerminals('linux', '/home/x', sys([]))).toEqual([]);
  });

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
    expect(terminalArgv('cd /p && claude', 'linux', 'konsole', z)).toEqual(['konsole', '-e', ...run]);
    expect(terminalArgv('cd /p && claude', 'linux', 'GNOME Terminal', z)).toEqual(['gnome-terminal', '--', ...run]);
    expect(terminalArgv('cd /p && claude', 'linux', 'foot', z)).toEqual(['foot', ...run]);
    expect(terminalId('iTerm2')).toBe('iterm');
    expect(terminalId('Warp')).toBeUndefined();
  });

  it('lists Terminal first on macOS and the system default first on Linux', () => {
    expect(installedTerminals('darwin', '/nowhere')[0]).toEqual({ id: 'terminal', name: 'Terminal' });
    expect(installedTerminals('linux', '/nowhere', { onPath: (b) => b === 'kitty', env: {} })[0]).toEqual({ id: 'default', name: 'System default (kitty)' });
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
    expect(pa.spec).toMatchObject({ cwd: '/proj', title: 'Claude Code · a', exhibit: 'a', agent: 'claude-code' });
    expect(pa.spec!.argv.slice(0, 3)).toEqual(['claude', '--resume', 's-a']);
    expect(pa.argv.at(-1)).toContain(shellLine(pa.spec!.argv, '/proj'));
    expect(pb.visible).toBeUndefined();
    expect(pb.spec).toBeUndefined();
    expect(pb.argv[0]).toBe('opencode');
  });
});
