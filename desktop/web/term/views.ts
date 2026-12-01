// The sidebar's split views (D31), as saved trees: pure functions over them, so they're easy
// to test (test/terminal-layout.test.ts). A split view is a split tree of two or more shells
// and exhibits; a shell or exhibit is in one split view at most, and on its own otherwise.
import { leaf, leaves, mapLeaves, type Node, type Saved } from './layout.js';

export interface SplitView {
  id: number;
  root: Node<Saved>;
  /** Its pane last active, as an index into its leaves. */
  active: number;
  /** Ctrl+Shift+E hid its exhibit panes. */
  exhibitsHidden?: boolean;
}

/** A shell's or exhibit's key, as the sidebar names it: `t<pane>` or `e<exhibit id>`. An
 * exhibit pane still asking which exhibit has none. */
export function keyOf(s: Saved): string | null {
  return typeof s === 'number' ? `t${s}` : s.exhibit ? `e${s.exhibit}` : null;
}

/** A key from the sidebar back to what it names (the sidebar is another origin: check it). */
export function parseKey(k: string): Saved | null {
  if (/^t[1-9][0-9]{0,15}$/.test(k)) return Number(k.slice(1));
  if (/^e[a-z0-9-]+$/.test(k)) return { exhibit: k.slice(1) };
  return null;
}

/** `s` with only the leaves `keep` says yes to: [] when fewer than two are left, as it's no
 * longer a split view. */
export function prune(s: SplitView, keep: (x: Saved) => boolean): SplitView[] {
  const all = leaves(s.root);
  const root = mapLeaves(s.root, (x) => (keep(x) ? x : null));
  if (!root || root.kind !== 'split') return [];
  if (leaves(root).length === all.length) return [s];
  const was = all[s.active];
  const active = Math.max(0, leaves(root).indexOf(was));
  return [{ ...s, root, active }];
}

/** The split views with `v`'s shells and exhibits taken out of every other one. */
export function dedupe(views: SplitView[], v: SplitView): SplitView[] {
  const mine = new Set(leaves(v.root).map(keyOf).filter((k) => k !== null));
  return views.flatMap((s) => (s === v ? [s] : prune(s, (x) => !mine.has(keyOf(x) ?? ''))));
}

/** Where two split views share a shell or exhibit, the earlier one keeps it. */
export function firstWins(views: SplitView[]): SplitView[] {
  const used = new Set<string>();
  const out: SplitView[] = [];
  for (const s of views) {
    const kept = prune(s, (x) => {
      const k = keyOf(x);
      return k === null || !used.has(k);
    });
    for (const k of kept) {
      out.push(k);
      for (const x of leaves(k.root)) {
        const key = keyOf(x);
        if (key) used.add(key);
      }
    }
  }
  return out;
}

/** A new split view's tree: `added` beside `target`, or an exhibit left of a terminal with
 * `exhibitShare` of the width (the workbench's usual shape). */
export function pair(target: Saved, added: Saved, exhibitShare: number): Node<Saved> {
  const tIsTerm = typeof target === 'number';
  const aIsTerm = typeof added === 'number';
  if (tIsTerm !== aIsTerm) {
    const [ex, term] = tIsTerm ? [added, target] : [target, added];
    return { kind: 'split', dir: 'row', ratio: exhibitShare, a: leaf(ex), b: leaf(term) };
  }
  return { kind: 'split', dir: 'row', ratio: 0.5, a: leaf(target), b: leaf(added) };
}
