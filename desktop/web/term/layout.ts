// A tab's split tree. Pure functions over immutable nodes, so they're easy to test
// (test/terminal-layout.test.ts) and to save: a saved layout is the same tree with
// daemon pane ids at the leaves (TTY7-ARCH §3: the front end owns layout).

/** `row`: side by side (split right). `column`: stacked (split down). */
export type Dir = 'row' | 'column';
export type Node<P> = { kind: 'leaf'; pane: P } | { kind: 'split'; dir: Dir; ratio: number; a: Node<P>; b: Node<P> };

export const leaf = <P>(pane: P): Node<P> => ({ kind: 'leaf', pane });

export function leaves<P>(n: Node<P>): P[] {
  return n.kind === 'leaf' ? [n.pane] : [...leaves(n.a), ...leaves(n.b)];
}

/** Put `added` beside `target`, splitting its space: after it (right of it, or below it),
 * or `before` it (left, above). `ratio` is the first one's share. */
export function splitAt<P>(n: Node<P>, target: P, dir: Dir, added: P, before = false, ratio = 0.5): Node<P> {
  if (n.kind === 'leaf') {
    if (n.pane !== target) return n;
    return before ? { kind: 'split', dir, ratio, a: leaf(added), b: n } : { kind: 'split', dir, ratio, a: n, b: leaf(added) };
  }
  return { ...n, a: splitAt(n.a, target, dir, added, before, ratio), b: splitAt(n.b, target, dir, added, before, ratio) };
}

/** The split holding `target` with its two sides swapped, the sizes kept with them. */
export function swapAround<P>(n: Node<P>, target: P): Node<P> {
  if (n.kind === 'leaf') return n;
  if ((n.a.kind === 'leaf' && n.a.pane === target) || (n.b.kind === 'leaf' && n.b.pane === target)) return { ...n, a: n.b, b: n.a, ratio: 1 - n.ratio };
  return { ...n, a: swapAround(n.a, target), b: swapAround(n.b, target) };
}

/** The tree without `target`; its sibling takes the space. Null when it was the only leaf. */
export function remove<P>(n: Node<P>, target: P): Node<P> | null {
  if (n.kind === 'leaf') return n.pane === target ? null : n;
  const a = remove(n.a, target);
  const b = remove(n.b, target);
  if (!a) return b;
  if (!b) return a;
  return a === n.a && b === n.b ? n : { ...n, a, b };
}

/** Map every leaf; leaves mapped to null drop out (a saved pane that's no longer alive). */
export function mapLeaves<P, Q>(n: Node<P>, f: (p: P) => Q | null): Node<Q> | null {
  if (n.kind === 'leaf') {
    const q = f(n.pane);
    return q === null ? null : leaf(q);
  }
  const a = mapLeaves(n.a, f);
  const b = mapLeaves(n.b, f);
  if (!a) return b;
  if (!b) return a;
  return { kind: 'split', dir: n.dir, ratio: clampRatio(n.ratio), a, b };
}

export const clampRatio = (r: number) => (Number.isFinite(r) ? Math.min(0.9, Math.max(0.1, r)) : 0.5);

/** A saved leaf: a terminal's daemon pane id, or an exhibit pane and the exhibit it shows (D28). */
export type Saved = number | { exhibit: string | null };

function savedLeaf(x: unknown): Saved | null {
  if (typeof x === 'number') return x;
  if (x && typeof x === 'object' && 'exhibit' in x) {
    const id = (x as { exhibit: unknown }).exhibit;
    return { exhibit: typeof id === 'string' && /^[a-z0-9-]+$/.test(id) ? id : null };
  }
  return null;
}

/** Read a saved tree back, refusing anything malformed (localStorage is user-editable). */
export function parse(x: unknown): Node<Saved> | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (o.kind === 'leaf') {
    const p = savedLeaf(o.pane);
    return p === null ? null : leaf(p);
  }
  if (o.kind !== 'split' || (o.dir !== 'row' && o.dir !== 'column')) return null;
  const a = parse(o.a);
  const b = parse(o.b);
  if (!a || !b) return a ?? b;
  return { kind: 'split', dir: o.dir, ratio: clampRatio(Number(o.ratio)), a, b };
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export type Way = 'left' | 'right' | 'up' | 'down';

/** The pane to move focus to from `from`, going `way`: the nearest one on that side that
 * overlaps it across the other axis. */
export function neighbor<P>(rects: Map<P, Rect>, from: P, way: Way): P | null {
  const r = rects.get(from);
  if (!r) return null;
  let best: P | null = null;
  let bestDist = Infinity;
  for (const [p, q] of rects) {
    if (p === from) continue;
    const across = way === 'left' || way === 'right' ? Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) : Math.min(r.right, q.right) - Math.max(r.left, q.left);
    if (across <= 0) continue;
    const dist = way === 'left' ? r.left - q.right : way === 'right' ? q.left - r.right : way === 'up' ? r.top - q.bottom : q.top - r.bottom;
    if (dist < -1) continue; // not on that side
    if (dist < bestDist) {
      bestDist = dist;
      best = p;
    }
  }
  return best;
}
