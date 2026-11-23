import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { appendPerf, cleanRecord, clearPerf, ContentTimings, formatPerf, perfLogPath, readPerf } from '../src/perf.js';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

describe('load timings', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => {
    home = await tempHome();
  });
  afterEach(() => home.cleanup());

  it('keeps only known fields at sane sizes', () => {
    expect(cleanRecord(null)).toBeUndefined();
    expect(cleanRecord({ boards: 3 })).toBeUndefined();
    const r = cleanRecord({ exhibit: 'x', page: 'p', fetchMs: 12.4, firstMs: -1, allMs: 'no', boards: 2, extra: 1, timings: [{ id: 'a', queued: 1, started: 2, loaded: 3.6, static: true, junk: 'x' }, { nope: 1 }, 'bad'] })!;
    expect(r).toMatchObject({ exhibit: 'x', page: 'p', fetchMs: 12, firstMs: undefined, allMs: undefined, boards: 2, loadedBoards: 1 });
    expect(r.timings).toEqual([{ id: 'a', queued: 1, started: 2, loaded: 4, gaveUp: undefined, static: true }]);
    expect('extra' in r).toBe(false);
  });

  it('appends, reads, formats and clears the log, and keeps it small', () => {
    expect(readPerf(home.dir)).toEqual([]);
    expect(formatPerf([])).toMatch(/No load timings yet/);
    const r = cleanRecord({ exhibit: 'heavy', page: 'main', browser: 'webkit', fetchMs: 40, firstMs: 300, allMs: 2100, boards: 2, timings: [{ id: 'a', queued: 0, started: 10, loaded: 300 }, { id: 'b', queued: 0, started: 20, loaded: 2100 }] })!;
    r.server = { requests: 4, totalMs: 30, maxMs: 12 };
    appendPerf(home.dir, r);
    const out = formatPerf(readPerf(home.dir));
    expect(out).toContain('heavy / main  webkit');
    expect(out).toContain('2/2 artboards loaded; fetch 40ms, first 300ms, all 2100ms, server 4 files in 30ms (slowest 12ms)');
    expect(out.indexOf('b: loaded in 2080ms')).toBeLessThan(out.indexOf('a: loaded in 290ms'));
    // A log past a megabyte keeps its newest records.
    mkdirSync(join(home.dir, 'perf'), { recursive: true });
    writeFileSync(perfLogPath(home.dir), (JSON.stringify({ ...r, exhibit: 'old', timings: [], pad: 'x'.repeat(4000) }) + '\n').repeat(300));
    appendPerf(home.dir, r);
    const lines = readFileSync(perfLogPath(home.dir), 'utf8').trim().split('\n');
    expect(lines.length).toBe(300);
    expect(JSON.parse(lines[lines.length - 1]).exhibit).toBe('heavy');
    clearPerf(home.dir);
    expect(readPerf(home.dir)).toEqual([]);
  });

  it('sums server time per exhibit since a moment', () => {
    const t = new ContentTimings();
    const from = Date.now();
    t.content('a', 5);
    t.content('a', 7.6);
    t.content('b', 100);
    expect(t.since('a', from)).toEqual({ requests: 2, totalMs: 13, maxMs: 8 });
    expect(t.since('a', Date.now() + 1000).requests).toBe(0);
  });

  describe('in the viewer', () => {
    let viewer: Viewer;
    afterEach(() => viewer?.close());

    it('records a board load the page posts, with the server time, and serves versions from memory', async () => {
      const ws = await Workspace.open();
      const files = { 'canvas.json': JSON.stringify({ pages: [{ id: 'main', name: 'Main', artboards: [{ id: 'a', name: 'A', file: 'a.html', x: 0, y: 0, width: 100, height: 100 }] }] }), 'a.html': '<h1>A</h1>', 'kit.css': 'h1{}' };
      const c = await ws.create({ name: 'Board', type: 'canvas', files });
      viewer = await startViewer(ws, { port: 0 });
      const t0 = Date.now();
      const page = await fetch(`${viewer.contentOrigin}/a/${c.manifest.id}/${c.version}/a.html?inspect=1`);
      expect(page.headers.get('cache-control')).toContain('max-age');
      expect(await page.text()).toMatch(/inspect\.js\?v=[0-9a-f]{12}/);
      expect(await (await fetch(`${viewer.contentOrigin}/a/${c.manifest.id}/${c.version}/kit.css`)).text()).toBe('h1{}');
      // "latest" can change, so the browser must ask again.
      expect((await fetch(`${viewer.contentOrigin}/a/${c.manifest.id}/latest/a.html`)).headers.get('cache-control')).not.toContain('max-age');
      const res = await fetch(`${viewer.url}/api/perf`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-arteffect': '1' },
        body: JSON.stringify({ exhibit: c.manifest.id, page: 'main', startedAt: t0, firstMs: 20, allMs: 20, boards: 1, timings: [{ id: 'a', queued: 0, started: 1, loaded: 20 }] }),
      });
      expect(res.status).toBe(200);
      const [rec] = readPerf(home.dir);
      expect(rec).toMatchObject({ exhibit: c.manifest.id, page: 'main', loadedBoards: 1 });
      expect(rec.server!.requests).toBe(3);
      expect((await fetch(`${viewer.url}/api/perf`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-arteffect': '1' }, body: '{}' })).status).toBe(400);
    });
  });
});

describe('reading one version', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => {
    home = await tempHome();
  });
  afterEach(() => home.cleanup());

  it('reads text and binary files in one go, and hands out copies of what it keeps', async () => {
    const ws = await Workspace.open();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 10, 13, 255]);
    const c = await ws.create({ name: 'Mixed', type: 'html', files: { 'index.html': '<p>one\n</p>\n', 'img/x.png': png, 'empty.txt': '' } });
    const a = await ws.readVersion(c.manifest.id, c.version);
    expect(a.files['index.html']).toBe('<p>one\n</p>\n');
    expect(a.files['empty.txt']).toBe('');
    expect(Array.from(a.files['img/x.png'] as Uint8Array)).toEqual(Array.from(png));
    a.files['index.html'] = 'changed';
    a.manifest.name = 'changed';
    const b = await ws.readVersion(c.manifest.id, c.version);
    expect(b.files['index.html']).toBe('<p>one\n</p>\n');
    expect(b.manifest.name).toBe('Mixed');
    // An older version still reads as it was after a newer save.
    const next = await ws.home.patch(c.manifest.id, { writes: [{ path: 'index.html', content: 'two' }] });
    expect((await ws.readVersion(c.manifest.id, c.version)).files['index.html']).toBe('<p>one\n</p>\n');
    expect((await ws.readVersion(c.manifest.id, next.version)).files['index.html']).toBe('two');
    await expect(ws.readVersion(c.manifest.id, 'f'.repeat(40))).rejects.toThrow();
  });
});
