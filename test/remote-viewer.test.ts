import { request } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Workspace } from '../src/workspace.js';
import { forwardedTarget, startViewer, type Viewer } from '../src/viewer/server.js';
import { readRemoteLaunch, readRemoteRefs, RemoteViewers, splitPanes } from '../src/remote-viewer.js';
import { ghPath } from '../src/github.js';
import { addComment } from '../src/comments.js';
import { commentAgentOn } from '../src/comment-agent.js';
import { remoteReportFile, savedPanes } from '../src/workbench.js';
import { tempHome, tempRepo } from './helpers.js';

/** A request to 127.0.0.1:port with any Host and Origin (fetch won't set Host). */
function raw(port: number, path: string, o: { host?: string; origin?: string; method?: string; body?: string } = {}) {
  return new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }>((resolve, reject) => {
    const headers: Record<string, string> = { host: o.host ?? `127.0.0.1:${port}` };
    if (o.origin) headers.origin = o.origin;
    if (o.body) Object.assign(headers, { 'content-type': 'application/json', 'x-arteffect': '1' });
    const req = request({ host: '127.0.0.1', port, path, method: o.method ?? 'GET', headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end(o.body);
  });
}

async function until<T>(f: () => Promise<T | undefined> | T | undefined, ms = 5000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe('remote exhibits (D75-D77)', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let remote: Viewer;
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
    remote = await startViewer(ws, { port: 0, forwarded: true, watch: false });
  });
  afterEach(async () => {
    await remote.close();
    await home.cleanup();
  });

  it('tells the app and content origins apart by the Host the request was sent to', () => {
    expect(forwardedTarget('127.0.0.1:4410')).toEqual({ port: 4410, content: false });
    expect(forwardedTarget('localhost:51234')).toEqual({ port: 51234, content: true });
    expect(forwardedTarget('evil.example:4410')).toBeNull();
    expect(forwardedTarget('127.0.0.1')).toBeNull();
  });

  it('answers on one port: the app at 127.0.0.1, exhibits at localhost, of whatever port the forward uses', async () => {
    const a = await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' } });
    const port = remote.appPort;
    expect(remote.contentPort).toBe(port);
    // Reached through a forward listening on another port here (Host says 50123).
    const list = await raw(port, '/api/exhibits', { host: '127.0.0.1:50123' });
    expect(JSON.parse(list.body).contentOrigin).toBe('http://localhost:50123');
    const page = await raw(port, '/?view=classic', { host: '127.0.0.1:50123' });
    expect(page.headers['content-security-policy']).toContain('frame-src http://localhost:50123');
    const content = await raw(port, `/a/${a.manifest.id}/latest/`, { host: 'localhost:50123' });
    expect(content.status).toBe(200);
    expect(content.body).toContain('<h1>Hi</h1>');
    // The app's API isn't on the content origin, nor the content on the app's.
    expect((await raw(port, '/api/exhibits', { host: 'localhost:50123' })).status).toBe(404);
    expect((await raw(port, `/a/${a.manifest.id}/latest/`, { host: '127.0.0.1:50123' })).status).toBe(404);
    // Any other name is refused (a page rebinding its own name to this address).
    expect((await raw(port, '/api/exhibits', { host: 'evil.example:50123' })).status).toBe(421);
  });

  it('takes writes only from the app origin the request was sent to', async () => {
    const port = remote.appPort;
    const body = JSON.stringify({ panes: [] });
    const post = (origin?: string) => raw(port, '/api/workbench/panes', { method: 'POST', host: '127.0.0.1:50123', origin, body });
    expect((await post('http://127.0.0.1:50123')).status).toBe(200);
    expect((await post()).status).toBe(200); // a process on this machine (the local viewer's relay)
    expect((await post('http://localhost:50123')).status).toBe(403); // an exhibit's own origin
    expect((await post('http://127.0.0.1:4400')).status).toBe(403);
  });

  it('keeps the other computer report in a file of its own, read with this machine own', async () => {
    const port = remote.appPort;
    const panes = [{ pane: (7 << 20) * 2 ** 20 + 3, title: 'claude', pids: [process.pid] }];
    await raw(port, '/api/workbench/panes', { method: 'POST', body: JSON.stringify({ panes }) });
    const file = join(home.dir, remoteReportFile());
    expect(existsSync(file)).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8')).panes[0].pids).toEqual([process.pid]);
    expect(savedPanes().map((p) => p.pane)).toEqual([panes[0].pane]);
  });

  it('lists a host exhibits in the local viewer, follows changes, and relays the host shells there', async () => {
    const local = await startViewer(ws, { port: 0, watch: false });
    try {
      const a = await ws.create({ name: 'Remote page', type: 'html', files: { 'index.html': '<p>x</p>' } });
      const url = `http://127.0.0.1:${remote.appPort}`;
      const post = (body: unknown) => fetch(`${local.url}/api/workbench/panes`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
      const remotePane = 0x5 * 2 ** 40 + 2;
      expect((await post({ remotes: [{ alias: 'work', url }, { alias: 'bad', url: 'http://example.com:80' }], panes: [{ pane: 1, title: 'fish', pids: [process.pid] }, { pane: remotePane, host: 'work', title: 'claude', pids: [4242] }] })).status).toBe(200);
      const lib = await until(async () => {
        const r = (await (await fetch(`${local.url}/api/exhibits`)).json()).remote;
        return r?.[0]?.state === 'ok' ? r : undefined;
      });
      expect(lib.map((x: { alias: string }) => x.alias)).toEqual(['work']);
      expect(lib[0].exhibits.map((x: { id: string; host: string }) => [x.id, x.host])).toContainEqual([`${a.manifest.id}@work`, 'work']);
      // The host's viewer got the host's shells, with the host's pids.
      const file = join(home.dir, remoteReportFile());
      const sent = await until(() => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined));
      expect(sent.panes).toEqual([{ pane: remotePane, title: 'claude', pids: [4242] }]);
      // Here, its pids are dropped (they are another machine's).
      const here = JSON.parse(readFileSync(join(home.dir, 'workbench.json'), 'utf8')).panes;
      expect(here.find((p: { pane: number }) => p.pane === remotePane).pids).toEqual([]);
      // A change over there reaches the sidebar's event stream as <id>@work.
      const ctl = new AbortController();
      const events = await fetch(`${local.url}/api/events`, { signal: ctl.signal });
      const reader = events.body!.getReader();
      let seen = '';
      const b = await ws.create({ name: 'Second', type: 'html', files: { 'index.html': '<p>y</p>' } });
      await until(async () => {
        const { value } = await reader.read();
        seen += new TextDecoder().decode(value);
        return seen.includes(`${b.manifest.id}@work`) || undefined;
      }, 8000);
      ctl.abort();
      // Let go of the host (D63): it leaves the list.
      await post({ remotes: [], panes: [] });
      expect((await (await fetch(`${local.url}/api/exhibits`)).json()).remote).toEqual([]);
    } finally {
      await local.close();
    }
  });

  it('shows the exhibits of a repo the other computer shells are in at once', async () => {
    const repo = await tempRepo();
    try {
      const inRepo = await Workspace.open({ repoPath: repo.dir });
      const a = await inRepo.create({ name: 'In the repo', type: 'html', files: { 'index.html': 'x' } });
      expect(a.store).toBe('repo');
      const ids = async () => JSON.parse((await raw(remote.appPort, '/api/exhibits')).body).exhibits.map((x: { id: string }) => x.id);
      expect(await ids()).not.toContain(a.manifest.id);
      await raw(remote.appPort, '/api/workbench/panes', { method: 'POST', body: JSON.stringify({ panes: [{ pane: 1, title: 'fish', pids: [], repo: repo.dir }] }) });
      await until(async () => (await ids()).includes(a.manifest.id) || undefined);
    } finally {
      await repo.cleanup();
    }
  });

  it('offers the repo of a shell there for New exhibit, and the local side asks it through the forward (D89)', async () => {
    const repo = await tempRepo();
    try {
      const port = remote.appPort;
      // The app's report: a shell in a repo with no exhibits yet.
      const r = await raw(port, '/api/workbench/panes', { method: 'POST', body: JSON.stringify({ panes: [{ pane: 1, title: 'bash', pids: [], repo: repo.dir }] }) });
      expect(r.status).toBe(200);
      const st = JSON.parse((await raw(port, '/api/new')).body);
      expect(st.folders.map((f: { path: string }) => f.path)).toContain(repo.dir);
      const rv = new RemoteViewers(() => {});
      expect((await rv.ask('work', '/api/new')).status).toBe(409);
      rv.set([{ alias: 'work', url: `http://127.0.0.1:${port}` }]);
      const got = await rv.ask('work', '/api/new');
      expect(got.status).toBe(200);
      expect((got.json.folders as { path: string }[]).map((f) => f.path)).toContain(repo.dir);
      // A write goes with the viewer's write header (no agent here, so it's refused for that reason, not as forbidden).
      const w = await rv.ask('work', '/api/new', { prompt: 'a page', folder: repo.dir, agent: 'nope', inApp: true });
      expect([w.status, w.json]).toEqual([409, expect.anything()]);
      rv.close();
    } finally {
      await repo.cleanup();
    }
  });

  it('relays the repo of a shell there, so that host offers it for New exhibit; any repo root there is taken (D93)', async () => {
    const repo = await tempRepo();
    const other = await tempRepo();
    const local = await startViewer(ws, { port: 0, watch: false });
    try {
      // The sidebar's report to the local viewer, as the user's: a shell on work in a repo with no exhibits.
      const post = (body: unknown) => fetch(`${local.url}/api/workbench/panes`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
      const pane = 0x5 * 2 ** 40 + 2;
      expect((await post({ remotes: [{ alias: 'work', url: `http://127.0.0.1:${remote.appPort}` }], panes: [{ pane, host: 'work', title: '~/p/salesbrain', pids: [4242], repo: repo.dir }] })).status).toBe(200);
      // It reaches work's viewer with its repo (before, the relay dropped it and work offered only Loose).
      const folders = await until(async () => {
        const r = await fetch(`${local.url}/api/remote/new?alias=work`);
        const f = ((await r.json()).folders ?? []).map((x: { path: string }) => x.path);
        return f.includes(repo.dir) ? f : undefined;
      });
      expect(folders).toContain(repo.dir);
      // An unreported repo root reached via an alias gets as far as agent validation.
      const alias = join(home.dir, 'linked-repo');
      symlinkSync(other.dir, alias, 'dir');
      mkdirSync(join(other.dir, 'sub'));
      const w = await fetch(`${local.url}/api/remote/new`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify({ alias: 'work', prompt: 'a page', folder: alias, agent: 'nope' }) });
      expect(w.status).toBe(409);
      // A folder that isn't a repo's top level still isn't.
      const bad = await fetch(`${local.url}/api/remote/new`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify({ alias: 'work', prompt: 'a page', folder: join(alias, 'sub'), agent: 'nope' }) });
      expect(bad.status).toBe(400);
    } finally {
      await local.close();
      await repo.cleanup();
      await other.cleanup();
    }
  });

  it('opens, lists and removes the GitHub Dashboard of a repo on a host, with or without exhibits there', async () => {
    const repo = await tempRepo();
    const bin = join(home.dir, 'fake-bin');
    mkdirSync(bin);
    writeFileSync(join(bin, process.platform === 'win32' ? 'gh.exe' : 'gh'), '');
    const path = process.env.PATH;
    process.env.PATH = bin + delimiter + path;
    ghPath(true);
    execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:acme/site.git'], { cwd: repo.dir });
    const local = await startViewer(ws, { port: 0, watch: false });
    const post = (p: string, body: unknown) => fetch(`${local.url}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
    try {
      const q = `/api/github/status?repo=${encodeURIComponent(repo.dir)}`;
      // Not followed yet, and here the path means nothing.
      expect((await fetch(`${local.url}${q}&alias=work`)).status).toBe(409);
      expect((await (await fetch(`${local.url}${q}`)).json()).available).toBe(false);
      await post('/api/workbench/panes', { remotes: [{ alias: 'work', url: `http://127.0.0.1:${remote.appPort}` }], panes: [] });
      expect(await (await fetch(`${local.url}${q}&alias=work`)).json()).toMatchObject({ available: true, slug: 'acme/site' });
      const opened = await (await post('/api/github/open', { repo: repo.dir, alias: 'work' })).json();
      expect(opened.id).toMatch(/^gh-dash-[0-9a-f]{12}@work$/);
      const listed = async () => (await (await fetch(`${local.url}/api/exhibits`)).json()).remote[0].exhibits.find((a: { id: string }) => a.id === opened.id);
      expect(await listed()).toMatchObject({ type: 'github', host: 'work', repo: repo.dir });
      // Not a repo's top level: refused by the host.
      expect((await post('/api/github/open', { repo: home.dir, alias: 'work' })).status).toBe(404);
      expect((await post(`/api/exhibits/${encodeURIComponent(opened.id)}/delete`, {})).status).toBe(200);
      expect(await listed()).toBeUndefined();
    } finally {
      process.env.PATH = path;
      ghPath(true);
      await local.close();
      await repo.cleanup();
    }
  });

  it('makes a blank page and starts agents in a repo on a host, for its + menu', async () => {
    const repo = await tempRepo();
    const local = await startViewer(ws, { port: 0, watch: false });
    const post = (p: string, body: unknown) => fetch(`${local.url}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
    try {
      expect((await post('/api/blank', { kind: 'page', folder: repo.dir, alias: 'work' })).status).toBe(409);
      await post('/api/workbench/panes', { remotes: [{ alias: 'work', url: `http://127.0.0.1:${remote.appPort}` }], panes: [{ pane: 1, host: 'work', title: 'bash', pids: [], repo: repo.dir }] });
      const made = await until(async () => {
        const r = await post('/api/blank', { kind: 'page', folder: repo.dir, alias: 'work' });
        return r.status === 200 ? ((await r.json()) as { id: string }) : undefined;
      });
      expect(made.id).toMatch(/^[a-z0-9-]+@work$/);
      const lib = (await (await fetch(`${local.url}/api/exhibits`)).json()).remote[0];
      expect(lib.exhibits.find((a: { id: string }) => a.id === made.id)).toMatchObject({ host: 'work', type: 'markdown' });
      expect(Array.isArray((await (await fetch(`${local.url}/api/workbench/agents?alias=work`)).json()).agents)).toBe(true);
      // The host's own answer comes back, marked with the host.
      const no = await post('/api/workbench/agent', { agent: 'nope', folder: repo.dir, alias: 'work' });
      expect([no.status, await no.json()]).toEqual([409, { error: 'That agent can’t be started from here', host: 'work' }]);
    } finally {
      await local.close();
      await repo.cleanup();
    }
  });

  it('runs a remote exhibit’s comment agent in a shell the app opens on that host (D99)', async () => {
    // The host's viewer with comment shells on (watch unset), and the local one without, as two
    // machines would be; here they share a home, as this box as the Mac's host does.
    const host = await startViewer(ws, { port: 0, forwarded: true });
    const local = await startViewer(ws, { port: 0, watch: false });
    const ctl = new AbortController();
    try {
      const url = `http://127.0.0.1:${host.appPort}`;
      const post = (body: unknown) => fetch(`${local.url}/api/workbench/panes`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: JSON.stringify(body) });
      expect((await post({ remotes: [{ alias: 'work', url }], panes: [] })).status).toBe(200);
      // No app: the host's comments go to any running agent, as before.
      await new Promise((r) => setTimeout(r, 300));
      expect(commentAgentOn(home.dir)).toBe(false);
      // The app's workbench connects here: the host's viewer is followed as a workbench, so its comment agent is on.
      const events = await fetch(`${local.url}/api/events?workbench=1`, { signal: ctl.signal });
      const reader = events.body!.getReader();
      await until(() => commentAgentOn(home.dir) || undefined);
      // A comment there that names no agent: the host's viewer asks for its comment shell, the
      // app hears it as a background launch on that host.
      const a = await ws.create({ name: 'Remote page', type: 'html', files: { 'index.html': '<p>x</p>' } });
      await addComment(ws, a.manifest.id, { body: 'Bigger title', author: { kind: 'person', name: 'chase' } });
      let seen = '';
      const launch = await until(async () => {
        const { value } = await reader.read();
        seen += new TextDecoder().decode(value);
        const m = /event: launch\ndata: (.*)\n/.exec(seen);
        return m ? JSON.parse(m[1]) : undefined;
      }, 12_000);
      expect(launch).toMatchObject({ host: 'work', background: true, title: 'Comments · Loose' });
      expect(launch.command).toContain('comment-agent --loose');
      // The app goes: the host's comment agent is off again.
      ctl.abort();
      await until(() => !commentAgentOn(home.dir) || undefined);
    } finally {
      ctl.abort();
      await local.close();
      await host.close();
    }
  }, 20_000);

  it('takes a host’s launch only as a command line, in an absolute folder there', () => {
    expect(readRemoteLaunch('{"command":"arteffect comment-agent --loose","cwd":"/home/me","title":"Comments · Loose","background":true}')).toEqual({ command: 'arteffect comment-agent --loose', cwd: '/home/me', title: 'Comments · Loose', background: true });
    expect(readRemoteLaunch('{"command":"x","cwd":"relative","background":"yes"}')).toEqual({ command: 'x' });
    expect(readRemoteLaunch('{"command":"  "}')).toBeUndefined();
    expect(readRemoteLaunch('not json')).toBeUndefined();
  });

  it('reads only loopback forwards from the page, and splits shells by machine', () => {
    expect(readRemoteRefs([{ alias: 'work', url: 'http://127.0.0.1:4410/' }, { alias: 'x y', url: 'http://127.0.0.1:1' }, { alias: 'lan', url: 'http://192.168.1.2:4410' }])).toEqual([{ alias: 'work', url: 'http://127.0.0.1:4410' }]);
    const { local, byHost } = splitPanes({ panes: [{ pane: 1, pids: [5] }, { pane: 9, host: 'work', pids: [6] }] });
    expect(local).toEqual([{ pane: 1, pids: [5] }, { pane: 9, host: 'work', pids: [] }]);
    expect(byHost.get('work')).toEqual([{ pane: 9, host: 'work', pids: [6] }]);
    expect(new RemoteViewers(() => {}).libraries()).toEqual([]);
  });
});
