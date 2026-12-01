import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { parseCanvas } from '../src/manifest.js';
import { Workspace } from '../src/workspace.js';
import { addComment, listFeedback, updateThread } from '../src/comments.js';
import { createServer, formatThread } from '../src/mcp.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { tempHome, tempRepo } from './helpers.js';

const canvasJson = (boards: { id: string; file: string; x?: number }[]) =>
  JSON.stringify({ pages: [{ id: 'main', name: 'Main', artboards: boards.map((b) => ({ name: b.id, width: 400, height: 300, y: 0, x: 0, ...b })) }] });
const canvasFiles = () => ({ 'canvas.json': canvasJson([{ id: 'home', file: 'boards/home.html' }]), 'boards/home.html': '<h1>Home</h1>' });

describe('canvas exhibits', () => {
  it('validates pages, artboards and their files', () => {
    expect(parseCanvas(canvasJson([{ id: 'a', file: 'a.html' }]), { 'a.html': 'x' }).pages[0].artboards[0]).toMatchObject({ id: 'a', x: 0, width: 400 });
    expect(() => parseCanvas(canvasJson([{ id: 'a', file: 'missing.html' }]), {})).toThrow(/missing file/);
    expect(() => parseCanvas(canvasJson([{ id: 'a', file: 'a.html' }, { id: 'a', file: 'a.html' }]), { 'a.html': '' })).toThrow(/Duplicate artboard/);
    expect(() => parseCanvas('{"pages":[]}', {})).toThrow();
    expect(() => parseCanvas('nope', {})).toThrow(/not valid JSON/);
  });

  it('reads an artboard\'s interactive flag', () => {
    const one = (extra: Record<string, unknown>) => parseCanvas(JSON.stringify({ pages: [{ id: 'p', name: 'P', artboards: [{ id: 'a', name: 'A', file: 'a.html', ...extra }] }] }), { 'a.html': '' }).pages[0].artboards[0];
    expect(one({}).interactive).toBeUndefined();
    expect(one({ interactive: true }).interactive).toBe(true);
    expect(one({ interactive: false }).interactive).toBe(false);
    expect(() => one({ interactive: 'yes' })).toThrow();
  });

  it('reads artboard and page controls, and rejects bad ones', () => {
    const withControls = (controls: unknown, page?: unknown) =>
      JSON.stringify({ pages: [{ id: 'main', name: 'Main', ...(page ? { controls: page } : {}), artboards: [{ id: 'a', name: 'A', file: 'a.html', controls }] }] });
    const files = { 'a.html': '' };
    const c = parseCanvas(withControls(['replay', 'pause', 'theme', { id: 'next', label: 'Next step', icon: 'arrow-right' }, { id: 'billing', label: 'Billing', options: ['Monthly', 'Yearly'] }], ['theme']), files);
    expect(c.pages[0].controls).toEqual(['theme']);
    expect(c.pages[0].artboards[0].controls).toHaveLength(5);
    // Saved back as read (a move rewrites canvas.json from the parsed copy).
    expect(JSON.parse(JSON.stringify(c)).pages[0].artboards[0].controls[3]).toEqual({ id: 'next', label: 'Next step', icon: 'arrow-right' });
    expect(() => parseCanvas(withControls(['replay', 'replay']), files)).toThrow(/Duplicate control "replay"/);
    expect(() => parseCanvas(withControls([{ id: 'pause', label: 'Pause' }]), files)).toThrow(/built in/);
    expect(() => parseCanvas(withControls([{ id: 'expand', label: 'Big' }]), files)).toThrow(/built in/);
    expect(() => parseCanvas(withControls([{ id: 'x', label: 'X', toggle: true, options: ['a', 'b'] }]), files)).toThrow(/toggle or has options/);
    expect(() => parseCanvas(withControls(['zoom']), files)).toThrow();
  });

  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
  });
  afterEach(() => home.cleanup());

  it('creates a canvas and rejects a patch that breaks it', async () => {
    const c = await ws.create({ name: 'UI', type: 'canvas', files: canvasFiles() });
    expect(c.manifest.entry).toBe('canvas.json');
    await expect(ws.home.patch(c.manifest.id, { deletes: ['boards/home.html'] })).rejects.toThrow(/missing file/);
  });

  it('stores comment threads, replies and status without new exhibit versions', async () => {
    const c = await ws.create({ name: 'UI', type: 'canvas', files: canvasFiles() });
    const t = await addComment(ws, c.manifest.id, { body: 'Make the header darker', author: { kind: 'person', name: 'chase' }, anchor: { page: 'main', artboard: 'home', x: 0.5, y: 0.1 } });
    expect(t).toMatchObject({ status: 'open', version: c.version });
    expect(await listFeedback(ws)).toHaveLength(1);
    const done = await updateThread(ws, c.manifest.id, t.id, { author: { kind: 'agent', name: 'claude' }, body: 'Darkened it', status: 'addressed' });
    expect(done.status).toBe('addressed');
    expect(done.addressedIn).toBe(c.version);
    expect(done.messages.map((m) => m.body)).toEqual(['Make the header darker', 'Darkened it']);
    expect(await listFeedback(ws)).toHaveLength(0);
    expect(await listFeedback(ws, { status: 'all' })).toHaveLength(1);
    expect(await ws.home.history(c.manifest.id)).toHaveLength(1);
  });

  it('moves comments with the exhibit', async () => {
    const repo = await tempRepo();
    try {
      const w = await Workspace.open({ repoPath: repo.dir });
      const c = await w.create({ name: 'UI', type: 'canvas', files: canvasFiles(), store: 'home' });
      await addComment(w, c.manifest.id, { body: 'hi', author: { kind: 'person', name: 'chase' } });
      await w.move(c.manifest.id, 'repo');
      expect((await w.repo!.comments(c.manifest.id)).map((t) => t.messages[0].body)).toEqual(['hi']);
    } finally {
      await repo.cleanup();
    }
  });

  it('lets an agent read and answer feedback over MCP', async () => {
    const c = await ws.create({ name: 'UI', type: 'canvas', files: canvasFiles() });
    const t = await addComment(ws, c.manifest.id, { body: 'Add a footer', author: { kind: 'person', name: 'chase' }, anchor: { page: 'main', artboard: 'home' } });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer().connect(a);
    const client = new Client({ name: 'agent', version: '1' });
    await client.connect(b);
    const list = (await client.callTool({ name: 'exhibit_feedback_list', arguments: {} })) as any;
    expect(list.content[0].text).toContain('Add a footer');
    expect(list.content[0].text).toContain('artboard home');
    const reply = (await client.callTool({ name: 'exhibit_feedback_reply', arguments: { id: c.manifest.id, thread: t.id, body: 'Added', status: 'addressed', agent: 'claude-code' } })) as any;
    expect(reply.isError).toBeFalsy();
    expect((await ws.home.comments(c.manifest.id))[0].messages[1]).toMatchObject({ author: { kind: 'agent', name: 'claude-code' }, body: 'Added' });
    await client.close();
  });
});

describe('viewer writes', () => {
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

  const post = (path: string, body: unknown, headers: Record<string, string> = { 'x-arteffect': '1', 'content-type': 'application/json' }) =>
    fetch(viewer.url + path, { method: 'POST', headers, body: JSON.stringify(body) });

  it('rejects writes without the custom header, as a cross-site form post would be', async () => {
    const c = await ws.create({ name: 'UI', type: 'canvas', files: canvasFiles() });
    expect((await post(`/api/exhibits/${c.manifest.id}/comments`, { body: 'x' }, { 'content-type': 'text/plain' })).status).toBe(403);
    expect((await post(`/api/exhibits/${c.manifest.id}/comments`, { body: 'x' }, { 'x-arteffect': '1', 'content-type': 'application/json', origin: 'https://evil.example' })).status).toBe(403);
    expect(await ws.home.comments(c.manifest.id)).toHaveLength(0);
  });

  it('saves artboard moves as a new version and returns the canvas', async () => {
    const c = await ws.create({ name: 'UI', type: 'canvas', files: canvasFiles() });
    const r = await post(`/api/exhibits/${c.manifest.id}/layout`, { moves: [{ artboard: 'home', x: 520.4, y: -40 }], name: 'chase' });
    expect(r.status).toBe(200);
    const detail = await (await fetch(`${viewer.url}/api/exhibits/${c.manifest.id}`)).json();
    expect(detail.canvas.pages[0].artboards[0]).toMatchObject({ x: 520, y: -40 });
    expect(detail.history[0]).toMatchObject({ summary: 'Move home', agent: 'person:chase' });
    const old = await (await fetch(`${viewer.url}/api/exhibits/${c.manifest.id}?version=${c.version}`)).json();
    expect(old.canvas.pages[0].artboards[0].x).toBe(0);
  });

  it('adds comments and replies from the viewer', async () => {
    const c = await ws.create({ name: 'UI', type: 'canvas', files: canvasFiles() });
    const { thread } = await (await post(`/api/exhibits/${c.manifest.id}/comments`, { body: 'Bigger title', anchor: { page: 'main', artboard: 'home', x: 2, y: 0.25 } })).json();
    expect(thread.anchor).toEqual({ page: 'main', artboard: 'home', x: 1, y: 0.25 });
    await post(`/api/exhibits/${c.manifest.id}/comments/${thread.id}`, { status: 'resolved' });
    const detail = await (await fetch(`${viewer.url}/api/exhibits/${c.manifest.id}`)).json();
    expect(detail.comments[0].status).toBe('resolved');
  });

  it('saves a person\'s edit to Markdown as a version, and refuses one written against an old version', async () => {
    const md = await ws.create({ name: 'Notes', type: 'markdown', files: { 'index.md': '# One' } });
    const src = await (await fetch(`${viewer.url}/api/exhibits/${md.manifest.id}/source`)).json();
    expect(src).toEqual({ path: 'index.md', version: md.version, content: '# One' });
    const ok = await post(`/api/exhibits/${md.manifest.id}/source`, { content: '# Two', baseVersion: src.version, name: 'chase' });
    expect(ok.status).toBe(200);
    const detail = await (await fetch(`${viewer.url}/api/exhibits/${md.manifest.id}`)).json();
    expect(detail.history[0]).toMatchObject({ summary: 'Edit index.md by hand', agent: 'person:chase' });
    const stale = await post(`/api/exhibits/${md.manifest.id}/source`, { content: '# Three', baseVersion: src.version });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: 'conflict', latest: (await ok.json()).version, content: '# Two' });
    const html = await ws.create({ name: 'Page', type: 'html', files: { 'index.html': 'x' } });
    expect((await post(`/api/exhibits/${html.manifest.id}/source`, { content: 'y', baseVersion: html.version })).status).toBe(400);
    expect((await post(`/api/exhibits/${md.manifest.id}/source`, { content: 'y', baseVersion: src.version }, { 'content-type': 'application/json' })).status).toBe(403);
  });

  it('pins comments to a face or edge of a 3D model and tells the agent where', async () => {
    const c = await ws.create({ name: 'Part', type: 'cad', entry: 'part.step', files: { 'part.step': 'ISO-10303-21;' } });
    const page = await (await fetch(`${viewer.contentOrigin}/a/${c.manifest.id}/latest/?inspect=1`)).text();
    expect(page).not.toContain('inspect.js');
    const model = { part: 'plate', face: 3, point: [104.6401, 28.9, 20], normal: [0, 0, 1], file: 'part.step', extra: 'dropped' };
    const { thread } = await (await post(`/api/exhibits/${c.manifest.id}/comments`, { body: 'Chamfer this', anchor: { x: 0.4, y: 0.6, model } })).json();
    expect(thread.anchor.model).toEqual({ part: 'plate', face: 3, point: [104.64, 28.9, 20], normal: [0, 0, 1], file: 'part.step' });
    const edge = { part: 'plate', point: [1, 0, 0], edge: [[0, 0, 0], [180, 0, 0]], face: -1 };
    const e = await (await post(`/api/exhibits/${c.manifest.id}/comments`, { body: 'Round this', anchor: { x: 0.1, y: 0.1, model: edge } })).json();
    expect(e.thread.anchor.model).toEqual({ part: 'plate', point: [1, 0, 0], edge: [[0, 0, 0], [180, 0, 0]] });
    const bad = await (await post(`/api/exhibits/${c.manifest.id}/comments`, { body: 'x', anchor: { model: { part: 'a', point: [1, 'x', 2] } } })).json();
    expect(bad.thread.anchor.model).toBeUndefined();
    const text = (await listFeedback(ws)).filter((t) => t.exhibit.id === c.manifest.id).map(formatThread).join('\n');
    expect(text).toContain('On face 3 of part "plate" in part.step');
    expect(text).toContain('Point: (104.64, 28.9, 20), normal (0, 0, 1)');
    expect(text).toContain('Edge: (0, 0, 0) to (180, 0, 0)');
  });

  it('pins comments to an element and hands its selector and HTML to the agent', async () => {
    const c = await ws.create({ name: 'UI', type: 'canvas', files: canvasFiles() });
    const plain = await (await fetch(`${viewer.contentOrigin}/a/${c.manifest.id}/latest/boards/home.html`)).text();
    expect(plain).not.toContain('inspect.js');
    const inspected = await (await fetch(`${viewer.contentOrigin}/a/${c.manifest.id}/latest/boards/home.html?inspect=1`)).text();
    expect(inspected).toContain('<script src="/__arteffect/inspect.js?v=');
    const js = await fetch(`${viewer.contentOrigin}/__arteffect/inspect.js`);
    expect(js.headers.get('content-type')).toContain('javascript');
    const code = await js.text();
    expect(code).toContain("type: 'pick'");
    // Board controls: stock ones run in here, custom ones go to the board's window.arteffectControls.
    expect(code).toContain('arteffectControls');
    // It tells the viewer whether the page has anything to press or type into.
    expect(code).toContain("type: 'interactive'");
    expect(() => new Function(code)).not.toThrow();
    const element = { selector: 'body > h1', tag: 'h1', text: 'Home', html: '<h1>Home</h1>' + 'x'.repeat(5000), file: 'boards/home.html', extra: 'dropped' };
    const { thread } = await (await post(`/api/exhibits/${c.manifest.id}/comments`, { body: 'Bigger title', anchor: { page: 'main', artboard: 'home', x: 0.2, y: 0.1, element } })).json();
    expect(thread.anchor.element).toMatchObject({ selector: 'body > h1', tag: 'h1', text: 'Home', file: 'boards/home.html' });
    expect(thread.anchor.element.extra).toBeUndefined();
    expect(thread.anchor.element.html.length).toBeLessThanOrEqual(2000);
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer().connect(a);
    const client = new Client({ name: 'agent', version: '1' });
    await client.connect(b);
    const text = ((await client.callTool({ name: 'exhibit_feedback_list', arguments: {} })) as any).content[0].text;
    expect(text).toContain('On h1 "Home" in boards/home.html');
    expect(text).toContain('Selector: body > h1');
    expect(text).toContain('HTML: <h1>Home</h1>');
    await client.close();
  });
});
