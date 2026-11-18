import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { checkExhibit, formatReport, type CheckReport } from '../src/check.js';
import { findBrowser } from '../src/export.js';
import { createServer } from '../src/mcp.js';
import { Workspace } from '../src/workspace.js';
import { tempHome } from './helpers.js';

const hasBrowser = !!findBrowser();
const kinds = (r: CheckReport, view = 0) => r.views[view].issues.map((i) => `${i.level}:${i.kind}`);

describe('render check', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
  });
  afterEach(async () => {
    await home.cleanup();
  });

  it('skips 3D models', async () => {
    const a = await ws.create({ name: 'Part', type: 'cad', entry: 'part.stl', files: { 'part.stl': 'solid x\nendsolid x\n' } });
    const r = await checkExhibit(ws, a.manifest.id);
    expect(r.skipped).toMatch(/3D models/);
    expect(formatReport(r)).toContain('not checked');
  });

  it('names a missing artboard before starting a browser', async () => {
    const a = await ws.create({ name: 'Flows', type: 'canvas', files: { 'canvas.json': JSON.stringify({ pages: [{ id: 'p', name: 'Main', artboards: [{ id: 'a', name: 'A', file: 'a.html', x: 0, y: 0, width: 400, height: 300 }] }] }), 'a.html': '<h1>A</h1>' } });
    await expect(checkExhibit(ws, a.manifest.id, { board: 'nope' })).rejects.toThrow(/No artboard "nope"/);
  });

  it('says which browsers it needs when none is found', async () => {
    const a = await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi</h1>' } });
    const saved = process.env.ARTEFFECT_BROWSER;
    process.env.ARTEFFECT_BROWSER = '/no/such/browser';
    try {
      await expect(checkExhibit(ws, a.manifest.id)).rejects.toThrow(/Chrome, Chromium, Edge or Brave/);
    } finally {
      if (saved === undefined) delete process.env.ARTEFFECT_BROWSER;
      else process.env.ARTEFFECT_BROWSER = saved;
    }
  });

  it('collapses problems repeated at another width', () => {
    const issue = { level: 'error' as const, kind: 'exception' as const, message: 'ReferenceError: x is not defined', where: 'index.html:1' };
    const view = (w: number) => ({ label: `index.html at ${w}x800`, file: 'index.html', width: w, height: 800, issues: [issue], text: 0, visuals: 0 });
    const text = formatReport({ id: 'p-1', name: 'P', type: 'html', version: 'abcdef123456789', ok: false, views: [view(1280), view(390)] });
    expect(text.match(/ReferenceError/g)).toHaveLength(1);
    expect(text).toContain('(1 problem as above)');
    expect(text).toContain('Fix these before showing');
  });

  describe.skipIf(!hasBrowser)('in a browser', () => {
    it('finds script errors, missing files, blocked hosts and blank pages, sandboxed like the viewer', async () => {
      const a = await ws.create({
        name: 'Broken', type: 'html', files: {
          'index.html': '<!doctype html><div id="app"></div><img src="logo.png"><script src="https://cdn.example.com/chart.js"></script><script>try { localStorage.x = 1 } catch (e) { console.error("storage: " + e.name) }</script><script>render()</script>',
        },
      });
      const r = await checkExhibit(ws, a.manifest.id, { widths: [1280] });
      expect(r.ok).toBe(false);
      const k = kinds(r);
      expect(k).toContain('error:exception');
      expect(k).toContain('error:blank');
      const issues = r.views[0].issues;
      expect(issues.find((i) => i.kind === 'exception')!.message).toMatch(/render is not defined/);
      expect(issues.find((i) => i.kind === 'request')).toMatchObject({ message: '404 for logo.png', hint: expect.stringContaining('no file "logo.png"') });
      expect(issues.find((i) => i.kind === 'blocked')!.hint).toContain('"cdn.example.com" to permissions.network');
      // The viewer's frames have no same-origin access, so storage throws there too.
      expect(issues.find((i) => i.kind === 'console')!.message).toContain('storage: SecurityError');
      expect(r.views[0].png!.subarray(1, 4).toString()).toBe('PNG');
    }, 60_000);

    it('passes a clean page and warns about sideways scrolling only where it happens', async () => {
      const a = await ws.create({ name: 'Wide', type: 'html', files: { 'index.html': '<!doctype html><meta name="viewport" content="width=device-width"><h1>Hello</h1><table class="grid" style="width:700px"><tr><td>a</td></tr></table>' } });
      const r = await checkExhibit(ws, a.manifest.id);
      expect(r.ok).toBe(true);
      expect(r.views.map((v) => v.width)).toEqual([1280, 390]);
      expect(kinds(r, 0)).toEqual([]);
      expect(kinds(r, 1)).toEqual(['warning:overflow']);
      expect(r.views[1].issues[0].where).toContain('table.grid');
      expect(formatReport(r)).toContain('renders, with 1 warning');
    }, 60_000);

    it('renders Markdown, SVG and Mermaid the way the viewer does', async () => {
      const md = await ws.create({ name: 'Notes', type: 'markdown', files: { 'index.md': '# Notes\n\nSome text.' } });
      const svg = await ws.create({ name: 'Dot', type: 'svg', files: { 'index.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' } });
      const flow = await ws.create({ name: 'Flow', type: 'mermaid', files: { 'diagram.mmd': 'flowchart LR\n  A --> B' } });
      for (const x of [md, svg, flow]) {
        const r = await checkExhibit(ws, x.manifest.id, { widths: [1280], screenshot: false });
        expect(r.ok, formatReport(r)).toBe(true);
        expect(r.views[0].text + r.views[0].visuals).toBeGreaterThan(0);
        expect(r.views[0].png).toBeUndefined();
      }
    }, 60_000);

    it('reports a Mermaid syntax error with its message', async () => {
      const a = await ws.create({ name: 'Flow', type: 'mermaid', files: { 'diagram.mmd': 'flowchart LR\n  A --> -->> B[' } });
      const r = await checkExhibit(ws, a.manifest.id, { screenshot: false });
      expect(r.ok).toBe(false);
      expect(r.views[0].issues[0].message).toMatch(/Parse error on line 2/);
      expect(r.views[0].issues[0].where).toBeUndefined();
    }, 60_000);

    it('checks each canvas artboard at its own size', async () => {
      const boards = [
        { id: 'phone', name: 'Phone', file: 'phone.html', x: 0, y: 0, width: 390, height: 300 },
        { id: 'ok', name: 'Fine', file: 'ok.html', x: 480, y: 0, width: 600, height: 400 },
      ];
      const a = await ws.create({
        name: 'Screens', type: 'canvas', files: {
          'canvas.json': JSON.stringify({ pages: [{ id: 'main', name: 'Main', artboards: boards }] }),
          'phone.html': '<!doctype html><style>body{margin:0}</style><div style="height:900px">Tall</div>',
          'ok.html': '<!doctype html><h1>Fine</h1>',
        },
      });
      const r = await checkExhibit(ws, a.manifest.id);
      expect(r.views.map((v) => [v.file, v.width, v.height])).toEqual([['phone.html', 390, 300], ['ok.html', 600, 400]]);
      expect(r.views[0].issues[0].message).toMatch(/900px tall in a 300px artboard/);
      expect(kinds(r, 1)).toEqual([]);
      const one = await checkExhibit(ws, a.manifest.id, { board: 'ok' });
      expect(one.views).toHaveLength(1);
    }, 60_000);

    it('returns the report and screenshots over MCP', async () => {
      const a = await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<!doctype html><h1>Hi</h1><script>oops()</script>' } });
      const [x, y] = InMemoryTransport.createLinkedPair();
      await createServer().connect(x);
      const client = new Client({ name: 'test-agent', version: '1.0.0' });
      await client.connect(y);
      try {
        const res = (await client.callTool({ name: 'exhibit_check', arguments: { id: a.manifest.id } })) as { content: { type: string; text?: string; mimeType?: string }[]; structuredContent: any };
        expect(res.content[0].text).toContain('oops is not defined');
        expect(res.content.filter((c) => c.type === 'image').map((c) => c.mimeType)).toEqual(['image/png', 'image/png']);
        expect(res.structuredContent.ok).toBe(false);
        expect(res.structuredContent.views[0].png).toBeUndefined();
      } finally {
        await client.close();
      }
    }, 60_000);
  });
});
