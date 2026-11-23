import { request } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseStatus, serveArgs, tailnetAccess, tailnetFor, viaTailnet } from '../src/tailscale.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { Workspace } from '../src/workspace.js';
import { tempHome } from './helpers.js';

const STATUS = JSON.stringify({
  BackendState: 'Running',
  Self: { DNSName: 'mac.tail1234.ts.net.', UserID: 42 },
  User: { '42': { LoginName: 'Chase@github' }, '7': { LoginName: 'someone@else' } },
});

describe('tailscale status', () => {
  it('reads the tailnet name and the owner login', () => {
    expect(parseStatus(STATUS)).toEqual({ dnsName: 'mac.tail1234.ts.net', owner: 'Chase@github' });
  });

  it('refuses when Tailscale is not connected or has no name', () => {
    expect(() => parseStatus(JSON.stringify({ BackendState: 'NeedsLogin' }))).toThrow(/needslogin/);
    expect(() => parseStatus(JSON.stringify({ BackendState: 'Running', Self: {} }))).toThrow(/MagicDNS/);
    expect(() => parseStatus('nope')).toThrow(/not JSON/);
  });

  it('lets in the owner by default, plus logins named, case-insensitively', () => {
    const t = tailnetFor(parseStatus(STATUS), ['Friend@github', 'chase@github']);
    expect(t).toEqual({ origin: 'https://mac.tail1234.ts.net', contentOrigin: 'https://mac.tail1234.ts.net:8443', allow: ['chase@github', 'friend@github'] });
    expect(() => tailnetFor({ dnsName: 'mac.ts.net' })).toThrow(/--allow/);
  });

  it('proxies each tailnet port to the local one', () => {
    expect(serveArgs(443, 4400)).toEqual(['serve', '--https=443', 'http://127.0.0.1:4400']);
  });
});

describe('tailnet access', () => {
  const tailnet = { allow: ['chase@github'] };
  const req = (headers: Record<string, string>) => ({ headers });

  it('lets local requests in without an identity', () => {
    expect(viaTailnet(req({ host: '127.0.0.1:4400' }))).toBe(false);
    expect(viaTailnet(req({ host: 'localhost:4400' }))).toBe(false);
    expect(tailnetAccess(req({ host: '127.0.0.1:4400' }), tailnet)).toEqual({ ok: true, remote: false });
  });

  it('treats the tailnet name, forwarded requests and other hosts as remote', () => {
    expect(viaTailnet(req({ host: 'mac.tail1234.ts.net' }))).toBe(true);
    expect(viaTailnet(req({ host: '127.0.0.1:4400', 'x-forwarded-for': '100.64.0.2' }))).toBe(true);
    expect(viaTailnet(req({ host: 'evil.example:4400' }))).toBe(true);
  });

  it('lets in only allowed tailnet logins', () => {
    expect(tailnetAccess(req({ host: 'mac.tail1234.ts.net', 'tailscale-user-login': 'Chase@GitHub' }), tailnet)).toEqual({ ok: true, remote: true, login: 'Chase@GitHub' });
    expect(tailnetAccess(req({ host: 'mac.tail1234.ts.net', 'tailscale-user-login': 'someone@else' }), tailnet)).toMatchObject({ ok: false });
    expect(tailnetAccess(req({ host: 'mac.tail1234.ts.net' }), tailnet)).toMatchObject({ ok: false });
    expect(tailnetAccess(req({ host: 'evil.example:4400' }), tailnet)).toMatchObject({ ok: false });
  });
});

/** A request the way `tailscale serve` forwards one: the tailnet Host plus identity headers. */
function get(port: number, path: string, headers: Record<string, string>, method = 'GET', body?: string) {
  return new Promise<{ status: number; headers: Record<string, unknown>; text: string }>((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
    });
    r.on('error', reject);
    r.end(body);
  });
}

describe('viewer on the tailnet', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let viewer: Viewer;
  const tailnet = { origin: 'https://mac.tail1234.ts.net', contentOrigin: 'https://mac.tail1234.ts.net:8443', allow: ['chase@github'] };
  const owner = { host: 'mac.tail1234.ts.net', 'x-forwarded-for': '100.64.0.2', 'x-forwarded-proto': 'https', 'tailscale-user-login': 'chase@github' };
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
    viewer = await startViewer(ws, { port: 0, tailnet });
  });
  afterEach(async () => {
    await viewer.close();
    await home.cleanup();
  });

  it('serves the owner with the tailnet content origin, and local pages with the local one', async () => {
    const a = await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' } });
    const remote = await get(viewer.appPort, '/api/exhibits', owner);
    expect(remote.status).toBe(200);
    expect(JSON.parse(remote.text).contentOrigin).toBe(tailnet.contentOrigin);
    const page = await get(viewer.appPort, '/', owner);
    expect(page.headers['content-security-policy']).toContain(`frame-src ${tailnet.contentOrigin};`);
    const local = await (await fetch(`${viewer.url}/api/exhibits`)).json();
    expect(local.contentOrigin).toBe(viewer.contentOrigin);
    const content = await get(viewer.contentPort, `/a/${a.manifest.id}/latest/`, { ...owner, host: 'mac.tail1234.ts.net:8443' });
    expect(content.status).toBe(200);
    expect(content.text).toContain('<h1>Hi</h1>');
    expect(content.headers['content-security-policy']).toContain(tailnet.contentOrigin);
  });

  it('refuses other logins and requests without an identity, on both origins', async () => {
    const a = await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' } });
    expect((await get(viewer.appPort, '/api/exhibits', { ...owner, 'tailscale-user-login': 'someone@else' })).status).toBe(403);
    expect((await get(viewer.appPort, '/', { host: 'mac.tail1234.ts.net' })).status).toBe(403);
    expect((await get(viewer.contentPort, `/a/${a.manifest.id}/latest/`, { host: 'mac.tail1234.ts.net:8443' })).status).toBe(403);
  });

  it('takes the owner\'s comments from the tailnet origin', async () => {
    const a = await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' } });
    const headers = { ...owner, origin: tailnet.origin, 'x-arteffect': '1', 'content-type': 'application/json' };
    const res = await get(viewer.appPort, `/api/exhibits/${a.manifest.id}/comments`, headers, 'POST', JSON.stringify({ body: 'Looks good', name: 'Chase' }));
    expect(res.status).toBeLessThan(300);
    expect((await ws.storeFor(a.manifest.id).comments(a.manifest.id)).map((t) => t.messages[0].body)).toEqual(['Looks good']);
    const other = await get(viewer.appPort, `/api/exhibits/${a.manifest.id}/comments`, { ...headers, origin: 'https://evil.example' }, 'POST', JSON.stringify({ body: 'x' }));
    expect(other.status).toBe(403);
  });
});
