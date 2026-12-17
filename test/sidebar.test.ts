import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanLayout, readSidebar, writeSidebar } from '../src/sidebar.js';

describe('sidebar layout', () => {
  it('is unsaved until written, then reads back', async () => {
    const home = await mkdtemp(join(tmpdir(), 'ae-sidebar-'));
    expect(await readSidebar(home)).toEqual({ order: {}, pinned: [], saved: false });
    await writeSidebar(home, { order: { '/r/box': ['gh-dash-1', 'a', 'b'] }, pinned: ['#t3'] });
    expect(await readSidebar(home)).toEqual({ order: { '/r/box': ['gh-dash-1', 'a', 'b'] }, pinned: ['#t3'], saved: true });
  });
  it('drops malformed entries', () => {
    expect(cleanLayout({ order: { a: ['x', 1, 'x', ''], b: 'no', c: [] }, pinned: 'no' })).toEqual({ order: { a: ['x'] }, pinned: [] });
    expect(cleanLayout(null)).toEqual({ order: {}, pinned: [] });
  });
});
