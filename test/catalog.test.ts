import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { GUIDES, KIND_ENTRIES, formatEntry, lookupEntry, searchCatalog } from '../src/catalog.js';
import { FORMAT_INFO, KINDS, kindOf } from '../src/kinds.js';
import { createServer } from '../src/mcp.js';
import { Workspace } from '../src/workspace.js';
import { startViewer, type Viewer } from '../src/viewer/server.js';
import { tempHome } from './helpers.js';

describe('kind catalog', () => {
  it('has an entry for every kind, built from the kinds table', () => {
    expect(KIND_ENTRIES.map((k) => k.id)).toEqual([...KINDS]);
    for (const k of KIND_ENTRIES) {
      expect(k.guides.length).toBeGreaterThan(0);
      for (const f of k.formats) expect(kindOf(f.format)).toBe(k.id);
    }
    for (const g of GUIDES) expect(kindOf(g.format)).toBe(g.kind);
  });

  it('finds the right guide for plain descriptions', () => {
    const best = (q: string) => searchCatalog(q)[0]?.id;
    expect(best('compare three pricing page options')).toBe('mockups');
    expect(best('mock up the settings screen')).toBe('mockups');
    expect(best('prototype the signup flow')).toBe('prototype');
    expect(best('flowchart of the deploy process')).toBe('diagram');
    expect(best('write up the launch plan')).toBe('document');
    expect(best('dashboard of weekly signups')).toBe('web-page');
    expect(best('a bracket for a shelf')).toBe('cad-model');
    expect(best('screenshot of the bug')).toBe('image');
    expect(best('csv of customers')).toBe('table');
    expect(searchCatalog('the')).toEqual([]);
  });

  it('looks entries up by id, title or format', () => {
    expect(lookupEntry('board')?.type).toBe('kind');
    expect(lookupEntry('Mockups to compare')?.id).toBe('mockups');
    expect(lookupEntry('mermaid')?.id).toBe('diagram');
    expect(lookupEntry('nope')).toBeUndefined();
    expect(formatEntry(lookupEntry('prototype')!)).toContain('## Example');
  });

  describe('examples', () => {
    let home: Awaited<ReturnType<typeof tempHome>>;
    beforeEach(async () => { home = await tempHome(); });
    afterEach(async () => { await home.cleanup(); });

    it('every text example creates a valid exhibit of its format', async () => {
      const ws = await Workspace.open();
      for (const g of GUIDES) {
        if ('command' in g.example) {
          expect(FORMAT_INFO[g.format].capabilities.text, g.id).toBe(false);
          continue;
        }
        const snap = await ws.create({ name: g.title, files: g.example.files, entry: g.example.entry });
        expect(snap.manifest.type, g.id).toBe(g.format);
      }
    });
  });
});

describe('exhibit_kinds tool', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let client: Client;
  beforeEach(async () => {
    home = await tempHome();
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer().connect(a);
    client = new Client({ name: 'test-agent', version: '1.0.0' });
    await client.connect(b);
  });
  afterEach(async () => {
    await client.close();
    await home.cleanup();
  });

  it('searches, reads one entry, and lists the catalog', async () => {
    const r = (await client.callTool({ name: 'exhibit_kinds', arguments: { query: 'clickable onboarding flow' } })) as any;
    expect(r.content[0].text).toMatch(/^Best match for "clickable onboarding flow": prototype/);
    expect(r.structuredContent.hits[0].kind).toBe('board');
    const one = (await client.callTool({ name: 'exhibit_kinds', arguments: { id: 'picture' } })) as any;
    expect(one.content[0].text).toContain('# Picture');
    const all = (await client.callTool({ name: 'exhibit_kinds', arguments: {} })) as any;
    expect(all.content[0].text).toContain('mockups');
    const res = await client.readResource({ uri: 'arteffect://kinds/diagram' });
    expect((res.contents[0] as any).text).toContain('diagram.mmd');
  });
});

describe('static artboards', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let viewer: Viewer;
  beforeEach(async () => {
    home = await tempHome();
    viewer = await startViewer(await Workspace.open(), { port: 0 });
  });
  afterEach(async () => {
    await viewer.close();
    await home.cleanup();
  });

  it('run only the comment script, not the page\'s own', async () => {
    const ws = await Workspace.open();
    const g = GUIDES.find((x) => x.id === 'mockups')!;
    const snap = await ws.create({ name: 'Options', files: (g.example as { files: Record<string, string> }).files });
    const url = `${viewer.contentOrigin}/a/${snap.manifest.id}/latest/boards/a.html?inspect=1`;
    const live = (await fetch(url)).headers.get('content-security-policy')!;
    expect(live).toContain("'unsafe-inline'");
    const still = (await fetch(url + '&static=1')).headers.get('content-security-policy')!;
    expect(still).toMatch(new RegExp(`script-src ${viewer.contentOrigin}/__arteffect/inspect.js;`));
    expect(still.match(/script-src[^;]*/)![0]).not.toContain('unsafe-inline');
    const detail = await (await fetch(`${viewer.url}/api/exhibits/${snap.manifest.id}`)).json();
    expect(detail.canvas.pages[0].artboards[0].mode).toBe('static');
  });
});
