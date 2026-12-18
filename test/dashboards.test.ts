import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { request } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { codexServers, fileSecretStore, foundInAgents, listServers, parseTarget, guessName, readConnections, resetSecretStore, saveServer, secretStore } from '../src/connections.js';
import { parseEvery } from '../src/every.js';
import { answerOf, toolAllowed } from '../src/mcp-client.js';
import { tempHome } from './helpers.js';

const FAKE = fileURLToPath(new URL('./fixtures/mcp/fake-server.mjs', import.meta.url));
const PAGE = '<!doctype html><html><head><title>Queue</title></head><body><script>arteffect.live("data/queue.json", function (d) { document.body.dataset.calls = d.calls })</script></body></html>';
const source = (over: Record<string, unknown> = {}) => ({ file: 'data/queue.json', server: 'queue', tool: 'list_items', arguments: { limit: 2 }, every: '30s', ...over });

describe('every', () => {
  it('reads intervals between 10 seconds and a day, and "open"', () => {
    expect(parseEvery('30s')).toBe(30_000);
    expect(parseEvery('5m')).toBe(300_000);
    expect(parseEvery('1h')).toBe(3_600_000);
    expect(parseEvery('open')).toBe(0);
    expect(parseEvery('5s')).toBeUndefined();
    expect(parseEvery('25h')).toBeUndefined();
    expect(parseEvery('soon')).toBeUndefined();
  });
});

describe('connections', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => {
    home = await tempHome();
    resetSecretStore(fileSecretStore(join(home.dir, 'secrets.json')));
  });
  afterEach(async () => {
    resetSecretStore();
    await home.cleanup();
  });

  it('reads a typed URL or command line', () => {
    expect(parseTarget('https://mcp.example.com/mcp')).toEqual({ url: 'https://mcp.example.com/mcp' });
    expect(parseTarget('npx -y "@acme/queue mcp" --port 3')).toEqual({ command: 'npx', args: ['-y', '@acme/queue mcp', '--port', '3'] });
    expect(guessName({ url: 'https://mcp.linear.app/mcp' })).toBe('linear');
  });

  it('keeps secrets out of the config file', () => {
    saveServer({ name: 'queue', command: 'node', args: ['q.js'] }, { env: { TOKEN: 'shh' } });
    expect(JSON.stringify(readConnections())).not.toContain('shh');
    expect(secretStore().get('queue').env).toEqual({ TOKEN: 'shh' });
    expect(listServers().map((s) => s.name)).toEqual(['queue']);
  });

  it("finds servers in Claude Code's and Codex's settings, once each, without changing them", async () => {
    const agentHome = await mkdtemp(join(tmpdir(), 'arteffect-agents-'));
    try {
      const claude = JSON.stringify({
        mcpServers: { linear: { type: 'http', url: 'https://mcp.linear.app/mcp' } },
        projects: { '/x': { mcpServers: { queue: { command: 'bd-mcp', args: ['--queue', 'demo'], env: { BEADS_TOKEN: 't' } } } } },
      });
      await writeFile(join(agentHome, '.claude.json'), claude);
      await mkdir(join(agentHome, '.codex'));
      await writeFile(
        join(agentHome, '.codex', 'config.toml'),
        ['model = "x"', '[mcp_servers.linear]', 'url = "https://mcp.linear.app/mcp/"', '', '[mcp_servers.docs]', 'command = "npx"', "args = ['-y', 'docs-mcp'] # comment", '[mcp_servers.docs.env]', 'KEY = "v"', '[mcp_servers.old]', 'command = "x"', 'enabled = false'].join('\n'),
      );
      const found = foundInAgents(agentHome);
      expect(found.map((f) => [f.name, f.from])).toEqual([
        ['linear', 'Claude Code, Codex'],
        ['queue', 'Claude Code'],
        ['docs', 'Codex'],
      ]);
      expect(found[2]).toMatchObject({ command: 'npx', args: ['-y', 'docs-mcp'], env: { KEY: 'v' } });
      expect(codexServers('[mcp_servers."a b"]\nurl = "https://a"')).toEqual([expect.objectContaining({ name: 'a b', url: 'https://a' })]);
    } finally {
      await rm(agentHome, { recursive: true, force: true });
    }
  });

  it('only calls read-only tools unless the person turns one on', () => {
    const s = { name: 'q', command: 'x' };
    expect(toolAllowed(s, 'list', true)).toBe(true);
    expect(toolAllowed(s, 'close', false)).toBe(false);
    expect(toolAllowed({ ...s, tools: { close: true } }, 'close', false)).toBe(true);
    expect(toolAllowed({ ...s, tools: { list: false } }, 'list', true)).toBe(false);
  });

  it('turns a tool answer into the file', () => {
    expect(answerOf({ structuredContent: { items: [1, 2] } })).toEqual({ content: '{\n  "items": [\n    1,\n    2\n  ]\n}\n', count: 2 });
    expect(answerOf({ content: [{ type: 'text', text: 'hello' }] }).content).toBe('hello');
  });
});

describe('live dashboards', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let viewer: Viewer;
  beforeEach(async () => {
    home = await tempHome();
    resetSecretStore(fileSecretStore(join(home.dir, 'secrets.json')));
    ws = await Workspace.open();
    viewer = await startViewer(ws, { port: 0, live: false });
  });
  afterEach(async () => {
    await viewer.close();
    resetSecretStore();
    await home.cleanup();
  });

  const post = (path: string, body: unknown = {}) =>
    fetch(`${viewer.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const get = (path: string) => fetch(`${viewer.url}${path}`).then((r) => r.json());
  const dashboard = (sources = [source()]) =>
    ws.create({ name: 'Queue', files: { 'index.html': PAGE, ...Object.fromEntries(sources.map((s) => [s.file, '{}'])), 'data/queue.json': '{"calls":0}' }, dataSources: sources });
  const addQueue = () => post('/api/connections', { line: `${process.execPath} ${FAKE}`, name: 'queue' });

  it('rejects an interval it cannot keep', async () => {
    await expect(dashboard([source({ every: '2s' })])).rejects.toThrow(/every/);
  });

  it("asks once, then calls the tool itself and serves the answer as the data file", async () => {
    const a = await dashboard();
    const id = a.manifest.id;
    // A dashboard says it's live in the library.
    expect((await ws.list()).find((x) => x.id === id)?.live).toBe(true);

    // No server yet.
    let st = await get(`/api/dashboards/${id}`);
    expect(st).toMatchObject({ live: true, every: '30s', sources: [{ state: 'missing' }] });

    expect((await addQueue()).status).toBe(200);
    st = await get(`/api/dashboards/${id}`);
    expect(st.sources[0].state).toBe('allow');
    // Not allowed yet: the page still gets the saved file.
    expect(await (await fetch(`${viewer.contentOrigin}/a/${id}/latest/data/queue.json`)).text()).toBe('{"calls":0}');

    st = (await post(`/api/dashboards/${id}/allow`)).body;
    st = (await post(`/api/dashboards/${id}/fetch`)).body;
    expect(st.sources[0]).toMatchObject({ state: 'live', seq: expect.any(Number) });
    const firstSeq = st.sources[0].seq;
    const served = await fetch(`${viewer.contentOrigin}/a/${id}/latest/data/queue.json`);
    expect(served.headers.get('cache-control')).toBe('no-store');
    const data = await served.json();
    expect(data).toMatchObject({ items: [{ id: 'q-1' }, { id: 'q-2' }] });
    expect(data.calls).toBeGreaterThanOrEqual(1);

    // The page gets the live helper.
    const html = await (await fetch(`${viewer.contentOrigin}/a/${id}/latest/index.html`)).text();
    expect(html).toMatch(/<head><script>\(function\(\)\{if\(window\.arteffect&&window\.arteffect\.live\)/);

    // Update now calls it again; a changed answer bumps seq.
    st = (await post(`/api/dashboards/${id}/fetch`)).body;
    expect(st.sources[0].seq).toBeGreaterThan(firstSeq);

    // Save snapshot makes a version with the live answer the page sees.
    const live = await (await fetch(`${viewer.contentOrigin}/a/${id}/latest/data/queue.json`)).text();
    const snap = await post(`/api/dashboards/${id}/snapshot`);
    expect(snap.status).toBe(200);
    const saved = await ws.read(id);
    expect(saved.version).toBe(snap.body.version);
    expect(String(saved.files['data/queue.json'])).toBe(live);
    // An older version keeps its own saved file.
    expect(await (await fetch(`${viewer.contentOrigin}/a/${id}/${a.version}/data/queue.json`)).text()).toBe('{"calls":0}');
  }, 30_000);

  it('passes saved secrets to the server, pauses, and changes the interval', async () => {
    saveServer({ name: 'queue', command: process.execPath, args: [FAKE] }, { env: { FAKE_TOKEN: 'from-keychain' } });
    const id = (await dashboard()).manifest.id;
    await post(`/api/dashboards/${id}/allow`);
    await post(`/api/dashboards/${id}/fetch`);
    const data = await (await fetch(`${viewer.contentOrigin}/a/${id}/latest/data/queue.json`)).json();
    expect(data.token).toBe('from-keychain');

    let st = (await post(`/api/dashboards/${id}/pause`, { paused: true })).body;
    expect(st.paused).toBe(true);
    st = (await post(`/api/dashboards/${id}/every`, { every: '5m' })).body;
    expect(st).toMatchObject({ every: '5m', defaultEvery: '30s', paused: false });
    expect((await post(`/api/dashboards/${id}/every`, { every: '1s' })).status).toBe(400);
  }, 30_000);

  it("won't call a tool that changes things, or one that fails, and says why", async () => {
    await addQueue();
    const id = (await dashboard([source(), source({ file: 'data/close.json', tool: 'close_item', arguments: { id: 'q-1' } }), source({ file: 'data/broken.json', tool: 'broken', arguments: {} })])).manifest.id;
    await post(`/api/dashboards/${id}/allow`);
    const st = (await post(`/api/dashboards/${id}/fetch`)).body;
    const by = Object.fromEntries(st.sources.map((s: { file: string }) => [s.file, s]));
    expect(by['data/queue.json'].state).toBe('live');
    expect(by['data/close.json']).toMatchObject({ state: 'blocked' });
    expect(by['data/broken.json']).toMatchObject({ state: 'down', error: expect.stringContaining('the queue is down') });

    // Settings › Connections shows the tools and which dashboards use them.
    const detail = await get('/api/connections?server=queue');
    const tools = Object.fromEntries(detail.tools.map((t: { name: string }) => [t.name, t]));
    expect(tools.list_items).toMatchObject({ readOnly: true, allowed: true });
    expect(tools.close_item).toMatchObject({ readOnly: false, allowed: false });
    expect(detail.dashboards.map((d: { id: string }) => d.id)).toEqual([id]);

    // Turning a tool off stops a dashboard from calling it.
    await post('/api/connections/update', { name: 'queue', tool: 'list_items', on: false });
    const after = (await post(`/api/dashboards/${id}/fetch`)).body;
    expect(after.sources[0].state).toBe('blocked');
  }, 30_000);

  it('a page that is not a dashboard is served as saved', async () => {
    const a = await ws.create({ name: 'Plain', files: { 'index.html': PAGE, 'data/queue.json': '{}' }, dataSources: [{ file: 'data/queue.json', server: 'queue', tool: 'list_items' }] });
    expect(await get(`/api/dashboards/${a.manifest.id}`)).toEqual({ live: false });
    const html = await (await fetch(`${viewer.contentOrigin}/a/${a.manifest.id}/latest/index.html`)).text();
    expect(html).not.toContain('window.arteffect.live');
  });
});

describe('live dashboards from a phone (Sharing over Tailscale)', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let viewer: Viewer;
  const tailnet = { origin: 'https://mac.tail1234.ts.net', contentOrigin: 'https://mac.tail1234.ts.net:8443', allow: ['chase@github', 'guest@github'], owner: 'chase@github' };
  const owner = { host: 'mac.tail1234.ts.net', 'x-forwarded-for': '100.64.0.2', 'x-forwarded-proto': 'https', 'tailscale-user-login': 'chase@github' };
  const send = (path: string, body?: unknown, login = 'chase@github') =>
    new Promise<{ status: number; json: any }>((resolve, reject) => {
      const headers: Record<string, string> = { ...owner, 'tailscale-user-login': login, ...(body ? { origin: tailnet.origin, 'x-arteffect': '1', 'content-type': 'application/json' } : {}) };
      const r = request({ host: '127.0.0.1', port: viewer.appPort, path, method: body ? 'POST' : 'GET', headers }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (text += c));
        res.on('end', () => { try { resolve({ status: res.statusCode ?? 0, json: JSON.parse(text) }); } catch { resolve({ status: res.statusCode ?? 0, json: text }); } });
      });
      r.on('error', reject);
      r.end(body ? JSON.stringify(body) : undefined);
    });
  beforeEach(async () => {
    home = await tempHome();
    resetSecretStore(fileSecretStore(join(home.dir, 'secrets.json')));
    ws = await Workspace.open();
    viewer = await startViewer(ws, { port: 0, live: false, tailnet });
  });
  afterEach(async () => {
    await viewer.close();
    resetSecretStore();
    await home.cleanup();
  });

  it('goes live and is managed from the phone, but servers are added and signed in to on the computer', async () => {
    saveServer({ name: 'queue', command: process.execPath, args: [FAKE] });
    const id = (await ws.create({ name: 'Queue', files: { 'index.html': PAGE, 'data/queue.json': '{}' }, dataSources: [source()] })).manifest.id;

    const first = await send(`/api/dashboards/${id}`);
    expect(first.json).toMatchObject({ live: true, away: true, sources: [{ state: 'allow' }] });
    expect((await send(`/api/dashboards/${id}/allow`, {})).status).toBe(200);
    const st = await send(`/api/dashboards/${id}/fetch`, {});
    expect(st.json.sources[0].state).toBe('live');
    expect((await send(`/api/dashboards/${id}/pause`, { paused: true })).json.paused).toBe(true);

    const list = await send('/api/connections');
    expect(list.json).toMatchObject({ away: true, found: 0, servers: [{ name: 'queue' }] });
    const detail = await send('/api/connections?server=queue');
    expect(detail.json).toMatchObject({ away: true, name: 'queue' });
    expect((await send('/api/connections/update', { name: 'queue', tool: 'list_items', on: false })).status).toBe(200);
    expect(readConnections().servers[0].tools).toEqual({ list_items: false });

    // Running a command, opening a browser, or forgetting a server's secrets: only on the computer.
    expect((await send('/api/connections', { line: 'touch /tmp/x' })).status).toBe(403);
    expect((await send('/api/connections/signin', { name: 'queue' })).status).toBe(403);
    expect((await send('/api/connections/remove', { name: 'queue' })).status).toBe(403);
    expect((await send('/api/connections/found')).status).toBe(403);
    expect(listServers().map((s) => s.name)).toEqual(['queue']);
  }, 30_000);

  // Chase's phone: the GitHub Dashboard acts through this computer's gh, so it opens for the
  // tailnet's owner, like their shells, and never for another Sharing login.
  it('opens the GitHub Dashboard for the owner only', async () => {
    const mine = await send('/api/github/status');
    expect(mine.status).toBe(200);
    expect(mine.json).toHaveProperty('installed');
    expect((await send('/api/github/list?id=gh-dash-000000000000')).status).toBe(404);
    expect((await send('/api/github/open', { repo: '/nowhere' })).status).toBe(404);
    expect((await send('/api/github/status', undefined, 'guest@github')).status).toBe(403);
    expect((await send('/api/github/open', { repo: '/nowhere' }, 'guest@github')).status).toBe(403);
  });
});
