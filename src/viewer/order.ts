/**
 * Sidebar ordering: the exhibits a person pinned and the order they dragged each group into,
 * both kept as lists of exhibit ids. Pure functions, written as plain JavaScript (types aside)
 * because the viewer inlines their source into its page script.
 */

/**
 * Puts `items` in a saved order. Items whose ids aren't in `saved` (new exhibits) come first,
 * in the order they came in (most recent first), then the saved ones in saved order. Saved
 * ids with no item (deleted, or not shown) are skipped.
 */
export function arrange<T extends { id: string }>(items: T[], saved: readonly string[] | undefined): T[] {
  if (!Array.isArray(saved) || !saved.length) return items.slice();
  const at = new Map<string, number>();
  saved.forEach((id, i) => { if (!at.has(id)) at.set(id, i); });
  const fresh = items.filter((a) => !at.has(a.id));
  const kept = items.filter((a) => at.has(a.id)).sort((x, y) => (at.get(x.id) as number) - (at.get(y.id) as number));
  return fresh.concat(kept);
}

/** `ids` with `id` moved (or added) just before `before`, or to the end when `before` is null or not there. */
export function putBefore(ids: readonly string[], id: string, before: string | null): string[] {
  const out = ids.filter((x) => x !== id);
  const at = before === null ? -1 : out.indexOf(before);
  out.splice(at < 0 ? out.length : at, 0, id);
  return out;
}

/**
 * The sidebar's groups (projects) in an order that never changes by itself: `saved` as it is,
 * then the `keys` it doesn't name yet, in the order they came in. A group nothing shows for
 * right now keeps its place for when it's back.
 */
export function keepOrder(saved: readonly string[] | undefined, keys: readonly string[]): string[] {
  const out: string[] = [];
  const have = new Set<string>();
  for (const k of (Array.isArray(saved) ? saved : []).concat(keys)) {
    if (typeof k !== 'string' || !k || have.has(k)) continue;
    have.add(k);
    out.push(k);
  }
  return out;
}

/** The page script's copy of these helpers. */
export const ORDER_JS = [arrange, putBefore, keepOrder].map((f) => f.toString()).join('\n');
