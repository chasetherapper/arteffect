import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { FORMAT_INFO } from '../src/kinds.js';
import { cleanRegion, regionText, snapshotBytes } from '../src/regions.js';
import { encodePng } from '../src/png.js';
import { listFeedback } from '../src/comments.js';
import { formatThread } from '../src/mcp.js';
import { checkThreads } from '../src/conformance.js';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

const png = () => encodePng({ width: 2, height: 2, data: new Uint8Array(16).fill(200) });
const dataUrl = (b: Buffer) => 'data:image/png;base64,' + b.toString('base64');

describe('region comments (images and PDFs)', () => {
  it('images and PDFs take pinned regions, not element comments', () => {
    expect(FORMAT_INFO.image.capabilities).toMatchObject({ regionComments: true, elementComments: false });
    expect(FORMAT_INFO.pdf.capabilities).toMatchObject({ regionComments: true, elementComments: false, pages: true });
    expect(FORMAT_INFO.html.capabilities.regionComments).toBe(false);
  });

  it('cleans what a client sends: clamps, keeps a box inside its page, and drops junk', () => {
    expect(cleanRegion(undefined)).toBeUndefined();
    expect(cleanRegion({ x: 'a', y: 0.5 })).toBeUndefined();
    expect(cleanRegion({ x: 0.25, y: 0.5 })).toEqual({ x: 0.25, y: 0.5 });
    expect(cleanRegion({ x: -1, y: 2, page: 2, size: [612, 792], file: 'r.pdf' })).toEqual({ x: 0, y: 1, page: 2, size: [612, 792], file: 'r.pdf' });
    expect(cleanRegion({ x: 0.8, y: 0.1, w: 0.5, h: 0.2, page: 0 })).toEqual({ x: 0.8, y: 0.1, w: 0.2, h: 0.2 });
    // A box with no size is a pin.
    expect(cleanRegion({ x: 0.3, y: 0.3, w: 0, h: 0 })).toEqual({ x: 0.3, y: 0.3 });
    expect(cleanRegion({ x: 0.3, y: 0.3, page: 1.5, size: [1, -1] })).toEqual({ x: 0.3, y: 0.3 });
  });

  it('accepts only a PNG data URL as a snapshot', () => {
    const p = png();
    expect(snapshotBytes(dataUrl(p))?.equals(p)).toBe(true);
    expect(snapshotBytes('data:image/png;base64,' + Buffer.from('not a png at all, really not one').toString('base64'))).toBeUndefined();
    expect(snapshotBytes('data:image/jpeg;base64,' + p.toString('base64'))).toBeUndefined();
    expect(snapshotBytes(42)).toBeUndefined();
  });

  it('says where a region is in words and units an agent can use', () => {
    expect(regionText({ page: 2, x: 0.1, y: 0.4, w: 0.3, h: 0.1, size: [600, 800], file: 'r.pdf', snapshot: '/tmp/s.png' })).toBe(
      'On page 2 of r.pdf: a box from 10% across, 40% down, 30% wide and 10% tall (x 60, y 320, 180×80 pt of 600×800), measured from the top left.\n    Snapshot of that area: /tmp/s.png (open it to see what was pointed at)',
    );
    expect(regionText({ x: 0.5, y: 0.25, size: [200, 100] })).toBe('On the image: a pin at 50% across, 25% down (x 100, y 25 px of 200×100), measured from the top left.');
  });

  it('checks region anchors in a comments file', () => {
    const thread = (region: unknown) => ({ threads: [{ id: 'a1', status: 'open', version: 'v1', anchor: { region }, messages: [{ id: 'b1', author: { kind: 'person', name: 'Ada' }, body: 'hi', at: '2026-01-01T00:00:00.000Z' }], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }] });
    const check = (region: unknown) => { const out: string[] = []; checkThreads(thread(region), (level, m) => out.push(`${level}: ${m}`)); return out.filter((m) => m.includes('region')); };
    expect(check({ page: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.1, snapshot: '/a.png' })).toEqual([]);
    const bad = check({ page: 0, x: 2, y: 0.2 });
    expect(bad).toHaveLength(2);
    expect(bad.join('\n')).toContain('anchor.region.page');
    expect(bad.join('\n')).toContain('anchor.region.x');
  });

  describe('in the viewer', () => {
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
    const post = (path: string, body: unknown) =>
      fetch(`${viewer.url}${path}`, { method: 'POST', headers: { 'x-arteffect': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });

    it('draws pins and boxes in the picture itself, without inspect.js', async () => {
      const img = await ws.create({ name: 'Shot', files: { 'shot.png': png() } });
      const page = await (await fetch(`${viewer.contentOrigin}/a/${img.manifest.id}/latest/?inspect=1`)).text();
      expect(page).toContain('window.surfaces');
      expect(page).toContain('Click to pin a comment, or drag to mark an area');
      expect(page).toContain('crossorigin="anonymous"');
      expect(page).not.toContain('/__arteffect/inspect.js');
      const pdf = await ws.create({ name: 'Report', files: { 'report.pdf': new TextEncoder().encode('%PDF-1.4\n%%EOF\n').slice() } });
      const pdfPage = await (await fetch(`${viewer.contentOrigin}/a/${pdf.manifest.id}/latest/?inspect=1`)).text();
      expect(pdfPage).toContain('async crop(r, scale)');
      expect(pdfPage).toContain("type: 'pick'");
      expect(pdfPage).not.toContain('/__arteffect/inspect.js');
    });

    it('saves a region comment with its snapshot on disk, and hands both to agents', async () => {
      const pdf = await ws.create({ name: 'Report', files: { 'report.pdf': new TextEncoder().encode('%PDF-1.4\n%%EOF\n').slice() } });
      const id = pdf.manifest.id;
      const shot = png();
      const res = await post(`/api/exhibits/${id}/comments`, { body: 'This number is wrong', anchor: { region: { page: 2, x: 0.1, y: 0.4, w: 0.3, h: 0.1, size: [612, 792], file: 'report.pdf' } }, snapshot: dataUrl(shot) });
      expect(res.status).toBe(200);
      const { thread } = await res.json();
      const rg = thread.anchor.region;
      expect(rg).toMatchObject({ page: 2, x: 0.1, y: 0.4, w: 0.3, h: 0.1, size: [612, 792], file: 'report.pdf' });
      expect(rg.snapshot).toContain(`snapshots/${id}/`);
      expect(existsSync(rg.snapshot)).toBe(true);
      expect(readFileSync(rg.snapshot).equals(shot)).toBe(true);

      const [item] = await listFeedback(ws, { id });
      const text = formatThread(item);
      expect(text).toContain('On page 2 of report.pdf: a box from 10% across, 40% down, 30% wide and 10% tall (x 61, y 317, 184×79 pt of 612×792)');
      expect(text).toContain(`Snapshot of that area: ${rg.snapshot}`);

      // A pin with a snapshot that isn't a PNG still goes in, without one.
      const pin = await (await post(`/api/exhibits/${id}/comments`, { body: 'Here', anchor: { region: { x: 0.5, y: 0.5 } }, snapshot: 'data:text/html;base64,PGI+' })).json();
      expect(pin.thread.anchor.region).toEqual({ x: 0.5, y: 0.5 });
    });
  });
});
