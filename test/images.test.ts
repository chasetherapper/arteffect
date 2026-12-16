import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { Workspace } from '../src/workspace.js';
import { parseCanvas } from '../src/manifest.js';
import { formatImages, imageFileName, saveImages, sniffImage } from '../src/images.js';
import { formatThread } from '../src/mcp.js';
import { tempHome } from './helpers.js';

/** A tiny valid PNG of the given size (one gray pixel row repeated). */
function png(w: number, h: number): Uint8Array {
  const crc = (buf: Buffer) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type: string, body: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(body.length); const tb = Buffer.concat([Buffer.from(type, 'latin1'), body]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(tb)); return Buffer.concat([len, tb, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h, 128); for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

const canvasJson = JSON.stringify({ pages: [{ id: 'main', name: 'Main', artboards: [{ id: 'home', name: 'Home', file: 'boards/home.html', x: 0, y: 0, width: 400, height: 600 }] }] });
const person = { kind: 'person' as const, name: 'chase' };
const agent = { kind: 'agent' as const, name: 'claude-code' };

describe('image formats', () => {
  it('reads the size of PNG, GIF and JPEG pictures and refuses other files', () => {
    expect(sniffImage(png(30, 20))).toEqual({ ext: 'png', width: 30, height: 20 });
    const gif = Buffer.from('GIF89a\x10\x00\x08\x00', 'latin1');
    expect(sniffImage(gif)).toEqual({ ext: 'gif', width: 16, height: 8 });
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x32, 0x00, 0x64, 0x03]);
    expect(sniffImage(jpg)).toEqual({ ext: 'jpg', width: 100, height: 50 });
    expect(sniffImage(Buffer.from('<svg></svg>'))).toBeUndefined();
    expect(imageFileName('My Screenshot 2026.png', png(2, 2), 'png')).toMatch(/^images\/my-screenshot-2026-[0-9a-f]{8}\.png$/);
  });
});

describe('pictures on Boards', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let id: string;
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
    id = (await ws.create({ name: 'Inspo', type: 'canvas', files: { 'canvas.json': canvasJson, 'boards/home.html': '<h1>Home</h1>' } })).manifest.id;
  });
  afterEach(() => home.cleanup());

  it('adds a picture as a file in the exhibit, moves and resizes it, and removes the file with the last use', async () => {
    const a = await saveImages(ws, id, { ops: [{ op: 'put', id: 'img-a', bytes: png(1280, 800), name: 'Tidepool pricing.png', x: -700, y: 0, width: 480, source: 'https://example.com/pricing' }], by: person });
    expect(a!.added).toEqual(['img-a']);
    const canvas = parseCanvas(a!.snap.files['canvas.json'] as string, a!.snap.files);
    const im = canvas.pages[0].images![0];
    expect(im).toMatchObject({ id: 'img-a', name: 'Tidepool pricing.png', x: -700, y: 0, width: 480, height: 300, size: [1280, 800], source: 'https://example.com/pricing', by: person });
    expect(im.file).toMatch(/^images\/tidepool-pricing-[0-9a-f]{8}\.png$/);
    expect(a!.snap.files[im.file]).toBeInstanceOf(Uint8Array);
    const dir = ws.storeFor(id).folderOf(id)!;
    expect(existsSync(join(dir, im.file))).toBe(true);

    const b = await saveImages(ws, id, { ops: [{ op: 'put', id: 'img-a', x: -600, width: 240 }], by: person });
    expect(b!.changed).toEqual(['img-a']);
    expect(b!.images[0]).toMatchObject({ x: -600, y: 0, width: 240, height: 150 });

    // The same picture twice is one file; it stays until neither uses it.
    const c = await saveImages(ws, id, { ops: [{ op: 'put', id: 'img-b', bytes: png(1280, 800), name: 'Tidepool pricing.png' }], by: agent });
    expect(c!.images[1].file).toBe(im.file);
    expect(c!.images[1].x).toBeLessThan(-600); // placed left of everything when no place is given
    await saveImages(ws, id, { ops: [{ op: 'remove', id: 'img-a' }], by: person });
    expect(existsSync(join(dir, im.file))).toBe(true);
    const d = await saveImages(ws, id, { ops: [{ op: 'remove', id: 'img-b' }], by: person });
    expect(existsSync(join(dir, im.file))).toBe(false);
    expect(JSON.parse(d!.snap.files['canvas.json'] as string).pages[0]).not.toHaveProperty('images');
  });

  it('refuses files that are not pictures, and images on other kinds', async () => {
    await expect(saveImages(ws, id, { ops: [{ op: 'put', bytes: new TextEncoder().encode('<svg/>'), name: 'x.svg' }], by: person })).rejects.toThrow('Only PNG, JPEG, GIF and WebP');
    await expect(saveImages(ws, id, { ops: [{ op: 'put', id: 'nope', x: 1 }], by: person })).rejects.toThrow('No image "nope"');
    const page = (await ws.create({ name: 'Page', files: { 'index.html': '<p>hi</p>' } })).manifest.id;
    await expect(saveImages(ws, page, { ops: [{ op: 'put', bytes: png(4, 4) }], by: person })).rejects.toThrow('not a Board');
  });

  it('lists pictures with paths agents can open, and says which picture a comment is on', async () => {
    const a = await saveImages(ws, id, { ops: [{ op: 'put', id: 'img-a', bytes: png(64, 32), name: 'Hero', x: 0, y: 700 }], by: agent });
    const canvas = parseCanvas(a!.snap.files['canvas.json'] as string, a!.snap.files);
    const dir = ws.storeFor(id).folderOf(id)!;
    const text = formatImages(canvas, undefined, dir);
    expect(text).toContain('img-a  "Hero", added by Claude Code, 64×32 px');
    expect(text).toContain(join(dir, a!.images[0].file));
    expect(await readFile(join(dir, a!.images[0].file))).toHaveLength(png(64, 32).length);
    const t = formatThread({
      id: 't1', exhibit: { id, name: 'Inspo' }, status: 'open', version: a!.snap.version, createdAt: '', updatedAt: '',
      anchor: { page: 'main', at: { x: 10, y: 710 }, image: 'img-a', region: { x: 0.25, y: 0.5, w: 0.5, h: 0.25, size: [64, 32], file: a!.images[0].file, snapshot: '/tmp/snap.png' } },
      messages: [{ id: 'm1', author: { kind: 'person', name: 'chase' }, body: 'Use this glow', at: '' }],
    } as never);
    expect(t).toContain('image img-a');
    expect(t).toContain('On picture img-a');
    expect(t).not.toContain('On empty canvas space');
    expect(t).toContain('Snapshot of that area: /tmp/snap.png');
  });
});
