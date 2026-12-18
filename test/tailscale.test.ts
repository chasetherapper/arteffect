import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cliEnv, leftoverServes, parseStatus, serveArgs, startServe, TailnetShare, tailnetAccess, tailnetFor, viaTailnet } from '../src/tailscale.js';
import { readConfig, updateConfig } from '../src/config.js';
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
    expect(t).toEqual({ origin: 'https://mac.tail1234.ts.net', contentOrigin: 'https://mac.tail1234.ts.net:8443', allow: ['chase@github', 'friend@github'], owner: 'chase@github' });
    expect(() => tailnetFor({ dnsName: 'mac.ts.net' })).toThrow(/--allow/);
  });

  it('runs the CLI as the CLI, even with no terminal around', () => {
    expect(cliEnv({ HOME: '/h' })).toEqual({ HOME: '/h', TAILSCALE_BE_CLI: '1' });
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
    const page = await get(viewer.appPort, '/?view=classic', owner);
    // The workbench page frames only its own origin, the viewer's single-page frames.
    expect((await get(viewer.appPort, '/', owner)).text).toContain('<iframe id="sidebar"');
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

describe('startServe', () => {
  it('finds Serves an earlier viewer left on the same ports', () => {
    const ps = [
      '  101 /Applications/Tailscale.app/Contents/MacOS/Tailscale serve --https=443 http://127.0.0.1:4400',
      '  102 /bin/sh /usr/local/bin/tailscale serve --https=8443 http://127.0.0.1:4401',
      '  103 /Applications/Tailscale.app/Contents/MacOS/Tailscale serve --https=443 http://127.0.0.1:4500',
      '  104 node dist/cli.js dev --port 4400',
      '  105 vim serve --https=443 http://127.0.0.1:4400',
    ].join('\n');
    expect(leftoverServes(ps, [[443, 4400], [8443, 4401]], 1)).toEqual([101, 102]);
  });

  it.skipIf(process.platform === 'win32')('stops what a wrapper script started, not just the script', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ts-'));
    try {
      const bin = join(dir, 'tailscale');
      const pids = join(dir, 'pids');
      // Like the Mac app's PATH shim: runs the real thing as a child, no exec.
      writeFileSync(bin, `#!/bin/sh\n[ "$3" = off ] && exit 0\nsleep 30 &\necho $! >> ${pids}\necho "Available within your tailnet:"\nwait\n`);
      chmodSync(bin, 0o755);
      const serve = await startServe(bin, { app: 1, content: 2 }, () => {});
      await new Promise((r) => setTimeout(r, 300));
      const kids = readFileSync(pids, 'utf8').trim().split('\n').map(Number);
      expect(kids).toHaveLength(2);
      await serve.stop();
      await new Promise((r) => setTimeout(r, 300));
      const alive = (pid: number) => { try { process.kill(pid, 0); } catch { return false; } return !/^Z/.test(execFileSync("ps", ["-o", "stat=", "-p", String(pid)]).toString().trim()); };
      for (const pid of kids) expect(alive(pid)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('starts one Serve at a time, and goes again when the config was busy', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ts-'));
    let serve: Awaited<ReturnType<typeof startServe>> | undefined;
    try {
      const bin = join(dir, 'tailscale');
      const busy = join(dir, 'busy');
      // Like Tailscale: a second client changing the serve config at the same time is refused.
      writeFileSync(bin, `#!/bin/sh\n[ "$3" = off ] && exit 0\nif [ -e ${busy} ]; then echo "Another client is changing the serve config; please try again." >&2; echo "error: Preconditions failed: etag mismatch" >&2; exit 1; fi\ntouch ${busy}\nsleep 0.2\nrm -f ${busy}\necho "Available within your tailnet:"\nexec sleep 30\n`);
      chmodSync(bin, 0o755);
      writeFileSync(busy, ''); // someone else is mid-change when we start
      setTimeout(() => rmSync(busy, { force: true }), 300);
      const exits: string[] = [];
      serve = await startServe(bin, { app: 1, content: 2 }, () => {}, (why) => exits.push(why));
      await new Promise((r) => setTimeout(r, 300));
      expect(exits).toEqual([]);
    } finally {
      await serve?.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('waits for an old Serve to let go of the port after a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ts-'));
    let serve: Awaited<ReturnType<typeof startServe>> | undefined;
    try {
      const bin = join(dir, 'tailscale');
      const held = join(dir, 'held');
      writeFileSync(bin, `#!/bin/sh\n[ "$3" = off ] && exit 0\nif [ -e ${held} ]; then echo "sending serve config: updating config: listener already exists for port 443" >&2; exit 1; fi\necho "Available within your tailnet:"\nexec sleep 30\n`);
      chmodSync(bin, 0o755);
      writeFileSync(held, ''); // the previous viewer's Serve is still going away
      setTimeout(() => rmSync(held, { force: true }), 700);
      const exits: string[] = [];
      serve = await startServe(bin, { app: 1, content: 2 }, () => {}, (why) => exits.push(why));
      expect(exits).toEqual([]);
    } finally {
      await serve?.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('says why Serve stopped, in its own words', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ts-'));
    try {
      const bin = join(dir, 'tailscale');
      writeFileSync(bin, '#!/bin/sh\n[ "$3" = off ] && exit 0\necho "error: Access denied: serve config denied" >&2\nexit 1\n');
      chmodSync(bin, 0o755);
      const why = await new Promise<string>((resolve) => void startServe(bin, { app: 1, content: 2 }, () => {}, resolve));
      expect(why).toMatch(/^tailscale serve on :(443|8443) stopped \(exit 1\): Access denied: serve config denied\.$/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const srv = createServer().listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as AddressInfo;
      srv.close(() => resolve(port));
    });
  });

describe('sharing from Settings', () => {
  const self = async () => ({ dnsName: 'mac.tail1234.ts.net', owner: 'Chase@github' });
  const fakeServe = () => {
    const calls = { started: 0, stopped: 0 };
    let exit: ((why: string) => void) | undefined;
    let log: ((line: string) => void) | undefined;
    const serve = async (_bin: string, _ports: unknown, l?: (line: string) => void, onExit?: (why: string) => void) => {
      calls.started++;
      log = l;
      exit = onExit;
      return { stop: async () => void calls.stopped++ };
    };
    return { calls, serve: serve as never, exit: (w: string) => exit?.(w), log: (l: string) => log?.(l) };
  };

  it('turns on and off without a restart', async () => {
    const f = fakeServe();
    const share = new TailnetShare({ app: 1, content: 2 }, () => ['friend@github'], { binary: () => '/bin/tailscale', self, serve: f.serve, log: () => {}, settleMs: 0 });
    expect(share.status()).toMatchObject({ state: 'off', installed: true });
    expect(await share.set(true)).toEqual({ state: 'on', installed: true, wanted: true, url: 'https://mac.tail1234.ts.net', allow: ['chase@github', 'friend@github'] });
    expect(share.tailnet?.contentOrigin).toBe('https://mac.tail1234.ts.net:8443');
    expect(await share.set(false)).toMatchObject({ state: 'off' });
    expect(share.tailnet).toBeUndefined();
    expect(f.calls).toEqual({ started: 1, stopped: 1 });
  });

  it('says what is in the way', async () => {
    const missing = new TailnetShare({ app: 1, content: 2 }, () => [], { binary: () => undefined });
    expect(await missing.set(true)).toMatchObject({ state: 'error', installed: false, error: expect.stringMatching(/isn't installed/) });
    const loggedOut = new TailnetShare({ app: 1, content: 2 }, () => [], { binary: () => '/bin/tailscale', self: async () => parseStatus(JSON.stringify({ BackendState: 'NeedsLogin' })), log: () => {}, settleMs: 0 });
    expect(await loggedOut.set(true)).toMatchObject({ state: 'error', error: expect.stringMatching(/needslogin/i) });
    const f = fakeServe();
    const share = new TailnetShare({ app: 1, content: 2 }, () => [], { binary: () => '/bin/tailscale', self, serve: f.serve, log: () => {}, settleMs: 0 });
    await share.set(true);
    f.log('tailscale: Serve is not enabled on your tailnet. To enable, visit: https://login.tailscale.com/f/serve?node=abc');
    expect(share.status()).toMatchObject({ state: 'error', link: 'https://login.tailscale.com/f/serve?node=abc' });
    f.log('tailscale: Available within your tailnet: https://mac.tail1234.ts.net/');
    expect(share.status()).toMatchObject({ state: 'on' });
    f.exit('tailscale serve on :443 stopped (exit 1).');
    expect(share.status()).toMatchObject({ state: 'error', error: 'Tailscale Serve on :443 stopped (exit 1).' });
    expect(share.tailnet).toBeUndefined();
  });

  it('is switched from the viewer, saved, and lets the tailnet in only while on', async () => {
    const home = await tempHome();
    try {
      const f = fakeServe();
      const ws = await Workspace.open();
      const viewer = await startViewer(ws, { port: 0, tailscale: { deps: { binary: () => '/bin/tailscale', self, serve: f.serve, log: () => {}, settleMs: 0 } } });
      try {
        const owner = { host: 'mac.tail1234.ts.net', 'x-forwarded-for': '100.64.0.2', 'tailscale-user-login': 'chase@github' };
        const post = (on: boolean, extra: Record<string, string> = {}) => get(viewer.appPort, '/api/tailscale', { host: '127.0.0.1', 'x-arteffect': '1', 'content-type': 'application/json', ...extra }, 'POST', JSON.stringify({ on }));
        expect(JSON.parse((await get(viewer.appPort, '/api/tailscale', {})).text)).toMatchObject({ state: 'off', remote: false });
        expect((await get(viewer.appPort, '/api/exhibits', owner)).status).toBe(200); // no tailnet: nothing is checked
        const on = await post(true);
        expect(JSON.parse(on.text)).toMatchObject({ state: 'on', url: 'https://mac.tail1234.ts.net' });
        expect(readConfig().tailscale).toEqual({ enabled: true, port: viewer.appPort });
        expect((await get(viewer.appPort, '/api/exhibits', owner)).status).toBe(200);
        expect((await get(viewer.appPort, '/api/exhibits', { ...owner, 'tailscale-user-login': 'someone@else' })).status).toBe(403);
        // Someone on the tailnet can't switch it.
        expect((await post(false, { ...owner, origin: 'https://mac.tail1234.ts.net' })).status).toBe(403);
        expect(JSON.parse((await post(false)).text)).toMatchObject({ state: 'off' });
        expect(readConfig().tailscale).toBeUndefined();
      } finally {
        await viewer.close();
      }
      const deps = { binary: () => '/bin/tailscale', self, serve: f.serve, log: () => {}, settleMs: 0 };
      // Saved on: a viewer on another port (a throwaway one) leaves the share alone...
      const port = await freePort();
      updateConfig({ tailscale: { enabled: true, port } });
      const other = await startViewer(ws, { port: 0, tailscale: { deps } });
      expect(other.share?.status().state).toBe('off');
      await other.close();
      // ...and the viewer that turned it on comes back shared.
      const again = await startViewer(ws, { port, contentPort: 0, tailscale: { deps } });
      expect(again.share?.status().state).toBe('on');
      await again.close();
      expect(f.calls).toEqual({ started: 2, stopped: 2 });
    } finally {
      await home.cleanup();
    }
  });
});
