import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FORMATS, FORMAT_INFO, KINDS, formatFromPath, kindOf, resolveFormat } from '../src/kinds.js';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

describe('kinds', () => {
  it('puts every format in one kind', () => {
    for (const f of FORMATS) expect(KINDS).toContain(kindOf(f));
    expect(['svg', 'mermaid', 'image', 'pdf'].map((f) => kindOf(f as never))).toEqual(['picture', 'picture', 'picture', 'picture']);
    expect(['html', 'markdown', 'data'].map((f) => kindOf(f as never))).toEqual(['page', 'page', 'page']);
    expect(kindOf('cad')).toBe('3d');
    expect(kindOf('canvas')).toBe('board');
  });

  it('works out the format from a file name', () => {
    expect(formatFromPath('notes.md')).toBe('markdown');
    expect(formatFromPath('sales.csv')).toBe('data');
    expect(formatFromPath('flow.mmd')).toBe('mermaid');
    expect(formatFromPath('shot.PNG')).toBe('image');
    expect(formatFromPath('report.pdf')).toBe('pdf');
    expect(formatFromPath('part.stl')).toBe('cad');
    expect(formatFromPath('canvas.json')).toBe('canvas');
    expect(formatFromPath('data.json')).toBe('data');
    expect(formatFromPath('notes.txt')).toBeUndefined();
  });

  it('resolves the format and entry from what a writer gave', () => {
    expect(resolveFormat({ files: { 'index.html': '', 'app.js': '' } })).toEqual({ type: 'html', entry: 'index.html' });
    expect(resolveFormat({ files: { 'plan.md': '' } })).toEqual({ type: 'markdown', entry: 'plan.md' });
    expect(resolveFormat({ files: { 'canvas.json': '', 'boards/a.html': '' } })).toEqual({ type: 'canvas', entry: 'canvas.json' });
    expect(resolveFormat({ entry: 'x.svg', files: { 'x.svg': '' } })).toEqual({ type: 'svg', entry: 'x.svg' });
    expect(resolveFormat({ source: 'model.py', files: { 'model.py': '' } })).toEqual({ type: 'cad', entry: 'model.step' });
    expect(resolveFormat({ type: 'data', files: { 'data.json': '' } })).toEqual({ type: 'data', entry: 'data.json' });
    expect(() => resolveFormat({ files: { 'a.md': '', 'b.md': '' } })).toThrow(/Pass entry/);
    expect(() => resolveFormat({ entry: 'a.txt', files: { 'a.txt': '' } })).toThrow(/Can't tell/);
  });

  it('only text formats are written by the exhibit tools', () => {
    expect(FORMATS.filter((f) => !FORMAT_INFO[f].capabilities.text)).toEqual(['image', 'pdf', 'cad']);
  });
});

describe('exhibits without a type', () => {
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

  it('are created from the entry file and listed by kind', async () => {
    const doc = await ws.create({ name: 'Plan', files: { 'plan.md': '# Plan' } });
    expect(doc.manifest).toMatchObject({ type: 'markdown', entry: 'plan.md' });
    const pic = await ws.create({ name: 'Flow', files: { 'diagram.mmd': 'graph TD; A-->B' } });
    expect(pic.manifest.type).toBe('mermaid');
    const items = await ws.list({ kind: 'picture' });
    expect(items.map((a) => a.id)).toEqual([pic.manifest.id]);
    expect(items[0].kind).toBe('picture');
  });

  it('still read when exhibit.json leaves the type out', async () => {
    const snap = await ws.create({ name: 'Old', type: 'svg', files: { 'index.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>' } });
    const file = join(home.dir, 'exhibits', snap.manifest.id, 'exhibit.json');
    const m = JSON.parse(await readFile(file, 'utf8'));
    delete m.type;
    await writeFile(file, JSON.stringify(m));
    const [item] = await ws.list({});
    expect(item).toMatchObject({ type: 'svg', kind: 'picture' });
  });

  it('show images and PDFs on the Picture stage', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const img = await ws.create({ name: 'Shot', files: { 'shot.png': png } });
    expect(img.manifest).toMatchObject({ type: 'image', entry: 'shot.png' });
    const base = `${viewer.contentOrigin}/a/${img.manifest.id}/latest/`;
    const page = await (await fetch(base)).text();
    expect(page).toContain('id="stage"');
    expect(page).toContain('src="shot.png"');
    expect((await fetch(base + 'shot.png')).headers.get('content-type')).toBe('image/png');

    const pdf = await ws.create({ name: 'Report', files: { 'report.pdf': new TextEncoder().encode('%PDF-1.4\n%%EOF\n').slice() } });
    expect(pdf.manifest.type).toBe('pdf');
    const pdfBase = `${viewer.contentOrigin}/a/${pdf.manifest.id}/latest/`;
    const pdfPage = await (await fetch(pdfBase)).text();
    expect(pdfPage).toContain('/__arteffect/vendor/pdfjs/build/pdf.min.mjs');
    expect((await fetch(pdfBase + 'report.pdf')).headers.get('content-type')).toBe('application/pdf');
    const vendor = await fetch(`${viewer.contentOrigin}/__arteffect/vendor/pdfjs/build/pdf.worker.min.mjs`);
    expect(vendor.status).toBe(200);
    expect(vendor.headers.get('content-type')).toContain('javascript');

    const detail = await (await fetch(`${viewer.url}/api/exhibits/${pdf.manifest.id}`)).json();
    expect(detail.kind).toBe('picture');
    expect(detail.capabilities).toMatchObject({ pages: true, handEdit: false });
  });
});
