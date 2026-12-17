import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { Frames } from '../src/term-bridge.js';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

describe('term bridge frames', () => {
  it('splits length-prefixed frames across chunks', () => {
    const f = new Frames();
    const got: string[] = [];
    const frame = (s: string) => { const b = Buffer.from(s); const h = Buffer.alloc(4); h.writeUInt32LE(b.length); return Buffer.concat([h, b]); };
    const all = Buffer.concat([frame('one'), frame(''), frame('three')]);
    f.push(all.subarray(0, 5), (x) => got.push(x.toString()));
    f.push(all.subarray(5, 12), (x) => got.push(x.toString()));
    f.push(all.subarray(12), (x) => got.push(x.toString()));
    expect(got).toEqual(['one', '', 'three']);
  });
});

/** A stand-in for `arteffect-session --web`: answers each request with a reply frame. */
const FAKE = `#!/usr/bin/env node
if (process.argv.includes('--help')) { console.log('arteffect-session --web'); process.exit(0); }
const rl = require('node:readline').createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const req = JSON.parse(line);
  const body = Buffer.from(JSON.stringify({ id: req.id, ok: true, result: { op: req.op } }));
  const head = Buffer.alloc(8); head.writeUInt32LE(body.length + 4, 0); head.writeUInt32LE(0xffffffff, 4);
  process.stdout.write(Buffer.concat([head, body]));
});
`;

function talk(url: string, headers: Record<string, string>): Promise<{ status?: number; reply?: unknown }> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, { headers });
    ws.on('unexpected-response', (_req, res) => { resolve({ status: res.statusCode }); ws.terminate(); });
    ws.on('error', () => resolve({}));
    ws.on('open', () => ws.send(JSON.stringify({ op: 'panes', id: 7 })));
    ws.on('message', (data: Buffer) => {
      expect(data.readUInt32LE(0)).toBe(0xffffffff);
      resolve({ reply: JSON.parse(data.subarray(4).toString()) });
      ws.close();
    });
  });
}

describe('shells in the browser', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let viewer: Viewer;
  const tailnet = { origin: 'https://mac.tail1234.ts.net', contentOrigin: 'https://mac.tail1234.ts.net:8443', allow: ['chase@github', 'friend@github'], owner: 'chase@github' };
  const via = (login: string) => ({ host: 'mac.tail1234.ts.net', 'x-forwarded-for': '100.64.0.2', 'tailscale-user-login': login, origin: tailnet.origin });
  beforeEach(async () => {
    home = await tempHome();
    delete process.env.ARTEFFECT_SESSION_BIN;
    viewer = await startViewer(await Workspace.open(), { port: 0, tailnet });
  });
  afterEach(async () => {
    delete process.env.ARTEFFECT_SESSION_BIN;
    await viewer.close();
    await home.cleanup();
  });

  it('offers none without the app’s session binary', async () => {
    expect(await (await fetch(viewer.url + '/api/term/status')).json()).toEqual({ available: false, reason: 'Shells need the arteffect app on this computer.' });
  });

  it('offers none with an app too old for them', async () => {
    const bin = join(home.dir, 'old-session');
    writeFileSync(bin, '#!/bin/sh\necho "arteffect-session --stdio"\n');
    chmodSync(bin, 0o755);
    process.env.ARTEFFECT_SESSION_BIN = bin;
    expect((await (await fetch(viewer.url + '/api/term/status')).json()).reason).toBe('Shells need a newer arteffect app on this computer.');
  });

  it('lets this computer’s page and the tailnet owner in, and nobody else', async () => {
    const bin = join(home.dir, 'fake-session');
    writeFileSync(bin, FAKE);
    chmodSync(bin, 0o755);
    process.env.ARTEFFECT_SESSION_BIN = bin;
    expect(await (await fetch(viewer.url + '/api/term/status')).json()).toEqual({ available: true });
    const ws = viewer.url.replace('http', 'ws') + '/api/term';
    const local = await talk(ws, { origin: viewer.url });
    expect(local.reply).toEqual({ id: 7, ok: true, result: { op: 'panes' } });
    expect((await talk(ws, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await talk(ws, {})).status).toBe(403);
    expect((await talk(ws, via('chase@github'))).reply).toEqual({ id: 7, ok: true, result: { op: 'panes' } });
    // Sharing lets a friend look at exhibits, never at a shell.
    expect((await talk(ws, via('friend@github'))).status).toBe(403);
    expect((await talk(ws, { ...via('chase@github'), origin: 'https://evil.example' })).status).toBe(403);
  });
});
