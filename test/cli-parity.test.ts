import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { editsFromArgs, idForKey, idempotencySuffix, listFilterFrom, manifestFrom, parseEditsJson, provenanceFrom } from '../src/cli-exhibits.js';

describe('CLI edit flags', () => {
  it('reads --file/--find/--replace pairs in order, carrying --file over', () => {
    const edits = editsFromArgs(['edit', 'x', '--file', 'a.html', '--find', 'one', '--replace', '1', '--replace-all', '--find=two', '--replace=2', '--file', 'b.md', '--find', 'x', '--replace', '']);
    expect(edits).toEqual([
      { path: 'a.html', oldText: 'one', newText: '1', replaceAll: true },
      { path: 'a.html', oldText: 'two', newText: '2' },
      { path: 'b.md', oldText: 'x', newText: '' },
    ]);
  });

  it('never reads another flag\'s value as an edit flag', () => {
    expect(editsFromArgs(['edit', 'x', '--summary', '--find', '--file', 'a', '--find', 'p', '--replace', 'q'], new Set(['summary']))).toEqual([{ path: 'a', oldText: 'p', newText: 'q' }]);
  });

  it('rejects unpaired or misplaced flags', () => {
    expect(() => editsFromArgs(['--file', 'a', '--find', 'x'])).toThrow('--find needs a --replace');
    expect(() => editsFromArgs(['--file', 'a', '--replace', 'x'])).toThrow('Give --find before --replace');
    expect(() => editsFromArgs(['--find', 'x', '--replace', 'y'])).toThrow('Give --file');
    expect(() => editsFromArgs(['--file', 'a', '--find', 'x', '--find', 'y'])).toThrow('Each --find needs its --replace');
    expect(() => editsFromArgs(['--replace-all'])).toThrow('--replace-all');
  });

  it('parses an --edits file in exhibit_patch\'s shape', () => {
    expect(parseEditsJson('[{"path":"a","oldText":"x","newText":"y","replaceAll":true}]')).toEqual([{ path: 'a', oldText: 'x', newText: 'y', replaceAll: true }]);
    expect(() => parseEditsJson('{nope')).toThrow('not valid JSON');
    expect(() => parseEditsJson('[{"path":"a"}]')).toThrow('JSON array of {path, oldText, newText, replaceAll}');
  });
});

describe('CLI manifest, provenance and list flags', () => {
  it('builds manifest changes from flags', async () => {
    const files: Record<string, string> = { 'ds.json': JSON.stringify([{ file: 'data/i.json', server: 'linear', tool: 'list_issues' }]) };
    const m = await manifestFrom(
      { name: 'N', tag: ['a', 'b'], network: ['cdn.example.com'], data: ['sales=data/s.json'], 'data-sources': 'ds.json' },
      async (p) => files[p],
    );
    expect(m).toEqual({
      name: 'N',
      tags: ['a', 'b'],
      permissions: { network: ['cdn.example.com'] },
      data: { sales: 'data/s.json' },
      dataSources: [{ file: 'data/i.json', server: 'linear', tool: 'list_issues' }],
    });
    expect(await manifestFrom({ tag: [''], network: [''] })).toEqual({ tags: [], permissions: { network: [] } });
    expect(await manifestFrom({})).toEqual({});
    await expect(manifestFrom({ data: ['nope'] })).rejects.toThrow('name=path');
    await expect(manifestFrom({ 'data-sources': 'x' }, async () => '[{"file":"a"}]')).rejects.toThrow('--data-sources x must be');
  });

  it('takes --model and --task alongside --agent', () => {
    expect(provenanceFrom({ agent: 'claude-code', model: 'm', task: 't' })).toEqual({ agent: 'claude-code', model: 'm', task: 't' });
    expect(provenanceFrom({ model: 'm' })).toEqual({ model: 'm' });
    expect(provenanceFrom({})).toBeUndefined();
  });

  it('checks ls filters', () => {
    expect(listFilterFrom({ tag: 'x', kind: 'board', type: 'markdown', store: 'home' }, 'q')).toEqual({ query: 'q', tag: 'x', kind: 'board', type: 'markdown', store: 'home' });
    expect(() => listFilterFrom({ kind: 'video' })).toThrow('--kind must be one of');
    expect(() => listFilterFrom({ type: 'docx' })).toThrow('--type must be one of');
    expect(() => listFilterFrom({ store: 'cloud' })).toThrow('--store must be home or repo');
  });

  it('makes a stable, valid id from an idempotency key', () => {
    expect(idForKey('my-page', 'k1')).toBe(`my-page-${idempotencySuffix('k1')}`);
    expect(idForKey('x'.repeat(64), 'k1')).toMatch(/^[a-z0-9][a-z0-9-]{0,63}$/);
    expect(() => idempotencySuffix(' ')).toThrow('must not be empty');
  });
});

// End to end through the built CLI (npm run build first; CI builds on install).
const CLI = resolve('dist/cli.js');
let home: string;
let cwd: string;

function cli(args: string[], input?: string) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    input,
    encoding: 'utf8',
    env: { ...process.env, ARTEFFECT_HOME: home, ARTEFFECT_CONFIG: join(home, 'config.json') },
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
function ok(args: string[], input?: string) {
  const r = cli(args, input);
  if (r.code !== 0) throw new Error(`arteffect ${args.join(' ')} failed (${r.code}): ${r.err}`);
  return r.out;
}
const idOf = (out: string) => /Created (\S+) at version/.exec(out)![1];
const versionOf = (out: string) => /version ([0-9a-f]{12})/.exec(out)![1];
const show = (id: string) => JSON.parse(ok(['show', id]));
const fileOf = async (id: string, path: string) => {
  const dir = join(cwd, 'out-' + Math.random().toString(16).slice(2));
  ok(['show', id, '--out', dir]);
  return readFile(join(dir, path), 'utf8');
};

// Each test spawns the built CLI several times in a row; under a full parallel run each
// node startup can take a second, so the 5s default is too tight.
describe('CLI parity with MCP (built CLI)', { timeout: 60_000 }, () => {
  beforeAll(async () => {
    const built = await stat(CLI).catch(() => undefined);
    const src = await stat(resolve('src/cli-exhibits.ts'));
    if (!built || built.mtimeMs < src.mtimeMs) spawnSync('npm', ['run', 'build'], { stdio: 'ignore' });
  }, 120_000);
  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'arteffect-cli-home-'));
    cwd = await mkdtemp(join(tmpdir(), 'arteffect-cli-cwd-'));
    await writeFile(join(cwd, 'index.html'), '<h1>one two two</h1>');
  });
  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
    await rm(cwd, { recursive: true, force: true });
  });

  it('creates with manifest fields and full provenance', () => {
    const id = idOf(ok(['create', '--name', 'Page', 'index.html', '--tag', 'q3', '--tag', 'sales', '--network', 'cdn.example.com', '--description', 'd', '--agent', 'claude-code', '--model', 'm1', '--task', 'make a page']));
    const m = show(id).manifest;
    expect(m.tags).toEqual(['q3', 'sales']);
    expect(m.permissions).toEqual({ network: ['cdn.example.com'] });
    expect(m.description).toBe('d');
    expect(m.provenance.createdBy).toEqual({ agent: 'claude-code', model: 'm1', task: 'make a page' });
  });

  it('edits: single, several in one version, replace-all, not found, ambiguous', async () => {
    const id = idOf(ok(['create', '--name', 'Page', 'index.html']));
    ok(['edit', id, '--file', 'index.html', '--find', 'one', '--replace', 'ONE']);
    expect(await fileOf(id, 'index.html')).toBe('<h1>ONE two two</h1>');

    const before = ok(['log', id]).trim().split('\n').length;
    const out = ok(['edit', id, '--file', 'index.html', '--find', 'ONE', '--replace', '1', '--find', 'two', '--replace', '2', '--replace-all', '--summary', 'numbers']);
    expect(out).toContain('Applied 2 edits');
    expect(await fileOf(id, 'index.html')).toBe('<h1>1 2 2</h1>');
    expect(ok(['log', id]).trim().split('\n').length).toBe(before + 1);

    const missing = cli(['edit', id, '--file', 'index.html', '--find', 'nope', '--replace', 'x']);
    expect(missing.code).toBe(1);
    expect(cli(['edit', id, '--file', 'index.html', '--find', 'x']).code).toBe(2);
    expect(missing.err).toContain('oldText was not found');

    const ambiguous = cli(['edit', id, '--file', 'index.html', '--find', '2', '--replace', 'x']);
    expect(ambiguous.code).toBe(1);
    expect(ambiguous.err).toContain('matches 2 times');
    // A failed edit saves nothing, not even the edits before it.
    const partial = cli(['edit', id, '--file', 'index.html', '--find', '1', '--replace', 'x', '--find', 'nope', '--replace', 'y']);
    expect(partial.code).toBe(1);
    expect(await fileOf(id, 'index.html')).toBe('<h1>1 2 2</h1>');
  });

  it('takes edits as JSON from a file or stdin', async () => {
    const id = idOf(ok(['create', '--name', 'Page', 'index.html']));
    ok(['edit', id, '--edits', '-'], JSON.stringify([{ path: 'index.html', oldText: 'two', newText: 'deux', replaceAll: true }]));
    expect(await fileOf(id, 'index.html')).toBe('<h1>one deux deux</h1>');
    await writeFile(join(cwd, 'edits.json'), JSON.stringify([{ path: 'index.html', oldText: 'one', newText: 'un' }]));
    ok(['edit', id, '--edits', 'edits.json']);
    expect(await fileOf(id, 'index.html')).toBe('<h1>un deux deux</h1>');
  });

  it('refuses a save based on an old version, naming the latest', async () => {
    const id = idOf(ok(['create', '--name', 'Page', 'index.html']));
    const v1 = show(id).version.slice(0, 12);
    const v2 = versionOf(ok(['edit', id, '--base', v1, '--file', 'index.html', '--find', 'one', '--replace', 'ONE']));
    for (const args of [
      ['edit', id, '--base', v1, '--file', 'index.html', '--find', 'two', '--replace', 'x', '--replace-all'],
      ['write', id, 'index.html', '--base', v1],
      ['set', id, '--name', 'Renamed', '--base', v1],
    ]) {
      const r = cli(args);
      expect(r.code).toBe(1);
      expect(r.err).toContain(`changed since version ${v1}`);
      expect(r.err).toContain(`the latest is ${v2}`);
      expect(r.err).toContain(`--base ${v2}`);
    }
    const json = cli(['edit', id, '--base', v1, '--file', 'index.html', '--find', 'two', '--replace', 'x', '--replace-all', '--json']);
    const report = JSON.parse(json.err.trim().split('\n').pop()!);
    expect(report).toMatchObject({ status: 'error', reason: 'version_conflict' });
    expect(report.next[0].argv).toEqual(['arteffect', 'show', id]);
    expect(await fileOf(id, 'index.html')).toBe('<h1>ONE two two</h1>');
    ok(['write', id, 'index.html', '--base', v2]);
  });

  it('adds the hand edit notice to a conflict', async () => {
    const id = idOf(ok(['create', '--name', 'Page', 'index.html', '--agent', 'claude-code']));
    const v1 = show(id).version.slice(0, 12);
    // A person edits the file on disk.
    const dir = await findDir(home, id);
    await writeFile(join(dir, 'index.html'), '<h1>by hand</h1>');
    const r = cli(['edit', id, '--base', v1, '--file', 'index.html', '--find', 'one', '--replace', 'x', '--agent', 'claude-code']);
    expect(r.code).toBe(1);
    expect(r.err).toContain('Edited by hand');
    expect(r.err).toContain(`arteffect diff ${id} ${v1}`);
  });

  it('sets manifest fields without touching files', async () => {
    const id = idOf(ok(['create', '--name', 'Page', 'index.html', '--tag', 'old']));
    await writeFile(join(cwd, 'ds.json'), JSON.stringify([{ file: 'data/n.json', server: 'linear', tool: 'list_issues' }]));
    await writeFile(join(cwd, 'n.json'), '[]');
    ok(['write', id, 'n.json']);
    ok(['set', id, '--name', 'Renamed', '--description', 'about', '--tag', 'a', '--tag', 'b', '--network', 'cdn.example.com', '--data', 'n=n.json', '--model', 'm2']);
    let m = show(id).manifest;
    expect(m).toMatchObject({ name: 'Renamed', description: 'about', tags: ['a', 'b'], permissions: { network: ['cdn.example.com'] }, data: { n: 'n.json' } });
    // The agent comes from --agent, else from the environment (detectAgent), so it depends on who runs the tests.
    expect(m.provenance.updatedBy).toMatchObject({ model: 'm2' });
    ok(['set', id, '--tag', '']);
    m = show(id).manifest;
    expect(m.tags).toEqual([]);
    expect(await fileOf(id, 'index.html')).toBe('<h1>one two two</h1>');
    const none = cli(['set', id]);
    expect(none.code).toBe(2);
    expect(none.err).toContain('Nothing to change');
  });

  it('filters ls by tag, kind, type and store', async () => {
    await writeFile(join(cwd, 'notes.md'), '# Notes');
    const page = idOf(ok(['create', '--name', 'Page', 'index.html', '--tag', 'web']));
    const notes = idOf(ok(['create', '--name', 'Notes', 'notes.md', '--tag', 'docs']));
    const ids = (args: string[]) => ok(['ls', ...args]).trim().split('\n').map((l) => l.split(/\s+/)[0]);
    expect(ids(['--tag', 'web'])).toEqual([page]);
    expect(ids(['--type', 'markdown'])).toEqual([notes]);
    expect(ids(['--kind', 'page']).sort()).toEqual([page, notes].sort());
    expect(ids(['--store', 'home']).sort()).toEqual([page, notes].sort());
    expect(ok(['ls', '--kind', 'board'])).toContain('No exhibits match.');
    const bad = cli(['ls', '--kind', 'video']);
    expect(bad.code).toBe(2);
    expect(bad.err).toContain('--kind must be one of');
  });

  it('returns the same exhibit for a retried create with the same idempotency key', () => {
    const first = idOf(ok(['create', '--name', 'Page', 'index.html', '--idempotency-key', 'run-42']));
    const again = ok(['create', '--name', 'Page', 'index.html', '--idempotency-key', 'run-42']);
    expect(again).toContain(`${first} was already created with this idempotency key`);
    expect(ok(['ls']).trim().split('\n')).toHaveLength(1);
    const other = idOf(ok(['create', '--name', 'Page', 'index.html', '--idempotency-key', 'run-43']));
    expect(other).not.toBe(first);
  });
});

/** The folder an exhibit's files live in under a home store. */
async function findDir(root: string, id: string): Promise<string> {
  for (const e of await readdir(root, { withFileTypes: true, recursive: true })) {
    if (e.isDirectory() && e.name === id && !e.parentPath.includes('.git')) return join(e.parentPath, e.name);
  }
  throw new Error(`No folder for ${id} under ${root}`);
}
