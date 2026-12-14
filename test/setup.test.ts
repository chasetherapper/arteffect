import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { codexMcpToml, connectAgent, detectAgents, doctor, isConnected, scanRoot } from '../src/setup.js';
import { readConfig, updateConfig } from '../src/config.js';
import { homeStorePath } from '../src/workspace.js';

// detectAgents also checks system install locations when PATH is empty.
vi.mock(import('node:fs'), async (original) => {
  const fs = await original();
  return { ...fs, existsSync: (path) => !/^\/(Applications|opt\/homebrew\/bin|usr\/local\/bin)\//.test(String(path)) && fs.existsSync(path) };
});

const CLI = [process.execPath, resolve('dist/cli.js')];
let home: string;
const saved: Record<string, string | undefined> = {};

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'arteffect-setup-'));
  for (const k of ['HOME', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_CONFIG_HOME', 'ARTEFFECT_CONFIG', 'ARTEFFECT_HOME', 'PATH']) saved[k] = process.env[k];
  process.env.HOME = home;
  process.env.PATH = '/nonexistent';
  for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_CONFIG_HOME', 'ARTEFFECT_CONFIG', 'ARTEFFECT_HOME']) delete process.env[k];
});
afterEach(async () => {
  for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v));
  await rm(home, { recursive: true, force: true });
});

describe('setup', () => {
  it('finds agents by their config folders, including extra Claude profiles', async () => {
    await mkdir(join(home, '.claude'));
    await mkdir(join(home, '.claude-work', 'projects'), { recursive: true });
    await mkdir(join(home, '.codex'));
    const agents = detectAgents();
    const byId = Object.fromEntries(agents.map((a) => [a.id, a]));
    expect(byId['claude-code'].installed).toBe(true);
    expect(byId['claude-code:.claude-work'].profile).toBe('work profile');
    expect(byId.codex.installed).toBe(true);
    expect(byId.cursor.installed).toBe(false);
    expect(byId.opencode.installed).toBe(false);
  });

  it('connects each agent (MCP server + hooks), idempotently, and takes it out again', async () => {
    await mkdir(join(home, '.claude'));
    await mkdir(join(home, '.cursor'));
    await mkdir(join(home, '.config', 'opencode'), { recursive: true });
    await writeFile(join(home, '.claude.json'), JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'x' } } }));
    for (const a of detectAgents()) await connectAgent(a, { argv: CLI });
    const after = detectAgents();
    expect(after.every(isConnected)).toBe(true);

    const claude = JSON.parse(await readFile(join(home, '.claude.json'), 'utf8'));
    expect(claude.theme).toBe('dark');
    expect(claude.mcpServers.other).toEqual({ command: 'x' });
    expect(claude.mcpServers.arteffect).toMatchObject({ type: 'stdio', command: CLI[0], args: [CLI[1], 'mcp'] });
    const oc = JSON.parse(await readFile(join(home, '.config', 'opencode', 'opencode.json'), 'utf8'));
    expect(oc.mcp.arteffect.command).toEqual([...CLI, 'mcp']);

    // Again: nothing changes.
    for (const a of after) expect((await connectAgent(a, { argv: CLI })).files).toEqual([]);

    expect((await doctor()).every((c) => c.ok)).toBe(true);

    for (const a of after) await connectAgent(a, { remove: true });
    expect(detectAgents().some((a) => a.mcp || a.hooks)).toBe(false);
    expect(JSON.parse(await readFile(join(home, '.claude.json'), 'utf8')).mcpServers).toEqual({ other: { command: 'x' } });
  }, 60_000);

  it("keeps the rest of Codex's config.toml", () => {
    const before = 'model = "o3"\n\n[mcp_servers.other]\ncommand = "x"\n';
    const added = codexMcpToml(before, ['/bin/node', '/a b/cli.js', 'mcp']);
    expect(added).toContain('[mcp_servers.other]\ncommand = "x"');
    expect(added).toContain('[mcp_servers.arteffect]\ncommand = "/bin/node"\nargs = ["/a b/cli.js", "mcp"]');
    expect(codexMcpToml(added, ['/bin/node', '/a b/cli.js', 'mcp'])).toBe(added);
    expect(codexMcpToml(added, undefined)).toBe(before);
  });

  it('flags a connected agent whose command no longer runs', async () => {
    await mkdir(join(home, '.cursor'));
    const cursor = detectAgents().find((a) => a.id === 'cursor')!;
    await connectAgent(cursor, { argv: [process.execPath, join(home, 'gone', 'cli.js')] });
    const [check] = await doctor();
    expect(check.ok).toBe(false);
    expect(check.problem).toMatch(/doesn't run/);
  });

  it('counts repos and the ones with exhibits under a code folder', async () => {
    await mkdir(join(home, 'Coding', 'a', '.git'), { recursive: true });
    await mkdir(join(home, 'Coding', 'b', '.git'), { recursive: true });
    await mkdir(join(home, 'Coding', 'b', 'exhibits', 'plan'), { recursive: true });
    await writeFile(join(home, 'Coding', 'b', 'exhibits', 'plan', 'exhibit.json'), '{}');
    // A folder that happens to be called exhibits isn't an exhibits/ folder.
    await mkdir(join(home, 'Coding', 'a', 'exhibits', 'photos'), { recursive: true });
    await mkdir(join(home, 'Coding', 'group', 'c', '.git'), { recursive: true });
    expect(scanRoot(join(home, 'Coding'))).toEqual({ path: join(home, 'Coding'), repos: 3, withExhibits: 1, exhibitRepos: ['b'], repoNames: ['a', 'b', 'c'] });
  });

  it('reads the home folder from the config file, with ARTEFFECT_HOME winning', () => {
    process.env.ARTEFFECT_CONFIG = join(home, 'config.json');
    updateConfig({ home: '~/Exhibits', scanRoots: ['~/Coding'] });
    expect(readConfig().scanRoots).toEqual(['~/Coding']);
    expect(homeStorePath()).toBe(join(home, 'Exhibits'));
    process.env.ARTEFFECT_HOME = join(home, 'env');
    expect(homeStorePath()).toBe(join(home, 'env'));
  });
});
