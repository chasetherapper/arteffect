/**
 * A file passed to `write` by a path like `out/q3.html` or `my-id/src/app.js`
 * most likely means the exhibit's `q3.html` or `src/app.js` (a copy made with
 * `show --out`), not a new nested file. Picks the longest existing path that
 * the given path ends with; otherwise keeps the path as given.
 */
export function matchExisting(path: string, existing: string[]): string {
  if (existing.includes(path)) return path;
  const hits = existing.filter((e) => path.endsWith('/' + e)).sort((a, b) => b.length - a.length);
  return hits[0] ?? path;
}
