/**
 * Writing an edited Markdown page back to its file without rewriting what nobody touched.
 *
 * The page editor (page-editor/editor.mjs) turns Markdown into a document and back. Turning
 * it back normalizes the Markdown (tables get padded, `*` bullets become `-`, and so on), so
 * saving the whole document would make every hand edit a diff of the whole file. Instead each
 * top-level block of the original keeps its exact text, unless the block itself changed.
 *
 * Shared by the editor (bundled into it) and the tests. No DOM, no editor: the caller says how
 * each block reads once serialized.
 */

/** One top-level block of the original file (a marked token, not counting blank space). */
export interface OriginalBlock {
  /** Its exact text in the file. */
  raw: string;
  /** How each document node it became reads once serialized. Empty if it became none. */
  keys: string[];
}

/** Front matter (a leading --- block) isn't Markdown: it's kept aside and put back as it was. */
export function splitFrontMatter(source: string): { front: string; body: string } {
  const m = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)(?:[ \t]*\r?\n)*/.exec(source);
  return m ? { front: m[0], body: source.slice(m[0].length) } : { front: '', body: source };
}

/** Longest common subsequence of two lists of strings, as pairs of indexes. */
function lcs(a: string[], b: string[]): [number, number][] {
  const n = a.length, m = b.length;
  // Common ends first: a typical edit changes a block or two in the middle.
  let start = 0;
  while (start < n && start < m && a[start] === b[start]) start++;
  let endA = n, endB = m;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const rows = endA - start, cols = endB - start;
  const t: Uint32Array[] = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1));
  for (let i = rows - 1; i >= 0; i--)
    for (let j = cols - 1; j >= 0; j--) t[i][j] = a[start + i] === b[start + j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out: [number, number][] = [];
  for (let k = 0; k < start; k++) out.push([k, k]);
  let i = 0, j = 0;
  while (i < rows && j < cols) {
    if (a[start + i] === b[start + j]) { out.push([start + i, start + j]); i++; j++; }
    else if (t[i + 1][j] >= t[i][j + 1]) i++;
    else j++;
  }
  for (let k = 0; endA + k < n; k++) out.push([endA + k, endB + k]);
  return out;
}

/**
 * The page as Markdown: original blocks that are still there word for word keep their text;
 * everything else is the editor's own Markdown for it. `current` is the serialized text of
 * each top-level node of the edited document, in order.
 */
export function spliceMarkdown(original: OriginalBlock[], current: string[]): string {
  const flat: { block: number; key: string }[] = [];
  original.forEach((b, i) => b.keys.forEach((key) => flat.push({ block: i, key })));
  const pairs = lcs(flat.map((f) => f.key), current);
  const matchOf = new Map<number, number>(pairs);
  // A block is kept when all its nodes are still there, next to each other.
  const kept = new Map<number, number>(); // block -> first current node
  let at = 0;
  original.forEach((b, i) => {
    const first = at;
    at += b.keys.length;
    if (!b.keys.length) return;
    const js = b.keys.map((_, k) => matchOf.get(first + k));
    if (js.every((j, k) => j !== undefined && j === js[0]! + k)) kept.set(i, js[0]!);
  });
  // A block that became no nodes (an HTML comment, say) rides along with the next kept block,
  // or the previous one at the end.
  const blockAt = new Map<number, number[]>(); // first current node -> blocks to write there
  const tail: number[] = [];
  let carry: number[] = [];
  original.forEach((b, i) => {
    if (!b.keys.length) { carry.push(i); return; }
    if (!kept.has(i)) { carry = []; return; }
    blockAt.set(kept.get(i)!, [...carry, i]);
    carry = [];
  });
  if (carry.length) {
    const last = [...kept.keys()].pop();
    if (last !== undefined && last === original.length - 1 - carry.length) tail.push(...carry);
    else if (!kept.size && !current.length) tail.push(...carry);
  }
  const skip = new Set<number>();
  for (const [i, j] of kept) for (let k = 1; k < original[i].keys.length; k++) skip.add(j + k);
  const pieces: string[] = [];
  current.forEach((text, j) => {
    const blocks = blockAt.get(j);
    if (blocks) { for (const i of blocks) pieces.push(original[i].raw.replace(/\s+$/, '')); return; }
    if (skip.has(j)) return;
    const t = text.replace(/\s+$/, '');
    if (t) pieces.push(t);
  });
  for (const i of tail) pieces.push(original[i].raw.replace(/\s+$/, ''));
  return pieces.length ? pieces.join('\n\n') + '\n' : '';
}

/** What a blank page is called until it has a title. */
export const UNTITLED = 'Untitled';

/** A Markdown page's title: its first heading's text when that's the first thing on the page, as plain text. */
export function pageTitle(markdown: string): string | null {
  const m = /^#[ \t]+(.+?)[ \t#]*$/m.exec(splitFrontMatter(markdown).body.replace(/^\s+/, ''));
  if (!m || m.index !== 0) return null;
  const t = m[1].replace(/\*\*|__|==|~~|`/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, 120) : null;
}
