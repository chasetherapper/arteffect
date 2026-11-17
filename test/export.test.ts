import { afterEach, describe, expect, it } from 'vitest';
import { exportCanvas, findBrowser } from '../src/export.js';
import type { ExhibitSnapshot } from '../src/store.js';

const canvas = (boards: object[]): ExhibitSnapshot => ({
  version: 'abc123',
  store: 'home',
  manifest: { name: 'Flows', type: 'canvas', entry: 'canvas.json' } as ExhibitSnapshot['manifest'],
  files: {
    'canvas.json': JSON.stringify({ pages: [{ id: 'p', name: 'Main', artboards: boards }] }),
    'a.html': '<h1>A</h1>',
  },
});

describe('exportCanvas', () => {
  const saved = process.env.ARTEFFECT_BROWSER;
  afterEach(() => { if (saved === undefined) delete process.env.ARTEFFECT_BROWSER; else process.env.ARTEFFECT_BROWSER = saved; });

  it('only exports canvas exhibits', async () => {
    const snap = canvas([]);
    snap.manifest = { ...snap.manifest, type: 'html', entry: 'a.html' } as ExhibitSnapshot['manifest'];
    await expect(exportCanvas(snap)).rejects.toThrow(/Only canvas/);
  });

  it('names a missing board', async () => {
    await expect(exportCanvas(canvas([{ id: 'a', name: 'A', file: 'a.html' }]), { board: 'nope' })).rejects.toThrow(/No artboard "nope"/);
  });

  it('says which browsers it needs when none is found', async () => {
    process.env.ARTEFFECT_BROWSER = '/no/such/browser';
    expect(findBrowser()).toBeNull();
    await expect(exportCanvas(canvas([{ id: 'a', name: 'A', file: 'a.html' }]))).rejects.toThrow(/Chrome, Chromium, Edge or Brave/);
  });
});
