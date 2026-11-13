import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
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
