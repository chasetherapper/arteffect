import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readConfig } from '../src/config.js';
import { DEFAULT_GITHUB, DEFAULT_TERMINAL } from '../src/settings.js';
import { Workspace } from '../src/workspace.js';
import { editTable, startViewer, tableRows, type Viewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

describe('viewer', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let viewer: Viewer;
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
    viewer = await startViewer(ws, { port: 0 });
  });
  afterEach(async () => {
    await viewer.close();
    await home.cleanup();
  });

  it('serves the app and lists exhibits with the content origin', async () => {
    const a = await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' } });
    const html = await (await fetch(`${viewer.url}/?view=classic`)).text();
    expect(html).toContain('<title>arteffect</title>');
    const list = await (await fetch(`${viewer.url}/api/exhibits`)).json();
    expect(list.contentOrigin).toBe(viewer.contentOrigin);
    expect(list.exhibits.map((x: { id: string }) => x.id)).toEqual([a.manifest.id]);
    const detail = await (await fetch(`${viewer.url}/api/exhibits/${a.manifest.id}`)).json();
    expect(detail.history).toHaveLength(1);
  });

  it('lets a browser keep the viewer page: a pane, the sidebar and the switcher ask only whether it changed', async () => {
    const url = viewer.url + '/?app=desktop&embed=1';
    const first = await fetch(url);
    const tag = first.headers.get('etag')!;
    expect(first.status).toBe(200);
    expect(tag).toMatch(/^"[0-9a-f]{16}-[0-9a-f]{12}"$/);
    expect(first.headers.get('cache-control')).toBe('no-cache');
    expect(await first.text()).toContain('<title>arteffect</title>');
    const again = await fetch(url, { headers: { 'if-none-match': tag } });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe('');
    // The policy still comes with it: the kept page must not be shown under an older one.
    expect(again.headers.get('content-security-policy')).toBe(first.headers.get('content-security-policy'));
    expect(again.headers.get('etag')).toBe(tag);
    // Another frame of the same build is the same page; a page from another build is sent whole.
    expect((await fetch(viewer.url + '/?app=desktop&embed=list', { headers: { 'if-none-match': tag } })).status).toBe(304);
    const stale = await fetch(url, { headers: { 'if-none-match': '"0000000000000000-000000000000"' } });
    expect(stale.status).toBe(200);
    expect(await stale.text()).toContain('<title>arteffect</title>');
    // The API is never kept.
    expect((await fetch(viewer.url + '/api/exhibits')).headers.get('cache-control')).toBe('no-store');
  });

  it('serves the desktop app\'s workbench page to browsers, and the single-page viewer to its frames', async () => {
    const res = await fetch(viewer.url + '/');
    const html = await res.text();
    expect(html).toContain('<iframe id="sidebar"');
    expect(html).toContain('src="terminal/terminal.js"');
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    const js = await fetch(viewer.url + '/terminal/terminal.js');
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toContain('javascript');
    expect((await fetch(viewer.url + '/terminal/fonts/Hack-Regular.ttf')).status).toBe(200);
    expect((await fetch(viewer.url + '/terminal/../package.json')).status).toBe(404);
    expect((await fetch(viewer.url + '/terminal/nope.js')).status).toBe(404);
    for (const q of ['?app=desktop&embed=1&host=browser', '?app=desktop&embed=list', '?view=classic']) {
      expect(await (await fetch(viewer.url + '/' + q)).text()).toContain('<title>arteffect</title>');
    }
  });

  it('shows Markdown, data and SVG the way the exhibit bar asks', async () => {
    const md = await ws.create({ name: 'Notes', type: 'markdown', files: { 'index.md': '# Hi <b>' } });
    const mdUrl = `${viewer.contentOrigin}/a/${md.manifest.id}/latest/`;
    expect(await (await fetch(mdUrl)).text()).toContain('<h1>Hi <b></h1>');
    expect(await (await fetch(mdUrl + '?view=source')).text()).toContain('<pre># Hi &lt;b&gt;</pre>');
    const data = await ws.create({ name: 'Rows', type: 'data', files: { 'data.json': '[{"plan":"Pro","n":3}]' } });
    const dataUrl = `${viewer.contentOrigin}/a/${data.manifest.id}/latest/`;
    const table = await (await fetch(dataUrl)).text();
    expect(table).toContain('<th>plan</th><th class="n">n</th>');
    expect(table).toContain('<td class="n">3</td>');
    expect(await (await fetch(dataUrl + '?view=raw')).text()).toContain('<pre>[{&quot;plan&quot;');
    const svg = await ws.create({ name: 'Dot', type: 'svg', files: { 'index.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>' } });
    const svgUrl = `${viewer.contentOrigin}/a/${svg.manifest.id}/latest/`;
    const svgPage = await (await fetch(svgUrl)).text();
    expect(svgPage).toContain('linear-gradient');
    // Inline, so each shape can be picked for a comment.
    expect(svgPage).toContain('<svg data-arteffect-root xmlns="http://www.w3.org/2000/svg"/>');
    // Every Picture shares one zoomable stage.
    expect(svgPage).toContain('id="stage"');
    const dark = await (await fetch(svgUrl + '?bg=dark')).text();
    expect(dark).toContain('background:#1b1b1a');
    const file = await fetch(svgUrl + 'index.svg');
    expect(file.headers.get('content-type')).toContain('image/svg+xml');
  });

  it('keeps binary model files intact and shows cad exhibits in the 3D viewer', async () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 0, 128]);
    const a = await ws.create({ name: 'Part', type: 'cad', entry: 'part.glb', files: { 'part.glb': bytes } });
    const read = await ws.read(a.manifest.id);
    expect(new Uint8Array(read.files['part.glb'] as Uint8Array)).toEqual(bytes);
    const base = `${viewer.contentOrigin}/a/${a.manifest.id}/latest/`;
    const file = await fetch(base + 'part.glb');
    expect(file.headers.get('content-type')).toBe('model/gltf-binary');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
    const page = await fetch(base);
    expect(await page.text()).toContain('data-entry="part.glb"');
    expect(page.headers.get('content-security-policy')).toContain("'wasm-unsafe-eval'");
    const three = await fetch(`${viewer.contentOrigin}/__arteffect/vendor/three/build/three.module.js`);
    expect(three.status).toBe(200);
    expect(three.headers.get('access-control-allow-origin')).toBe('*');
    expect((await fetch(`${viewer.contentOrigin}/__arteffect/vendor/occt/occt-import-js.wasm`)).headers.get('content-type')).toBe('application/wasm');
    expect((await fetch(`${viewer.contentOrigin}/__arteffect/vendor/three/package.json`)).status).toBe(404);
    expect((await fetch(`${viewer.contentOrigin}/__arteffect/vendor/three/build/../../../../package.json`)).status).toBe(404);
    await expect(ws.create({ name: 'Bad', type: 'cad', files: { 'part.dwg': 'x' }, entry: 'part.dwg' })).rejects.toThrow(/entry must be one of/);
    await expect(ws.home.patch(a.manifest.id, { edits: [{ path: 'part.glb', oldText: 'a', newText: 'b' }] })).rejects.toThrow(/binary/);
  });

  it('draws Mermaid diagrams, on their own and inside Markdown', async () => {
    const m = await ws.create({ name: 'Flow', type: 'mermaid', files: { 'diagram.mmd': 'flowchart LR\n  A-->B' } });
    const url = `${viewer.contentOrigin}/a/${m.manifest.id}/latest/`;
    const html = await (await fetch(url)).text();
    expect(html).toContain('<pre class="mermaid">flowchart LR\n  A--&gt;B</pre>');
    expect(html).toContain('/__arteffect/vendor/mermaid/mermaid.min.js');
    expect(await (await fetch(url + '?bg=dark')).text()).toContain("theme: 'dark'");
    expect(await (await fetch(url + '?view=source')).text()).toContain('<pre>flowchart LR');
    expect((await fetch(`${viewer.contentOrigin}/__arteffect/vendor/mermaid/mermaid.min.js`)).status).toBe(200);
    const md = await ws.create({ name: 'Doc', type: 'markdown', files: { 'index.md': '# Doc\n\n```mermaid\ngraph TD\n  A-->B\n```\n\n```js\nx\n```\n' } });
    const doc = await (await fetch(`${viewer.contentOrigin}/a/${md.manifest.id}/latest/`)).text();
    expect(doc).toContain('<pre class="mermaid">graph TD');
    expect(doc).toContain('language-js');
    const plain = await ws.create({ name: 'Plain', type: 'markdown', files: { 'index.md': '# Plain' } });
    expect(await (await fetch(`${viewer.contentOrigin}/a/${plain.manifest.id}/latest/`)).text()).not.toContain('mermaid.min.js');
  });

  it('reads tables from JSON and CSV', () => {
    expect(tableRows('d.csv', 'a,b\n1,"x, y"\n')).toEqual({ head: ['a', 'b'], rows: [['1', 'x, y']] });
    expect(tableRows('d.json', '{"rows":[[1,2],[3,4]]}')).toEqual({ head: ['1', '2'], rows: [['3', '4']] });
    expect(tableRows('d.json', '{"a":1}')).toBeNull();
    expect(tableRows('d.json', 'not json')).toBeNull();
  });

  it('writes table edits back into CSV, TSV and JSON, keeping what was not touched', () => {
    const csv = 'name,note,n\r\n"Acme","a, b",1\r\nGlobex,plain,2\r\n';
    const same = (t: string, f: string) => tableRows(f, t)!.rows.map((cells, i) => ({ from: i, cells }));
    expect(editTable('d.csv', csv, same(csv, 'd.csv'))).toBe(csv);
    const rows = same(csv, 'd.csv');
    rows[1].cells[1] = 'now "quoted", too';
    const out = editTable('d.csv', csv, [...rows, { cells: ['Initech', 'new', '3'] }]);
    expect(out).toBe('name,note,n\r\n"Acme","a, b",1\r\nGlobex,"now ""quoted"", too",2\r\nInitech,new,3\r\n');
    expect(tableRows('d.csv', out)!.rows[1]).toEqual(['Globex', 'now "quoted", too', '2']);
    // Removing a row drops just that line.
    expect(editTable('d.csv', csv, [{ from: 1, cells: ['Globex', 'plain', '2'] }])).toBe('name,note,n\r\nGlobex,plain,2\r\n');
    expect(editTable('d.tsv', 'a\tb\nx\ty', [{ from: 0, cells: ['x', 'y\tz'] }])).toBe('a\tb\nx\t"y\tz"');

    const json = '[\n    {"z": 1, "a": "x", "tags": ["t"], "ok": true},\n    {"z": 2, "a": "y"}\n]\n';
    const jrows = same(json, 'd.json');
    jrows[0].cells = ['10', 'x2', '["t","u"]', 'false'];
    const jout = editTable('d.json', json, [...jrows, { cells: ['3', 'w', '', ''] }]);
    const parsed = JSON.parse(jout);
    expect(Object.keys(parsed[0])).toEqual(['z', 'a', 'tags', 'ok']);
    expect(parsed[0]).toEqual({ z: 10, a: 'x2', tags: ['t', 'u'], ok: false });
    expect(parsed[1]).toEqual({ z: 2, a: 'y' });
    expect(parsed[2]).toEqual({ z: 3, a: 'w' });
    expect(jout.startsWith('[\n    {')).toBe(true);
    expect(jout.endsWith(']\n')).toBe(true);
    const wrapped = '{"title":"T","rows":[[\"k\",\"v\"],[\"a\",1]]}';
    expect(JSON.parse(editTable('d.json', wrapped, [{ from: 0, cells: ['a', '5'] }]))).toEqual({ title: 'T', rows: [['k', 'v'], ['a', 5]] });
    expect(() => editTable('d.json', '{"a":1}', [])).toThrow(/isn't a table/);
  });

  it('saves table edits from the viewer as a person, refusing stale ones', async () => {
    const a = await ws.create({ name: 'Seats', files: { 'data.csv': 'team,seats\n"Acme",40\nGlobex,12\n' } });
    const id = a.manifest.id;
    const src = await (await fetch(`${viewer.url}/api/exhibits/${id}/source`)).json();
    expect(src.table).toEqual({ head: ['team', 'seats'], rows: [['Acme', '40'], ['Globex', '12']] });
    const save = (body: unknown) => fetch(`${viewer.url}/api/exhibits/${id}/table`, { method: 'POST', headers: { 'x-arteffect': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const r = await save({ baseVersion: src.version, name: 'chase', rows: [{ from: 0, cells: ['Acme', '41'] }, { from: 1, cells: ['Globex', '12'] }] });
    expect(r.status).toBe(200);
    // Reload: the value is there, the untouched quoting too, and history credits the person.
    const read = await ws.read(id);
    expect(read.files['data.csv']).toBe('team,seats\n"Acme",41\nGlobex,12\n');
    const detail = await (await fetch(`${viewer.url}/api/exhibits/${id}`)).json();
    expect(detail.history[0]).toMatchObject({ agent: 'person:chase', handEdit: true });
    expect(detail.capabilities.handEdit).toBe(true);
    const stale = await save({ baseVersion: src.version, rows: [{ from: 0, cells: ['Acme', '1'] }] });
    expect(stale.status).toBe(409);
    const conflict = await stale.json();
    expect(conflict).toMatchObject({ error: 'conflict', latest: read.version, table: { rows: [['Acme', '41'], ['Globex', '12']] } });
    expect((await save({ baseVersion: read.version, rows: [{ cells: [1] }] })).status).toBe(400);
  });

  it('serves exhibit files on a separate origin with a strict CSP', async () => {
    expect(new URL(viewer.contentOrigin).port).not.toBe(new URL(viewer.url).port);
    const a = await ws.create({
      name: 'Dash',
      type: 'html',
      files: { 'index.html': '<h1>Dash</h1>', 'data/x.json': '[1]' },
      data: { x: 'data/x.json' },
      permissions: { network: ['cdn.jsdelivr.net'] },
    });
    const res = await fetch(`${viewer.contentOrigin}/a/${a.manifest.id}/${a.version}/`);
    expect(await res.text()).toBe('<h1>Dash</h1>');
    const csp = res.headers.get('content-security-policy')!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain('https://cdn.jsdelivr.net');
    const data = await fetch(`${viewer.contentOrigin}/a/${a.manifest.id}/latest/data/x.json`);
    expect(data.headers.get('content-type')).toContain('application/json');
    expect(await data.text()).toBe('[1]');
    expect((await fetch(`${viewer.contentOrigin}/a/${a.manifest.id}/latest/nope.js`)).status).toBe(404);
  });

  it('renders Markdown, serves old versions and diffs', async () => {
    const a = await ws.create({ name: 'Notes', type: 'markdown', files: { 'index.md': '# Title\n\nOne' } });
    const b = await ws.home.patch(a.manifest.id, { edits: [{ path: 'index.md', oldText: 'One', newText: 'Two' }] });
    const latest = await (await fetch(`${viewer.contentOrigin}/a/${a.manifest.id}/latest/`)).text();
    expect(latest).toContain('<h1>Title</h1>');
    expect(latest).toContain('<p>Two</p>');
    const old = await (await fetch(`${viewer.contentOrigin}/a/${a.manifest.id}/${a.version.slice(0, 8)}/`)).text();
    expect(old).toContain('<p>One</p>');
    const { diff } = await (await fetch(`${viewer.url}/api/exhibits/${a.manifest.id}/diff?from=${a.version}&to=${b.version}`)).json();
    expect(diff).toContain('+Two');
  });

  it('reads and saves app settings, ignoring unknown keys', async () => {
    const get = async () => (await fetch(`${viewer.url}/api/settings`)).json();
    expect(await get()).toEqual({ notify: { replies: true, exhibits: true, badge: true, agents: true }, terminal: DEFAULT_TERMINAL, github: DEFAULT_GITHUB });
    const save = (body: unknown, headers: Record<string, string> = { 'x-arteffect': '1' }) =>
      fetch(`${viewer.url}/api/settings`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    expect((await save({ notify: { badge: false } }, {})).status).toBe(403);
    const res = await save({ notify: { badge: false, replies: 'no', sneaky: true }, other: 1 });
    expect(await res.json()).toEqual({ notify: { replies: true, exhibits: true, badge: false, agents: true }, terminal: DEFAULT_TERMINAL, github: DEFAULT_GITHUB });
    expect(await get()).toEqual({ notify: { replies: true, exhibits: true, badge: false, agents: true }, terminal: DEFAULT_TERMINAL, github: DEFAULT_GITHUB });
  });

  it('reads and saves the settings that used to be config-only, and experiments', async () => {
    const get = async () => (await fetch(`${viewer.url}/api/app-config`)).json();
    const save = (path: string, body: unknown) =>
      fetch(`${viewer.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
    const first = await get();
    expect(first).toMatchObject({ defaultStore: 'repo', commentsOnBranch: null });
    expect(first.experiments.map((e: { id: string }) => e.id)).toContain('wake-stopped');
    expect(await (await save('/api/app-config', { defaultStore: 'home', commentsOnBranch: false })).json()).toMatchObject({ defaultStore: 'home', commentsOnBranch: false });
    expect(readConfig()).toMatchObject({ defaultStore: 'home', commentsOnBranch: false });
    await save('/api/app-config', { defaultStore: 'repo', commentsOnBranch: null });
    expect(readConfig().defaultStore).toBeUndefined();
    expect(readConfig().commentsOnBranch).toBeUndefined();
    expect((await save('/api/app-config', { defaultStore: 'cloud' })).status).toBe(400);
    const on = await (await save('/api/experiments', { id: 'wake-window', on: true })).json();
    expect(on.experiments.find((e: { id: string }) => e.id === 'wake-window').on).toBe(true);
    expect((await save('/api/experiments', { id: 'nope', on: true })).status).toBe(404);
  });

  it('makes a new project: a folder with git init, in the library with no exhibits yet', async () => {
    const make = (body: unknown) =>
      fetch(`${viewer.url}/api/projects/create`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
    const parent = join(home.dir, 'Code');
    const res = await make({ name: 'kite', parent });
    expect(res.status).toBe(200);
    const made = await res.json();
    expect(made.path).toBe(realpathSync(join(parent, 'kite')));
    expect(existsSync(join(parent, 'kite', '.git'))).toBe(true);
    expect(made.repos.map((r: { name: string }) => r.name)).toContain('kite');
    // Made again, it's the same repo, still there.
    expect((await make({ name: 'kite', parent })).status).toBe(200);
    expect((await make({ name: '../up', parent })).status).toBe(400);
    expect((await make({ name: '', parent })).status).toBe(400);
    mkdirSync(join(parent, 'full'));
    writeFileSync(join(parent, 'full', 'x.txt'), 'x');
    const full = await make({ name: 'full', parent });
    expect(full.status).toBe(400);
    expect((await full.json()).error).toMatch(/isn’t empty/);
  });

  it('offers the repo of a shell as a New exhibit folder before it has exhibits', async () => {
    const repo = join(home.dir, 'phoenix');
    mkdirSync(repo);
    execFileSync('git', ['init', '-q'], { cwd: repo });
    const top = realpathSync(repo);
    const folders = async () => ((await (await fetch(`${viewer.url}/api/new`)).json()).folders as { path: string }[]).map((f) => f.path);
    expect(await folders()).not.toContain(top);
    const res = await fetch(`${viewer.url}/api/workbench/panes`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify({ panes: [{ pane: 1, title: 'fish', pids: [], repo: top }, { pane: 2, title: 'ssh', pids: [], repo: '/srv/elsewhere', host: 'box' }] }) });
    expect(res.status).toBe(200);
    const after = await folders();
    expect(after).toContain(top);
    // A shell on an SSH host is in a repo over there, not here.
    expect(after).not.toContain('/srv/elsewhere');
    // Loose stays last.
    expect(after[after.length - 1]).toBe('');
  });

  it('pushes a change event when an exhibit is edited', async () => {
    const a = await ws.create({ name: 'Live', type: 'html', files: { 'index.html': 'v1' } });
    const res = await fetch(`${viewer.url}/api/events`);
    const reader = res.body!.getReader();
    await reader.read(); // hello
    await new Promise((r) => setTimeout(r, 100));
    await ws.home.patch(a.manifest.id, { writes: [{ path: 'index.html', content: 'v2' }] });
    let text = '';
    const deadline = Date.now() + 3000;
    while (!text.includes('event: changed') && Date.now() < deadline) {
      const { value } = await reader.read();
      text += new TextDecoder().decode(value);
    }
    expect(text).toContain('event: changed');
    expect(text).toContain(a.manifest.id);
    await reader.cancel();
  });

  it('sends the workbench shells and their agents\' states to every page, without their processes (D47)', async () => {
    const post = (body: unknown) => fetch(`${viewer.url}/api/workbench/panes`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
    // The workbench's own stream keeps the report alive; a plain page listens.
    const wb = await fetch(`${viewer.url}/api/events?workbench=1`);
    const res = await fetch(`${viewer.url}/api/events`);
    const reader = res.body!.getReader();
    await reader.read();
    await new Promise((r) => setTimeout(r, 100));
    const status = { state: 'waiting', since: 1700000000000, message: 'Allow git push?', bogus: 1 };
    expect((await post({ panes: [{ pane: 4, title: 'claude', pids: [4242], agent: 'Claude Code', status }, { pane: 5, title: 'fish', pids: [], status: { state: 'nope' } }] })).status).toBe(200);
    let text = '';
    const deadline = Date.now() + 3000;
    while (!text.includes('event: workbench') && Date.now() < deadline) text += new TextDecoder().decode((await reader.read()).value);
    const data = JSON.parse(text.split('event: workbench\ndata: ')[1].split('\n')[0]);
    expect(data.panes).toEqual([
      { pane: 4, title: 'claude', agent: 'Claude Code', status: { state: 'waiting', since: 1700000000000, message: 'Allow git push?' } },
      { pane: 5, title: 'fish' },
    ]);
    await reader.cancel();
    // A page that connects later gets the current report straight away.
    const late = (await fetch(`${viewer.url}/api/events`)).body!.getReader();
    let first = '';
    while (!first.includes('event: workbench') && Date.now() < deadline + 3000) first += new TextDecoder().decode((await late.read()).value);
    expect(first).toContain('"agent":"Claude Code"');
    expect(first).not.toContain('4242');
    await late.cancel();
    await wb.body!.cancel();
  });

  it('pushes a change event when a new exhibit is created in an empty store', async () => {
    const res = await fetch(`${viewer.url}/api/events`);
    const reader = res.body!.getReader();
    await reader.read();
    await new Promise((r) => setTimeout(r, 100));
    await ws.create({ name: 'First', type: 'markdown', files: { 'index.md': '# First' } });
    let text = '';
    const deadline = Date.now() + 3000;
    while (!text.includes('event: changed') && Date.now() < deadline) {
      const { value } = await reader.read();
      text += new TextDecoder().decode(value);
    }
    expect(text).toContain('event: changed');
    await reader.cancel();
  });
});
