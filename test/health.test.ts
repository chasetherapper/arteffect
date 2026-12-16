import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { connectAgent, detectAgents, refreshStatusHooks } from '../src/setup.js';
import { fixIssue, healthCheck, hookCli, pullBlocker } from '../src/health.js';
import { execFileSync } from 'node:child_process';
import { installHooks, shellJoin } from '../src/hooks.js';

const CLI = [process.execPath, resolve('dist/cli.js')];
const opts = { builds: false } as const;
let home: string;
const saved: Record<string, string | undefined> = {};

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'arteffect-health-'));
  for (const k of ['HOME', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'ARTEFFECT_CONFIG', 'ARTEFFECT_HOME', 'ARTEFFECT_SESSION_BIN', 'PATH']) saved[k] = process.env[k];
  process.env.HOME = home;
  process.env.PATH = '/nonexistent';
  process.env.ARTEFFECT_HOME = join(home, 'store');
  for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'ARTEFFECT_CONFIG', 'ARTEFFECT_SESSION_BIN']) delete process.env[k];
});
afterEach(async () => {
  for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v));
  await rm(home, { recursive: true, force: true });
});

async function connect(...ids: string[]) {
  for (const a of detectAgents().filter((x) => ids.includes(x.id))) await connectAgent(a, { argv: CLI });
}

describe('health check', () => {
  it('is empty when every connected agent is current', async () => {
    await mkdir(join(home, '.claude'));
    await mkdir(join(home, '.config', 'opencode'), { recursive: true });
    await connect('claude-code', 'opencode');
    expect(await healthCheck(opts)).toEqual([]);
    expect(hookCli(detectAgents().find((a) => a.id === 'opencode')!)).toBe(shellJoin(CLI));
  });

  it('finds an OpenCode plugin that fails to load or is out of date, fixes it, and checks again', async () => {
    await mkdir(join(home, '.config', 'opencode'), { recursive: true });
    await connect('opencode');
    const plugin = join(home, '.config', 'opencode', 'plugin', 'arteffect.js');
    await writeFile(plugin, (await readFile(plugin, 'utf8')).replace("export default { id: 'arteffect', setup, server };", 'export const ArteffectFeedback = server;'));
    const old = new Date(Date.now() - 60_000);
    await utimes(plugin, old, old);
    expect((await healthCheck(opts)).map((i) => [i.id, i.title])).toEqual([['opencode:hooks', 'OpenCode plugin is out of date']]);

    // OpenCode's log (UTC, no zone) says the plugin didn't load, after it was written.
    const logs = join(home, '.local', 'share', 'opencode', 'log');
    await mkdir(logs, { recursive: true });
    const ts = new Date(Date.now() - 30_000).toISOString().slice(0, 19);
    await writeFile(join(logs, 'opencode.log'), `INFO  ${ts} service=plugin loading\nERROR ${ts} service=plugin path=${plugin} failed to load plugin: PluginModule.LoadError: Plugin must export a default definition with an id (cause: x)\n`);
    const [issue] = await healthCheck(opts);
    expect(issue).toMatchObject({ id: 'opencode:hooks', level: 'problem', title: "OpenCode plugin won't load", fixable: true, after: 'Restart OpenCode to load it.' });
    expect(issue.detail).toContain('Plugin must export a default definition');
    expect(issue.command).toMatch(/doctor --fix opencode:hooks$/);
    expect(issue.changes[0]).toContain('plugin/arteffect.js');

    const r = await fixIssue('opencode:hooks', opts);
    expect(r).toMatchObject({ ok: true, fixed: true });
    expect(await readFile(plugin, 'utf8')).toContain("export default { id: 'arteffect'");
    expect(await healthCheck(opts)).toEqual([]);
  });

  it("flags Claude Code hooks that differ from the installer's, but not where they sit among other hooks", async () => {
    await mkdir(join(home, '.claude'));
    await connect('claude-code');
    const file = join(home, '.claude', 'settings.json');
    const cfg = JSON.parse(await readFile(file, 'utf8'));
    cfg.hooks.Stop.unshift({ hooks: [{ type: 'command', command: 'echo mine' }] });
    await writeFile(file, JSON.stringify(cfg));
    expect(await healthCheck(opts)).toEqual([]);

    delete cfg.hooks.SessionStart;
    await writeFile(file, JSON.stringify(cfg));
    expect((await healthCheck(opts)).map((i) => i.id)).toEqual(['claude-code:hooks']);
    expect((await fixIssue('claude-code:hooks', opts)).fixed).toBe(true);
    const after = JSON.parse(await readFile(file, 'utf8'));
    expect(after.hooks.SessionStart).toBeTruthy();
    expect(JSON.stringify(after.hooks.Stop)).toContain('echo mine');
  });

  it('flags a Claude Code profile left out while another is connected, and connects it with the same command', async () => {
    await mkdir(join(home, '.claude'));
    await mkdir(join(home, '.claude-p'));
    await writeFile(join(home, '.claude-p', 'settings.json'), '{}');
    await connect('claude-code');
    const issues = await healthCheck(opts);
    expect(issues.map((i) => i.id)).toEqual(['claude-code:.claude-p:connect']);
    expect(issues[0].title).toBe("Claude Code (p profile) isn't connected");
    expect((await fixIssue('claude-code:.claude-p:connect', opts)).fixed).toBe(true);
    const mcp = JSON.parse(await readFile(join(home, '.claude-p', '.claude.json'), 'utf8'));
    expect(mcp.mcpServers.arteffect.command).toBe(CLI[0]);
  });

  it('adds status hooks to agents connected before the app ran, and repoints them when the app moves (D45)', async () => {
    await mkdir(join(home, '.claude'));
    await connect('claude-code');
    expect(await healthCheck(opts)).toEqual([]); // no app: nothing to add
    const bin = join(home, 'app', 'arteffect-session');
    await mkdir(join(home, 'app'));
    await writeFile(bin, '');
    process.env.ARTEFFECT_SESSION_BIN = bin;
    const [i] = await healthCheck(opts);
    expect(i).toMatchObject({ id: 'claude-code:status', title: "Claude Code won't show its status in the app's shells" });
    expect((await fixIssue('claude-code:status', opts)).fixed).toBe(true);
    expect(detectAgents().find((a) => a.id === 'claude-code')!.status).toBe('on');
    // The app moved: the viewer it starts repoints them on its own.
    const moved = join(home, 'app2', 'arteffect-session');
    await mkdir(join(home, 'app2'));
    await writeFile(moved, '');
    process.env.ARTEFFECT_SESSION_BIN = moved;
    expect(detectAgents().find((a) => a.id === 'claude-code')!.status).toBe('outdated');
    expect(await refreshStatusHooks()).toEqual(['claude-code']);
    expect(detectAgents().find((a) => a.id === 'claude-code')!.status).toBe('on');
    expect(await refreshStatusHooks()).toEqual([]);
    // Connecting a new agent now brings its status hooks along.
    await mkdir(join(home, '.codex'));
    await connect('codex');
    expect(detectAgents().find((a) => a.id === 'codex')!.status).toBe('on');
  });

  it('adds OpenCode’s status to a plugin written before the app ran, repoints it, and defers to tty7’s plugin (D52)', async () => {
    const dir = join(home, '.config', 'opencode');
    await mkdir(dir, { recursive: true });
    await connect('opencode');
    const plugin = join(dir, 'plugin', 'arteffect.js');
    const oc = () => detectAgents().find((a) => a.id === 'opencode')!;
    expect(await healthCheck(opts)).toEqual([]); // no app: nothing to add
    const bin = join(home, 'app', 'arteffect-session');
    await mkdir(join(home, 'app'));
    await writeFile(bin, '');
    process.env.ARTEFFECT_SESSION_BIN = bin;
    // Only the status is missing: the comment part of the plugin is still current.
    expect((await healthCheck(opts)).map((i) => [i.id, i.title, i.changes[0]])).toEqual([
      ['opencode:status', "OpenCode won't show its status in the app's shells", `Add arteffect's status hooks in ~/.config/opencode/plugin/arteffect.js`],
    ]);
    expect((await fixIssue('opencode:status', opts)).fixed).toBe(true);
    expect(oc().status).toBe('on');
    expect(await readFile(plugin, 'utf8')).toContain(`const CLI = ${JSON.stringify(shellJoin(CLI))};`);
    expect(await healthCheck(opts)).toEqual([]);
    // The app moved: the viewer it starts repoints it.
    const moved = join(home, 'app2', 'arteffect-session');
    await mkdir(join(home, 'app2'));
    await writeFile(moved, '');
    process.env.ARTEFFECT_SESSION_BIN = moved;
    expect(oc().status).toBe('outdated');
    expect(await refreshStatusHooks()).toEqual(['opencode']);
    expect(oc().status).toBe('on');
    // tty7's own plugin is installed: ours stands down, and nothing needs fixing.
    await mkdir(join(dir, 'plugins'));
    await writeFile(join(dir, 'plugins', 'tty7.js'), '// tty7 agent-hook opencode bridge — generated by tty7, do not edit.\n');
    expect(oc().status).toBe('tty7');
    expect(await healthCheck(opts)).toEqual([]);
  });

  it('reports a connected agent missing its hooks', async () => {
    await mkdir(join(home, '.claude'));
    await connect('claude-code');
    await installHooks('claude-code', { project: home, user: true, remove: true });
    const [i] = await healthCheck(opts);
    expect(i).toMatchObject({ id: 'claude-code:connect', title: "Claude Code won't get your comments" });
  });

  it('releases comments held by an agent that stopped answering', async () => {
    const store = process.env.ARTEFFECT_HOME!;
    await mkdir(store, { recursive: true });
    const now = Date.now();
    const rec = (renewedAgo: number) => ({ to: 'codex', session: 's1', at: new Date(now - renewedAgo).toISOString(), until: new Date(now - renewedAgo + 15 * 60_000).toISOString(), epoch: 1 });
    await writeFile(join(store, 'delivered.json'), JSON.stringify({ messages: { stuck: rec(10 * 60_000), fresh: rec(60_000), settled: { to: 'codex', at: new Date(now).toISOString() } } }));
    const issues = await healthCheck(opts);
    expect(issues.map((i) => [i.id, i.title])).toEqual([['leases', '1 comment is held by an agent that\'s gone']]);
    expect((await fixIssue('leases', opts)).fixed).toBe(true);
    const left = JSON.parse(await readFile(join(store, 'delivered.json'), 'utf8')).messages;
    expect(Object.keys(left).sort()).toEqual(['fresh', 'settled']);
  });

  it('checks the arteffect build the hooks run', async () => {
    await mkdir(join(home, '.claude'));
    await connect('claude-code');
    // This checkout's dist: no hook-command error. (Whether it's current depends on the checkout.)
    const issues = await healthCheck();
    expect(issues.filter((i) => i.id.startsWith('cli-'))).toEqual([]);
    // A hook command that won't start.
    const broken = ['/nonexistent/node', '/nope/cli.js'];
    const a = detectAgents().find((x) => x.id === 'claude-code')!;
    await installHooks('claude-code', { project: home, user: true, configDir: a.configDir, command: shellJoin(broken) });
    const bad = (await healthCheck()).find((i) => i.id.startsWith('cli-'));
    expect(bad).toMatchObject({ title: "Claude Code can't run arteffect", fixable: true });
  });
});

describe('pullBlocker', () => {
  // The suite hides PATH so no real agent is found; these need git.
  beforeEach(() => {
    process.env.PATH = saved.PATH;
  });
  const run = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' }).toString().trim();
  async function clone() {
    const origin = join(home, 'origin');
    await mkdir(origin);
    run(origin, 'init', '-q', '-b', 'main');
    run(origin, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'one');
    const work = join(home, 'work');
    execFileSync('git', ['clone', '-q', origin, work], { stdio: 'pipe' });
    return work;
  }

  it('lets a checkout on the default branch pull', async () => {
    expect(await pullBlocker(await clone())).toBeUndefined();
  });

  it('says so when the checkout is on another branch', async () => {
    const work = await clone();
    run(work, 'switch', '-q', '-c', 'codex/viewer-performance');
    const b = await pullBlocker(work);
    expect(b?.base).toBe('main');
    expect(b?.reason).toMatch(/on the branch codex\/viewer-performance, not main/);
  });

  it('says so when the checkout is on no branch', async () => {
    const work = await clone();
    run(work, 'checkout', '-q', '--detach');
    expect((await pullBlocker(work))?.reason).toMatch(/isn't on a branch/);
  });

  it('says so when the branch follows nothing', async () => {
    const work = await clone();
    run(work, 'branch', '-q', '--unset-upstream');
    expect((await pullBlocker(work))?.reason).toMatch(/doesn't follow a remote branch/);
  });
});
