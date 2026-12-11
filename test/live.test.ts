import { afterEach, describe, expect, it } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import { connect } from 'node:net';
import type { AddressInfo } from 'node:net';
import { parseCanvas } from '../src/manifest.js';
import { LiveApps, allowScript, injectTag, withoutFrameAncestors } from '../src/live.js';

const TAG = '<script src="/__arteffect/inspect.js"></script>';

describe('live boards in canvas.json', () => {
  const app = { url: 'http://localhost:5173', start: 'npm run dev' };
  const page = (artboards: unknown[]) => ({ pages: [{ id: 'p', name: 'P', artboards }] });

  it('takes a board with a path when the canvas has an app', () => {
    const c = parseCanvas(JSON.stringify({ app, ...page([{ id: 'd', name: 'Desktop', path: '/settings' }, { id: 'm', name: 'Mock', file: 'b.html' }]) }), { 'b.html': '' });
    expect(c.app?.url).toBe('http://localhost:5173');
    expect(c.pages[0].artboards[0].path).toBe('/settings');
  });

  it('refuses a path without an app, both file and path, or neither', () => {
    expect(() => parseCanvas(JSON.stringify(page([{ id: 'd', name: 'D', path: '/' }])), {})).toThrow(/no "app"/);
    expect(() => parseCanvas(JSON.stringify({ app, ...page([{ id: 'd', name: 'D', path: '/', file: 'b.html' }]) }), { 'b.html': '' })).toThrow(/both/);
    expect(() => parseCanvas(JSON.stringify({ app, ...page([{ id: 'd', name: 'D' }]) }), {})).toThrow(/needs "file"/);
  });

  it('only takes a dev server on this machine', () => {
    expect(() => parseCanvas(JSON.stringify({ app: { url: 'https://example.com' }, ...page([]) }), {})).toThrow(/this machine/);
    expect(() => parseCanvas(JSON.stringify({ app: { url: 'http://127.0.0.1:3000/' }, ...page([]) }), {})).not.toThrow();
  });
});

describe('proxy helpers', () => {
  it('drops frame-ancestors and keeps the rest of a CSP', () => {
    expect(withoutFrameAncestors("default-src 'self'; frame-ancestors 'none'; img-src *")).toBe("default-src 'self'; img-src *");
  });
  it('lets the picker script in under the app\'s CSP', () => {
    const src = 'http://localhost:9/__arteffect/inspect.js';
    expect(allowScript("default-src 'self'; script-src 'unsafe-inline'", src)).toEqual({ csp: `default-src 'self'; script-src 'unsafe-inline' ${src}` });
    expect(allowScript("default-src 'none'; img-src *", src).csp).toBe(`default-src ${src}; img-src *`);
    expect(allowScript("script-src 'nonce-abc' 'strict-dynamic'", src)).toEqual({ csp: `script-src 'nonce-abc' 'strict-dynamic' ${src}`, nonce: 'abc' });
    expect(allowScript('img-src *', src)).toEqual({ csp: 'img-src *' });
  });
  it('adds the tag before </body>, or at the end', () => {
    expect(injectTag('<html><body>x</body></html>', TAG)).toBe(`<html><body>x${TAG}</body></html>`);
    expect(injectTag('<p>x', TAG)).toBe(`<p>x${TAG}`);
  });
});

describe('the live app proxy', () => {
  let upstream: Server | undefined;
  let live: LiveApps | undefined;
  afterEach(async () => {
    await live?.close();
    await new Promise((r) => (upstream ? upstream.close(r) : r(null)));
    upstream = undefined;
    live = undefined;
  });

  async function startUpstream(): Promise<string> {
    upstream = createServer((req, res) => {
      if (req.url === '/go') {
        res.writeHead(302, { location: `http://localhost:${(upstream!.address() as AddressInfo).port}/settings` });
        return res.end();
      }
      if (req.url === '/app.js') {
        res.writeHead(200, { 'content-type': 'text/javascript' });
        return res.end('console.log(1)');
      }
      res.writeHead(200, { 'content-type': 'text/html', 'x-frame-options': 'DENY', 'content-security-policy': "script-src 'self'; frame-ancestors 'none'", 'x-host': String(req.headers.host), 'x-enc': String(req.headers['accept-encoding']) });
      res.end('<html><body><h1>Settings</h1></body></html>');
    });
    upstream.on('upgrade', (req, socket) => {
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nX-Path: ' + req.url + '\r\n\r\n');
      socket.on('data', (d) => socket.write(d));
      socket.on('end', () => socket.destroy());
    });
    await new Promise<void>((r) => upstream!.listen(0, '127.0.0.1', () => r()));
    return `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
  }

  const get = (port: number, path: string) =>
    new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((resolve, reject) => {
      request({ hostname: '127.0.0.1', port, path, headers: { 'accept-encoding': 'gzip' } }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body }));
      }).on('error', reject).end();
    });

  it('adds the picker to pages and lets them be framed', async () => {
    const url = await startUpstream();
    live = new LiveApps({ host: '127.0.0.1', inspectJs: '/*inspect*/', inspectTag: TAG });
    const port = await live.proxy(url);
    const page = await get(port, '/settings');
    expect(page.body).toBe(`<html><body><h1>Settings</h1>${TAG}</body></html>`);
    expect(page.headers['x-frame-options']).toBeUndefined();
    expect(page.headers['content-security-policy']).toBe(`script-src 'self' http://127.0.0.1:${port}/__arteffect/inspect.js`);
    expect(page.headers['x-host']).toBe(new URL(url).host);
    expect(page.headers['x-enc']).toBe('identity');
    expect(Number(page.headers['content-length'])).toBe(Buffer.byteLength(page.body));
    expect((await get(port, '/app.js')).body).toBe('console.log(1)');
    expect((await get(port, '/__arteffect/inspect.js')).body).toBe('/*inspect*/');
  });

  it('reports whether the app answers', async () => {
    live = new LiveApps({ host: '127.0.0.1', inspectJs: '', inspectTag: TAG });
    const down = await live.state('http://127.0.0.1:1', 'localhost');
    expect(down.status).toBe('down');
    const url = await startUpstream();
    const up = await live.state(url, 'localhost');
    expect(up.status).toBe('live');
    expect(up.origin).toMatch(/^http:\/\/localhost:\d+$/);
  });

  it('passes websocket upgrades through (hot reload)', async () => {
    const url = await startUpstream();
    live = new LiveApps({ host: '127.0.0.1', inspectJs: '', inspectTag: TAG });
    const port = await live.proxy(url);
    const got = await new Promise<string>((resolve, reject) => {
      const s = connect(port, '127.0.0.1', () => {
        s.write('GET /hmr?token=1 HTTP/1.1\r\nHost: 127.0.0.1:' + port + '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
      });
      let buf = '';
      s.on('data', (d) => {
        buf += d.toString();
        if (buf.includes('\r\n\r\n') && !buf.includes('ping')) s.write('ping');
        if (buf.endsWith('ping')) { s.destroy(); resolve(buf); }
      });
      s.on('error', reject);
    });
    expect(got).toMatch(/101 Switching Protocols/);
    expect(got).toMatch(/X-Path: \/hmr\?token=1/);
    expect(got.endsWith('ping')).toBe(true);
  });

  it('points redirects to the app back at the proxy', async () => {
    upstream = createServer((req, res) => {
      res.writeHead(302, { location: `http://127.0.0.1:${(upstream!.address() as AddressInfo).port}/settings` });
      res.end();
    });
    await new Promise<void>((r) => upstream!.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
    live = new LiveApps({ host: '127.0.0.1', inspectJs: '', inspectTag: TAG });
    const port = await live.proxy(url);
    const r = await get(port, '/go');
    expect(r.headers.location).toBe(`http://127.0.0.1:${port}/settings`);
  });

  it('starts and stops the app with its start command', async () => {
    live = new LiveApps({ host: '127.0.0.1', inspectJs: '', inspectTag: TAG });
    const url = 'http://127.0.0.1:1';
    live.start(url, 'echo hello && sleep 30', process.cwd());
    await new Promise((r) => setTimeout(r, 300));
    const s = await live.state(url, 'localhost');
    expect(s.running).toBe(true);
    expect(s.status).toBe('starting');
    expect(s.log).toContain('hello');
    expect(live.stop(url)).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    expect((await live.state(url, 'localhost')).running).toBe(false);
  });
});
