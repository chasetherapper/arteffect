import { describe, expect, it } from 'vitest';
import { leaf, leaves, mapLeaves, neighbor, parse, remove, splitAt, type Node, type Rect } from '../desktop/web/term/layout.js';
import { dedupe, firstWins, keyOf, pair, parseKey, prune, type SplitView } from '../desktop/web/term/views.js';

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

describe('split views (D31)', () => {
  const ex = (id: string) => ({ exhibit: id });
  const view = (id: number, root: Node<number | { exhibit: string | null }>, active = 0): SplitView => ({ id, root, active });
  const row = <P>(a: P, b: P): Node<P> => ({ kind: 'split', dir: 'row', ratio: 0.5, a: leaf(a), b: leaf(b) });

  it('names shells and exhibits by key, and reads only well-formed keys back', () => {
    expect(keyOf(7)).toBe('t7');
    expect(keyOf(ex('notes'))).toBe('enotes');
    expect(keyOf({ exhibit: null })).toBeNull();
    expect(parseKey('t7')).toBe(7);
    expect(parseKey('enotes-2')).toEqual(ex('notes-2'));
    for (const bad of ['t0', 't', 'tx', 'e', 'e../x', 'eA', 'x1', 't1e5']) expect(parseKey(bad)).toBeNull();
  });

  it('puts an exhibit left of a terminal with most of the width, else the dragged one right', () => {
    const t = pair(3, ex('a'), 0.65);
    expect(t).toMatchObject({ dir: 'row', ratio: 0.65 });
    expect(leaves(t)).toEqual([ex('a'), 3]);
    expect(leaves(pair(ex('a'), 3, 0.65))).toEqual([ex('a'), 3]);
    expect(pair(1, 2, 0.65)).toMatchObject({ ratio: 0.5 });
    expect(leaves(pair(1, 2, 0.65))).toEqual([1, 2]);
  });

  it('stops being a split view when fewer than two are left, and keeps its active one', () => {
    const three: SplitView = view(1, { kind: 'split', dir: 'row', ratio: 0.5, a: leaf(1), b: row(2, 3) }, 2);
    const [s] = prune(three, (x) => x !== 1);
    expect(leaves(s.root)).toEqual([2, 3]);
    expect(s.active).toBe(1); // still 3
    expect(prune(view(2, row(1, 2)), (x) => x !== 1)).toEqual([]);
    const same = view(3, row(1, 2));
    expect(prune(same, () => true)[0]).toBe(same);
  });

  it('takes what a split view holds out of the others', () => {
    const a = view(1, row(1, ex('x')));
    const b = view(2, row(2, ex('x')));
    const c = view(3, { kind: 'split', dir: 'row', ratio: 0.5, a: leaf(4), b: row(5, 1) });
    const out = dedupe([a, b, c], a);
    expect(out.map((s) => s.id)).toEqual([1, 3]); // b had only 2 left
    expect(leaves(out[1].root)).toEqual([4, 5]);
  });

  it('keeps a shared shell or exhibit in the earlier split view when restoring', () => {
    const out = firstWins([view(1, row(1, 2)), view(2, row(2, 3)), view(3, row(3, 4)), view(4, row({ exhibit: null }, { exhibit: null }))]);
    expect(out.map((s) => s.id)).toEqual([1, 3, 4]); // 2 lost its 2 to 1; two empty exhibit panes don't clash
    expect(leaves(out[1].root)).toEqual([3, 4]);
  });
});
