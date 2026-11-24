import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { addComment, listFeedback } from '../src/comments.js';
import { claimFeedback, deliveries, exhibitRepos, noteRepo } from '../src/delivery.js';
import { claudeProfileDirs, profileEnv, profileLabel, profileOf } from '../src/profiles.js';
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
    const folder = await mkdtemp(join(tmpdir(), 'proj-'));
    try {
      const [dir] = [join(prof, 'projects', folder.replace(/[^A-Za-z0-9]/g, '-'))];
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
      await rm(folder, { recursive: true, force: true });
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
