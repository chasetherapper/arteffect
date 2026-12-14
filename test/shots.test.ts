import { describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodePng } from '../src/png.js';
import { readShot, saveShot, shotsOf, withShots } from '../src/shots.js';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { findBrowser, screenshotLive } from '../src/export.js';

describe('live board pictures', () => {
  it('keeps before and after per message and adds them to threads', async () => {
    const home = await mkdtemp(join(tmpdir(), 'shots-'));
    await saveShot(home, 'ex-1', 't1', 'm1', 'before', Buffer.from('a'));
    await saveShot(home, 'ex-1', 't1', 'm2', 'after', Buffer.from('b'));
    const idx = await shotsOf(home, 'ex-1');
    expect(idx).toEqual({ t1: { m1: { before: 't1-m1-before.png' }, m2: { after: 't1-m2-after.png' } } });
    expect((await readShot(home, 'ex-1', 't1-m2-after.png'))?.toString()).toBe('b');
    expect(await readShot(home, 'ex-1', '../x.png')).toBeNull();
    const threads = withShots([{ id: 't1', messages: [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }] }, { id: 't2', messages: [{ id: 'x' }] }], idx, (n) => '/s/' + n);
    expect(threads[0].messages).toEqual([{ id: 'm1', shots: { before: '/s/t1-m1-before.png' } }, { id: 'm2', shots: { after: '/s/t1-m2-after.png' } }, { id: 'm3' }]);
    expect(threads[1]).toEqual({ id: 't2', messages: [{ id: 'x' }] });
  });

  it('refuses ids that could leave the folder', async () => {
    const home = await mkdtemp(join(tmpdir(), 'shots-'));
    await expect(saveShot(home, '../x', 't', 'm', 'before', Buffer.from(''))).rejects.toThrow();
    await expect(saveShot(home, 'ex', '../t', 'm', 'before', Buffer.from(''))).rejects.toThrow();
  });
});

describe('screenshotLive', () => {
  it.skipIf(!findBrowser())('draws a page that keeps a connection open, in real time', { timeout: 30_000 }, async () => {
    // An open event stream never lets a virtual-time budget settle; a live app often has one.
    const streams: ServerResponse[] = [];
    const server = createServer((req, res) => {
      if (req.url === '/ev') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: hi\n\n'); streams.push(res); return; }
      res.writeHead(200, { 'content-type': 'text/html' }).end('<body style="margin:0;background:#fff"><script>new EventSource("/ev");setTimeout(()=>document.body.style.background="#f00",300)</script></body>');
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    try {
      const port = (server.address() as AddressInfo).port;
      const png = await screenshotLive(`http://127.0.0.1:${port}/`, { width: 200, height: 100, wait: 800, deadline: 15_000 });
      expect(streams.length).toBeGreaterThan(0);
      const shot = decodePng(png);
      expect([shot.width, shot.height]).toEqual([200, 100]);
      // The page starts white and turns red after 300 ms.
      const center = (50 * shot.width + 100) * 4;
      expect([...shot.data.slice(center, center + 4)]).toEqual([255, 0, 0, 255]);
      await expect(screenshotLive(`http://127.0.0.1:${port}/`, { width: 200, height: 100, wait: 5000, deadline: 500 })).rejects.toThrow(/longer than/);
    } finally {
      for (const s of streams) s.destroy();
      server.closeAllConnections();
      await new Promise((ok) => server.close(ok));
    }
  });
});
