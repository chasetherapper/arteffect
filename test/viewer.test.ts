import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Workspace } from '../src/workspace.js';
import { startViewer, tableRows, type Viewer } from '../src/viewer/server.js';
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
    const html = await (await fetch(viewer.url)).text();
    expect(html).toContain('<title>arteffect</title>');
    const list = await (await fetch(`${viewer.url}/api/exhibits`)).json();
    expect(list.contentOrigin).toBe(viewer.contentOrigin);
    expect(list.exhibits.map((x: { id: string }) => x.id)).toEqual([a.manifest.id]);
    const detail = await (await fetch(`${viewer.url}/api/exhibits/${a.manifest.id}`)).json();
    expect(detail.history).toHaveLength(1);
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
    expect(await get()).toEqual({ notify: { replies: true, exhibits: true, badge: true } });
    const save = (body: unknown, headers: Record<string, string> = { 'x-arteffect': '1' }) =>
      fetch(`${viewer.url}/api/settings`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    expect((await save({ notify: { badge: false } }, {})).status).toBe(403);
    const res = await save({ notify: { badge: false, replies: 'no', sneaky: true }, other: 1 });
    expect(await res.json()).toEqual({ notify: { replies: true, exhibits: true, badge: false } });
    expect(await get()).toEqual({ notify: { replies: true, exhibits: true, badge: false } });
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
