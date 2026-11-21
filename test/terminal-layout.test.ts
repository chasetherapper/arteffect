import { describe, expect, it } from 'vitest';
import { leaf, leaves, mapLeaves, neighbor, parse, remove, splitAt, swapAround, type Node, type Rect } from '../desktop/web/term/layout.js';

describe('terminal split tree', () => {
  it('splits a leaf in half, the new pane after it', () => {
    const t = splitAt(leaf(1), 1, 'row', 2);
    expect(t).toEqual({ kind: 'split', dir: 'row', ratio: 0.5, a: leaf(1), b: leaf(2) });
    const u = splitAt(t, 2, 'column', 3);
    expect(leaves(u)).toEqual([1, 2, 3]);
    expect(u.kind === 'split' && u.b.kind === 'split' && u.b.dir).toBe('column');
  });

  it('removing a pane gives its space to the sibling', () => {
    const t = splitAt(splitAt(leaf(1), 1, 'row', 2), 2, 'column', 3);
    expect(remove(t, 2)).toEqual({ kind: 'split', dir: 'row', ratio: 0.5, a: leaf(1), b: leaf(3) });
    expect(remove(leaf(1), 1)).toBeNull();
    expect(remove(t, 9)).toBe(t);
  });

  it('restoring drops panes that are gone', () => {
    const saved: Node<number> = { kind: 'split', dir: 'row', ratio: 0.3, a: leaf(7), b: { kind: 'split', dir: 'column', ratio: 0.5, a: leaf(8), b: leaf(9) } };
    const alive = new Set([7, 9]);
    expect(mapLeaves(saved, (id) => (alive.has(id) ? `p${id}` : null))).toEqual({ kind: 'split', dir: 'row', ratio: 0.3, a: leaf('p7'), b: leaf('p9') });
    expect(mapLeaves(saved, () => null)).toBeNull();
  });

  it('splits before the target too (left of it, or above), with a given share', () => {
    expect(splitAt(leaf(1), 1, 'row', 2, true, 0.65)).toEqual({ kind: 'split', dir: 'row', ratio: 0.65, a: leaf(2), b: leaf(1) });
  });

  it('restores exhibit panes beside terminals, dropping bad exhibit ids', () => {
    const t = parse({ kind: 'split', dir: 'row', ratio: 0.65, a: { kind: 'leaf', pane: { exhibit: 'q3-plan' } }, b: { kind: 'leaf', pane: 7 } });
    expect(t).toEqual({ kind: 'split', dir: 'row', ratio: 0.65, a: leaf({ exhibit: 'q3-plan' }), b: leaf(7) });
    expect(parse({ kind: 'leaf', pane: { exhibit: '../x' } })).toEqual(leaf({ exhibit: null }));
    expect(parse({ kind: 'leaf', pane: 'seven' })).toBeNull();
  });

  it('swaps a pane with its neighbor, sizes going with them', () => {
    const t = splitAt(leaf(1), 1, 'row', 2, false, 0.35);
    expect(swapAround(t, 1)).toEqual({ kind: 'split', dir: 'row', ratio: 0.65, a: leaf(2), b: leaf(1) });
    const u = splitAt(t, 2, 'column', 3);
    expect(leaves(swapAround(u, 3))).toEqual([1, 3, 2]);
  });

  it('parses saved layouts defensively', () => {
    expect(parse({ kind: 'leaf', pane: 4 })).toEqual(leaf(4));
    expect(parse({ kind: 'split', dir: 'row', ratio: 5, a: { kind: 'leaf', pane: 1 }, b: { kind: 'leaf', pane: 2 } })).toMatchObject({ ratio: 0.9 });
    expect(parse({ kind: 'split', dir: 'diagonal', a: leaf(1), b: leaf(2) })).toBeNull();
    expect(parse({ kind: 'split', dir: 'row', ratio: 0.5, a: { kind: 'leaf', pane: 'x' }, b: leaf(2) })).toEqual(leaf(2));
    expect(parse('nope')).toBeNull();
  });

  it('finds the neighbouring pane in a direction', () => {
    // 1 | 2
    //   | 3
    const r = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom });
    const rects = new Map([
      [1, r(0, 0, 100, 100)],
      [2, r(101, 0, 200, 50)],
      [3, r(101, 51, 200, 100)],
    ]);
    expect(neighbor(rects, 1, 'right')).toBe(2);
    expect(neighbor(rects, 3, 'left')).toBe(1);
    expect(neighbor(rects, 2, 'down')).toBe(3);
    expect(neighbor(rects, 3, 'up')).toBe(2);
    expect(neighbor(rects, 1, 'left')).toBeNull();
  });
});
