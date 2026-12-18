import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/** What a module loads as soon as it is imported: `import ... from` and `export ... from`, not `import type` or `import()`. */
function staticImports(file: string): string[] {
  const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const out: string[] = [];
  for (const m of text.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)) out.push(m[1]);
  return out;
}

/** Every module reached from `entry` at startup, with the chain of imports that reaches it. */
function loadedAtStartup(entry: string): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  const walk = (file: string, chain: string[]) => {
    for (const spec of staticImports(file)) {
      if (!spec.startsWith('.')) {
        if (!seen.has(spec)) seen.set(spec, [...chain, spec]);
        continue;
      }
      const target = resolve(dirname(file), spec.replace(/\.js$/, '.ts'));
      if (seen.has(target) || !existsSync(target)) continue;
      const next = [...chain, target.slice(src.length + 1)];
      seen.set(target, next);
      walk(target, next);
    }
  };
  walk(entry, [entry.slice(src.length + 1)]);
  return seen;
}

/**
 * Agents run `arteffect hook ...` on every turn and tool call, so what cli.ts loads before it
 * looks at the command is paid each time. These made up more than half of startup (about
 * 125 ms of 220) and only some commands need them: those commands import them when they run.
 */
describe('CLI startup', () => {
  const loaded = loadedAtStartup(join(src, 'cli.ts'));
  const heavy = ['@modelcontextprotocol/server', '@modelcontextprotocol/server/stdio', 'esbuild', 'ws', 'marked', 'react', 'react-dom'];
  const heavyFiles = ['mcp.ts', 'viewer/server.ts', 'check.ts', 'export.ts', 'react.ts', 'term-bridge.ts', 'setup-cli.ts', 'comment-runner.ts'];

  it('follows the import graph (the walker sees real modules)', () => {
    expect(loaded.has(join(src, 'hooks.ts'))).toBe(true);
    expect(loaded.has(join(src, 'store.ts'))).toBe(true);
    expect(loaded.has('zod')).toBe(true);
    // And it would catch the heavy ones: mcp.ts itself does load the MCP server.
    expect(loadedAtStartup(join(src, 'mcp.ts')).has('@modelcontextprotocol/server')).toBe(true);
  });

  it.each(heavy)('does not load %s before it knows the command', (pkg) => {
    expect(loaded.get(pkg)?.join(' -> ')).toBeUndefined();
  });

  it.each(heavyFiles)('does not load %s before it knows the command', (file) => {
    expect(loaded.get(join(src, file))?.join(' -> ')).toBeUndefined();
  });
});
