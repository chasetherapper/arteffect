import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { marked } from 'marked';
import { Workspace } from '../src/workspace.js';
import { pageTitle, splitFrontMatter, spliceMarkdown, type OriginalBlock } from '../src/viewer/page-splice.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { tempHome, tempRepo } from './helpers.js';

/** Blocks as the editor makes them, with a stand-in serializer: a block reads as its trimmed text. */
const blocks = (md: string): OriginalBlock[] =>
  marked.lexer(md).filter((t) => t.type !== 'space').map((t) => ({ raw: t.raw, keys: t.type === 'html' ? [''] : [norm(t.raw)] }));
const norm = (s: string) => s.trim().replace(/^\* /gm, '- ').replace(/ +\|/g, ' |');

describe('writing an edited page back to Markdown', () => {
  const src = '# Title\n\nFirst paragraph.\n\n* one\n* two\n\n<!-- for agents -->\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nLast.\n';

  it('gives back the file exactly when nothing changed', () => {
    const o = blocks(src);
    expect(spliceMarkdown(o, o.flatMap((b) => b.keys))).toBe(src);
  });

  it('rewrites only the block that changed, keeping the others as written', () => {
    const o = blocks(src);
    const cur = o.flatMap((b) => b.keys).map((k) => (k === 'First paragraph.' ? 'First paragraph, edited.' : k));
    const out = spliceMarkdown(o, cur);
    expect(out).toContain('First paragraph, edited.');
    // The star bullets, the table's spacing and the HTML comment are untouched.
    expect(out).toContain('* one\n* two');
    expect(out).toContain('| a | b |\n|---|---|');
    expect(out).toContain('<!-- for agents -->');
  });

  it('adds new blocks and drops deleted ones', () => {
    const o = blocks(src);
    const keys = o.flatMap((b) => b.keys);
    const cur = [keys[0], 'A new paragraph.', ...keys.slice(1).filter((k) => k !== 'Last.')];
    const out = spliceMarkdown(o, cur);
    expect(out).toMatch(/^# Title\n\nA new paragraph\.\n\nFirst paragraph\./);
    expect(out).not.toContain('Last.');
  });

  it('keeps front matter aside', () => {
    expect(splitFrontMatter('---\ntitle: x\n---\n\n# Hi\n')).toEqual({ front: '---\ntitle: x\n---\n\n', body: '# Hi\n' });
    expect(splitFrontMatter('# No front matter\n---\n')).toEqual({ front: '', body: '# No front matter\n---\n' });
  });
});

describe('typing on a page in the viewer', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let repo: Awaited<ReturnType<typeof tempRepo>> | undefined;
  let viewer: Viewer | undefined;
  beforeEach(async () => {
    home = await tempHome();
  });
  afterEach(async () => {
    await viewer?.close();
    viewer = undefined;
    await repo?.cleanup();
    repo = undefined;
    await home.cleanup();
  });

  const save = (id: string, content: string, baseVersion: string) =>
    fetch(`${viewer!.url}/api/exhibits/${id}/source`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify({ content, baseVersion, sitting: true }) }).then((r) => r.json());

  for (const where of ['home', 'repo'] as const) {
    it(`folds a sitting of autosaves into one version (${where} store)`, async () => {
      if (where === 'repo') repo = await tempRepo();
      const ws = await Workspace.open(repo ? { repoPath: repo.dir } : {});
      viewer = await startViewer(ws, { port: 0 });
      const a = await ws.create({ name: 'Notes', type: 'markdown', files: { 'index.md': '# One\n' }, provenance: { agent: 'claude-code' } });
      const id = a.manifest.id;
      const s1 = await save(id, '# One\n\nTwo\n', a.version);
      const s2 = await save(id, '# One\n\nTwo three\n', s1.version);
      expect(s2.version).not.toBe(s1.version);
      const h = await ws.storeFor(id).history(id);
      expect(h).toHaveLength(2);
      expect(h[0].summary).toBe('Edit index.md by hand');
      expect((await ws.read(id)).files['index.md']).toBe('# One\n\nTwo three\n');
      // An agent's save in between starts a new version for the next one.
      const agent = await ws.storeFor(id).patch(id, { writes: [{ path: 'index.md', content: '# One\n\nTwo three\n\nFour\n' }], provenance: { agent: 'codex' } });
      await save(id, '# One\n\nTwo three\n\nFour five\n', agent.version);
      expect(await ws.storeFor(id).history(id)).toHaveLength(4);
    });
  }

  it('serves the editor page and its script, and keeps a quoted comment anchor', async () => {
    const ws = await Workspace.open();
    viewer = await startViewer(ws, { port: 0 });
    const a = await ws.create({ name: 'Notes', type: 'markdown', files: { 'index.md': '---\ntitle: t\n---\n# One\n\nHello there\n' } });
    const exhibits = await (await fetch(`${viewer.url}/api/exhibits`)).json();
    const page = await (await fetch(`${exhibits.contentOrigin}/a/${a.manifest.id}/latest/?write=1`)).text();
    expect(page).toContain('id="pe-data"');
    expect(page).toContain('<h1>One</h1>');
    expect(page).not.toContain('title: t</h2>');
    const js = await fetch(`${exhibits.contentOrigin}/__arteffect/vendor/page-editor/editor.js`);
    expect(js.status).toBe(200);
    expect((await js.text()).length).toBeGreaterThan(100_000);
    const font = await fetch(`${exhibits.contentOrigin}/__arteffect/vendor/page-editor/fonts/inter.woff2`);
    expect(font.headers.get('content-type')).toBe('font/woff2');
    const r = await fetch(`${viewer.url}/api/exhibits/${a.manifest.id}/comments`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' },
      body: JSON.stringify({ body: 'Why?', anchor: { element: { selector: 'body > p', tag: 'p', quote: { exact: 'there', prefix: 'Hello ', suffix: '' } } } }),
    }).then((x) => x.json());
    expect(r.thread.anchor.element.quote).toEqual({ exact: 'there', prefix: 'Hello ' });
  }, 60_000);
  it('starts a blank page and names it after the title typed into it', async () => {
    const ws = await Workspace.open();
    viewer = await startViewer(ws, { port: 0 });
    const post = (path: string, body: unknown) => fetch(`${viewer!.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
    const made = await (await post('/api/blank', { kind: 'page', folder: '' })).json();
    const snap = await ws.read(made.id);
    expect(snap.manifest.name).toBe('Untitled');
    expect(snap.manifest.type).toBe('markdown');
    const page = await (await fetch(`${(await (await fetch(`${viewer.url}/api/exhibits`)).json()).contentOrigin}/a/${made.id}/latest/?write=1`)).text();
    expect(page).toContain('id="pe-data"');
    const v1 = await (await post(`/api/exhibits/${made.id}/source`, { content: '# Launch **notes**\n\nFirst line.\n', baseVersion: snap.version, sitting: true })).json();
    expect((await ws.read(made.id)).manifest.name).toBe('Launch notes');
    // Renaming the title renames the page; a name of its own (not its title) is kept.
    await post(`/api/exhibits/${made.id}/source`, { content: '# Launch plan\n\nFirst line.\n', baseVersion: v1.version, sitting: true });
    expect((await ws.read(made.id)).manifest.name).toBe('Launch plan');
    const other = await ws.create({ name: 'Kept name', type: 'markdown', files: { 'index.md': '# Heading\n' } });
    await post(`/api/exhibits/${other.manifest.id}/source`, { content: '# Changed\n', baseVersion: other.version });
    expect((await ws.read(other.manifest.id)).manifest.name).toBe('Kept name');
    const board = await (await post('/api/blank', { kind: 'board', folder: '' })).json();
    const bs = await ws.read(board.id);
    expect([bs.manifest.type, bs.manifest.name]).toEqual(['canvas', 'Untitled board']);
    expect((await post('/api/blank', { kind: 'picture', folder: '' })).status).toBe(400);
  }, 60_000);

  it('reads a page title from its first heading', () => {
    expect(pageTitle('#\n')).toBeNull();
    expect(pageTitle('---\na: 1\n---\n\n# A [link](x) and `code`\n')).toBe('A link and code');
    expect(pageTitle('Intro\n\n# Later\n')).toBeNull();
  });
});
