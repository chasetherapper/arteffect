import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { addComment, listFeedback } from '../src/comments.js';
import { claimFeedback, deliveries, exhibitRepos, noteRepo } from '../src/delivery.js';
import { claudeProfileDirs, expectedProfile, heldForProfile, profileEnv, profileLabel, profileMismatch, profileOf, readProfileRules, setProfileRule } from '../src/profiles.js';
import { readConfig, updateConfig } from '../src/config.js';
import { heldText } from '../src/hooks.js';
import { startViewer } from '../src/viewer/server.js';
import { claudeSessionExists, claudeSessionsMentioning, reconnect, shellLine, summarizeAgents } from '../src/reconnect.js';
import { DEFAULT_RESUME, planWakes, runWake } from '../src/watch.js';
import { tempHome } from './helpers.js';

const chase = { kind: 'person' as const, name: 'chase' };
const H = '/Users/me';

describe('agent profiles', () => {
  it('reads a session profile from its environment, else the agent default', () => {
    expect(profileOf('claude-code', { CLAUDE_CONFIG_DIR: '/Users/me/.claude-acme' }, H)).toBe('/Users/me/.claude-acme');
    expect(profileOf('claude-code', { CLAUDE_CONFIG_DIR: '~/.claude-acme' }, H)).toBe('/Users/me/.claude-acme');
    expect(profileOf('claude-code', {}, H)).toBe('/Users/me/.claude');
    expect(profileOf('Codex CLI', { CODEX_HOME: '/Users/me/.codex-acme' }, H)).toBe('/Users/me/.codex-acme');
    expect(profileOf('opencode', { CLAUDE_CONFIG_DIR: '/x' }, H)).toBeUndefined();
    expect(profileOf(undefined, {}, H)).toBeUndefined();
  });

  it('names profiles for people, leaving the default unnamed', () => {
    expect(profileLabel('claude-code', '/Users/me/.claude-acme', H)).toBe('acme');
    expect(profileLabel('codex', '/Users/me/.codex_northwind', H)).toBe('northwind');
    expect(profileLabel('claude-code', '/Users/me/.claude', H)).toBeUndefined();
    expect(profileLabel('claude-code', '/Volumes/work/claude', H)).toBe('claude');
  });

  it('sets the variable only when it changes something', () => {
    expect(profileEnv('claude-code', '/Users/me/.claude-acme', {}, H)).toEqual({ CLAUDE_CONFIG_DIR: '/Users/me/.claude-acme' });
    expect(profileEnv('claude-code', '/Users/me/.claude', {}, H)).toEqual({});
    // A viewer started from another profile must still resume a default-profile session on the default.
    expect(profileEnv('claude-code', '/Users/me/.claude', { CLAUDE_CONFIG_DIR: '/Users/me/.claude-p' }, H)).toEqual({ CLAUDE_CONFIG_DIR: '/Users/me/.claude' });
    expect(profileEnv('cursor', '/x', {}, H)).toEqual({});
    expect(profileEnv('claude-code', undefined, {}, H)).toEqual({});
  });

  it('finds every Claude Code profile folder', () => {
    const home = mkdtempSync(join(tmpdir(), 'arteffect-h-'));
    try {
      mkdirSync(join(home, '.claude-acme', 'projects'), { recursive: true });
      mkdirSync(join(home, '.claude-empty'));
      writeFileSync(join(home, '.claude-backup.json'), '{}');
      expect(claudeProfileDirs(home, {}).sort()).toEqual([join(home, '.claude'), join(home, '.claude-acme')]);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('puts the profile in the terminal line', () => {
    expect(shellLine(['claude', '--resume', 'abc'], '/w', { CLAUDE_CONFIG_DIR: '/Users/me/My Profiles/acme' })).toBe(`cd /w && CLAUDE_CONFIG_DIR='/Users/me/My Profiles/acme' claude --resume abc`);
  });

  it('shows and keeps apart sessions on different profiles', () => {
    const folder = tmpdir();
    const t = new Date().toISOString();
    const s = summarizeAgents({
      presence: [
        { pid: 1, agent: 'claude-code', repo: folder, profile: join(homedir(), '.claude-acme'), startedAt: t, seenAt: t },
        { pid: 2, agent: 'claude-code', repo: folder, profile: join(homedir(), '.claude'), startedAt: t, seenAt: t },
      ],
      waiters: [],
      folders: [folder],
      deliveries: [],
      history: [],
    });
    expect(s.agents).toHaveLength(2);
    expect(s.agents.map((a) => a.profileName ?? null).sort()).toEqual(['acme', null]);
  });

  it('finds a session in another profile and resumes it there', async () => {
    const home = await tempHome();
    const prof = await mkdtemp(join(tmpdir(), 'claude-acme-'));
    const folder = join(home.dir, 'linked-project');
    try {
      const project = join(home.dir, 'project');
      mkdirSync(project);
      await symlink(project, folder, 'dir');
      const dir = join(prof, 'projects', folder.replace(/[^A-Za-z0-9]/g, '-'));
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'sess-1.jsonl'), '{"exhibit":"page-abc123"}\n');
      expect(claudeSessionExists(folder, 'sess-1')).toBe(false);
      expect(claudeSessionExists(folder, 'sess-1', prof)).toBe(true);
      const found = claudeSessionsMentioning(folder, 'page-abc123', { profiles: [join(homedir(), '.claude'), prof], ttlMs: 0 });
      expect(found).toEqual([expect.objectContaining({ session: 'sess-1', profile: prof })]);
      const s = summarizeAgents({ presence: [], waiters: [], folders: [folder], deliveries: [], history: [], sessions: found, resumable: (_a, ses, cwd, p) => claudeSessionExists(cwd, ses, p) });
      expect(s.last).toMatchObject({ canReconnect: true, profile: prof });
      const r = await reconnect(s.last!, '', { platform: 'win32' });
      expect(r.command).toBe(`cd ${folder} && CLAUDE_CONFIG_DIR=${prof} claude --resume sess-1`);
    } finally {
      await home.cleanup();
      await rm(prof, { recursive: true, force: true });
    }
  });

  describe('waking', () => {
    let home: Awaited<ReturnType<typeof tempHome>>;
    let ws: Workspace;
    let id: string;
    let proj: string;
    const prev = process.env.CLAUDE_CONFIG_DIR;
    beforeEach(async () => {
      home = await tempHome();
      proj = await mkdtemp(join(tmpdir(), 'arteffect-proj-'));
      ws = await Workspace.open({ repoPath: proj });
      id = (await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' } })).manifest.id;
      await noteRepo(id, ws.repoPath);
    });
    afterEach(async () => {
      if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = prev;
      await home.cleanup();
      await rm(proj, { recursive: true, force: true });
    });

    it('records the profile a session took comments under, and wakes it on that profile', async () => {
      await addComment(ws, id, { body: 'first', author: chase });
      // The hook runs inside the session, with its profile variable.
      process.env.CLAUDE_CONFIG_DIR = '/Users/me/.claude-acme';
      await claimFeedback(ws, { agent: 'claude-code', session: 'sess-acme1' });
      // The watcher runs with whatever the viewer was started with.
      process.env.CLAUDE_CONFIG_DIR = '/Users/me/.claude-personal';
      const rec = Object.values(await deliveries())[0];
      expect(rec.profile).toBe('/Users/me/.claude-acme');
      await addComment(ws, id, { body: 'second', author: chase });
      const [p] = planWakes({ threads: await listFeedback(ws, { status: 'all' }), ledger: await deliveries(), presence: [], repos: await exhibitRepos(), repoPath: ws.repoPath, resume: DEFAULT_RESUME, now: Date.now() + 60_000, cli: 'arteffect' });
      expect(p.env).toEqual({ CLAUDE_CONFIG_DIR: '/Users/me/.claude-acme' });
      const seen: (Record<string, string> | undefined)[] = [];
      await runWake(p, { run: async (_a, _c, env) => (seen.push(env), { ok: true }) });
      expect(seen).toEqual([{ CLAUDE_CONFIG_DIR: '/Users/me/.claude-acme' }]);

      const [v] = planWakes({ threads: await listFeedback(ws, { status: 'all' }), ledger: await deliveries(), presence: [], repos: await exhibitRepos(), repoPath: ws.repoPath, resume: DEFAULT_RESUME, now: Date.now() + 60_000, cli: 'arteffect', visible: { platform: 'darwin' } });
      expect(v.visible).toBe(true);
      expect(v.argv.join(' ')).toContain('CLAUDE_CONFIG_DIR=/Users/me/.claude-acme claude --resume sess-acme1');
    });
  });
});

describe('folder rules', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => (home = await tempHome()));
  afterEach(() => home.cleanup());

  it('picks the most specific folder, per agent', () => {
    updateConfig({ profiles: [
      { folder: '/w/clients', 'claude-code': '/p/.claude-clients' },
      { folder: '/w/clients/acme', 'claude-code': '/p/.claude-acme', codex: '/p/.codex-acme' },
      { folder: '', 'claude-code': '/x' },
    ] });
    expect(readProfileRules()).toHaveLength(2);
    expect(expectedProfile('claude-code', '/w/clients/acme/web')).toBe('/p/.claude-acme');
    expect(expectedProfile('claude-code', '/w/clients/other')).toBe('/p/.claude-clients');
    expect(expectedProfile('codex', '/w/clients/other')).toBeUndefined();
    expect(expectedProfile('claude-code', '/w/clientsX')).toBeUndefined();
    expect(expectedProfile('opencode', '/w/clients/acme')).toBeUndefined();
    expect(profileMismatch('claude-code', '/p/.claude', '/w/clients/acme/web')).toMatchObject({ expected: '/p/.claude-acme', rule: '/w/clients/acme' });
    expect(profileMismatch('claude-code', '/p/.claude-acme', '/w/clients/acme/web')).toBeUndefined();
    expect(profileMismatch('claude-code', '/p/.claude', '/elsewhere')).toBeUndefined();
  });

  it('adds and removes rules, keeping paths as typed', () => {
    setProfileRule('~/Clients/acme', 'claude-code', '~/.claude-acme');
    setProfileRule('~/Clients/acme', 'codex', '~/.codex-acme');
    expect(readConfig().profiles).toEqual([{ folder: '~/Clients/acme', 'claude-code': '~/.claude-acme', codex: '~/.codex-acme' }]);
    expect(readProfileRules()[0]).toEqual({ folder: join(homedir(), 'Clients/acme'), agents: { 'claude-code': join(homedir(), '.claude-acme'), codex: join(homedir(), '.codex-acme') } });
    setProfileRule('~/Clients/acme', 'claude-code', undefined);
    setProfileRule('~/Clients/acme', 'codex', undefined);
    expect(readConfig().profiles).toBeUndefined();
    expect(() => setProfileRule('~/x', 'cursor', '~/y')).toThrow();
  });

  it('holds comments from a session on the wrong profile, and says why once', async () => {
    const proj = await mkdtemp(join(tmpdir(), 'acme-web-'));
    const prev = process.env.CLAUDE_CONFIG_DIR;
    try {
      const ws = await Workspace.open({ repoPath: proj });
      const id = (await ws.create({ name: 'Page', type: 'html', files: { 'index.html': 'x' } })).manifest.id;
      await noteRepo(id, proj);
      await addComment(ws, id, { body: 'Make it blue', author: chase });
      updateConfig({ profiles: [{ folder: proj, 'claude-code': '/p/.claude-acme' }] });
      process.env.CLAUDE_CONFIG_DIR = '/p/.claude-personal';
      expect(heldForProfile('claude-code', '/p/.claude-personal', proj)).toBe(true);
      const h = await claimFeedback(ws, { agent: 'claude-code', session: 's-personal' });
      expect(h.count).toBe(0);
      expect(h.held).toMatchObject({ waiting: 1, expected: '/p/.claude-acme', actual: '/p/.claude-personal' });
      expect(heldText(h.held!)).toContain('CLAUDE_CONFIG_DIR=/p/.claude-acme claude');
      // Other agents aren't touched by a Claude Code rule.
      updateConfig({ profileMismatch: 'warn' });
      expect(heldForProfile('claude-code', '/p/.claude-personal', proj)).toBe(false);
      updateConfig({ profileMismatch: undefined });
      process.env.CLAUDE_CONFIG_DIR = '/p/.claude-acme';
      const ok = await claimFeedback(ws, { agent: 'claude-code', session: 's-acme' });
      expect(ok.count).toBe(1);
      expect(Object.values(await deliveries())[0].profile).toBe('/p/.claude-acme');
    } finally {
      if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = prev;
      await rm(proj, { recursive: true, force: true });
    }
  });

  it('never wakes a session on the wrong profile, and wakes old records on the folder profile', async () => {
    const proj = await mkdtemp(join(tmpdir(), 'acme-web-'));
    try {
      const ws = await Workspace.open({ repoPath: proj });
      const id = (await ws.create({ name: 'Page', type: 'html', files: { 'index.html': 'x' } })).manifest.id;
      await noteRepo(id, proj);
      const m = await addComment(ws, id, { body: 'second', author: chase });
      const at = new Date(Date.now() - 60_000).toISOString();
      const base = { threads: await listFeedback(ws, { status: 'all' }), presence: [], repos: await exhibitRepos(), repoPath: ws.repoPath, resume: DEFAULT_RESUME, now: Date.now() + 60_000, cli: 'arteffect' };
      const rules = [{ folder: proj, agents: { 'claude-code': '/p/.claude-acme' } }];
      // An earlier, settled delivery on that exhibit, to resume.
      const ledger = (profile?: string) => ({ old: { to: 'claude-code', session: 'sess-1', repo: proj, at, ...(profile ? { profile } : {}) } });
      const threads = base.threads.map((t) => ({ ...t, messages: [{ ...t.messages[0], id: 'old', at }, ...t.messages] }));
      expect(planWakes({ ...base, threads, ledger: ledger('/p/.claude-personal'), rules })).toEqual([]);
      expect(planWakes({ ...base, threads, ledger: ledger('/p/.claude-personal'), rules, mismatch: 'warn' })).toHaveLength(1);
      const [p] = planWakes({ ...base, threads, ledger: ledger(), rules });
      expect(p.env).toEqual({ CLAUDE_CONFIG_DIR: '/p/.claude-acme' });
      void m;
    } finally {
      await rm(proj, { recursive: true, force: true });
    }
  });

  it('edits rules from the viewer', async () => {
    const ws = await Workspace.open({});
    const viewer = await startViewer(ws, { port: 0, watch: false });
    const post = (body: unknown) => fetch(`${viewer.url}/api/profiles`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) }).then((r) => r.json());
    try {
      let r = await (await fetch(`${viewer.url}/api/profiles`)).json();
      expect(r).toMatchObject({ mode: 'hold', rules: [] });
      expect(r.choices['claude-code'].some((c: { name: string }) => c.name === 'default')).toBe(true);
      r = await post({ folder: '~/Clients/acme', agent: 'claude-code', profile: '~/.claude-acme' });
      expect(r.rules).toEqual([{ folder: '~/Clients/acme', agents: { 'claude-code': '~/.claude-acme' } }]);
      expect(r.choices['claude-code'].some((c: { dir: string; name: string }) => c.dir === '~/.claude-acme' && c.name === 'acme')).toBe(true);
      expect((await post({ mode: 'warn' })).mode).toBe('warn');
      expect((await post({ folder: 'relative/path', agent: 'claude-code', profile: '~/x' })).error).toBeTruthy();
      expect((await post({ remove: '~/Clients/acme' })).rules).toEqual([]);
    } finally {
      await viewer.close();
    }
  });
});

