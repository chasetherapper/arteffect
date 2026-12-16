import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Workspace } from '../src/workspace.js';
import { Thumbs, thumbPlan } from '../src/thumbs.js';
import { tempHome } from './helpers.js';

const idOf = (s: { manifest: { id: string }; version: string }) => ({ id: s.manifest.id, version: s.version });
const canvas = (boards: object[]) => JSON.stringify({ app: { url: 'http://localhost:5173' }, pages: [{ id: 'p', name: 'Page', artboards: boards }] });

describe('card previews', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
  });
  afterEach(() => home.cleanup());

  it('draws a Board from its top-left artboard, skipping live ones', async () => {
    const files = {
      'canvas.json': canvas([
        { id: 'live', name: 'Live', path: '/', x: 0, y: -900, width: 1440, height: 900 },
        { id: 'b', name: 'B', file: 'b.html', x: 1500, y: 0, width: 1440, height: 900 },
        { id: 'a', name: 'A', file: 'boards/a one.html', x: 0, y: 0, width: 2400, height: 2400, mode: 'static' },
      ]),
      'b.html': '<p>b', 'boards/a one.html': '<p>a',
    };
    const c = idOf(await ws.create({ name: 'UI', type: 'canvas', files }));
    const plan = thumbPlan(await ws.read(c.id), 'http://c', c.id);
    expect(plan).toMatchObject({ url: `http://c/a/${c.id}/${c.version}/boards/a%20one.html?static=1`, width: 1600, height: 1050, scale: 0.5 });
  });

  it('draws a deck from its first slide and a page at the card shape', async () => {
    const d = idOf(await ws.create({ name: 'Deck', type: 'slides', files: { 'slides.md': '# One\n\n---\n\n# Two' } }));
    expect(thumbPlan(await ws.read(d.id), 'http://c', d.id)).toMatchObject({ url: `http://c/a/${d.id}/${d.version}/?thumb=1`, width: 1920, height: 1080 });
    const p = idOf(await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi' } }));
    expect(thumbPlan(await ws.read(p.id), 'http://c', p.id)).toMatchObject({ url: `http://c/a/${p.id}/${p.version}/`, width: 1280, height: 840 });
  });

  it('draws each version once, keeps only the newest and remembers failures', async () => {
    const p = idOf(await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi' } }));
    let draws = 0;
    const draw = async () => { draws++; return Buffer.from('png'); };
    const thumbs = new Thumbs(home.dir, (id, v) => ws.read(id, v), () => 'http://c', 2, draw as any, () => '/bin/chrome');
    const [a, b] = await Promise.all([thumbs.get(p.id, p.version), thumbs.get(p.id, 'latest')]);
    expect(a?.body.toString()).toBe('png');
    expect(b?.body.toString()).toBe('png');
    expect(draws).toBe(1);
    expect(existsSync(join(home.dir, 'thumbs', p.id, p.version + '.png'))).toBe(true);

    const next = await ws.storeFor(p.id).patch(p.id, { writes: [{ path: 'index.html', content: '<h1>Bye' }] });
    const failing = new Thumbs(home.dir, (id, v) => ws.read(id, v), () => 'http://c', 2, (async () => { draws++; throw new Error('no'); }) as any, () => '/bin/chrome');
    expect(await failing.get(p.id, next.version)).toBeNull();
    expect(await failing.get(p.id, next.version)).toBeNull();
    expect(draws).toBe(2);
    expect(existsSync(join(home.dir, 'thumbs', p.id, p.version + '.png'))).toBe(false);
    expect(await thumbs.get('../x', p.version)).toBeNull();
  });

  it('notes nothing when no browser is installed', async () => {
    const p = idOf(await ws.create({ name: 'Page', type: 'html', files: { 'index.html': '<h1>Hi' } }));
    const thumbs = new Thumbs(home.dir, (id, v) => ws.read(id, v), () => 'http://c', 2, (async () => Buffer.from('x')) as any, () => null);
    expect(await thumbs.get(p.id, p.version)).toBeNull();
    expect(existsSync(join(home.dir, 'thumbs', p.id))).toBe(false);
  });
});
