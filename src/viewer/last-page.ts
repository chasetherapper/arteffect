/**
 * The page a person was last on in each multi-page exhibit (a board's pages), kept as a map of
 * exhibit id to page id so switching away and back, or reloading, reopens that page. Pure
 * functions, written as plain JavaScript (types aside) because the viewer inlines their source
 * into its page script.
 */

/**
 * The page to open: the saved page when it still exists, otherwise the first page. Returns null
 * when there are no pages.
 */
export function pickPage(pages: readonly { id: string }[], saved: unknown): string | null {
  if (!Array.isArray(pages) || !pages.length) return null;
  return typeof saved === 'string' && pages.some((p) => p.id === saved) ? saved : pages[0].id;
}

/**
 * `saved` with `exhibit`'s last page set to `page`, as a new object. The exhibit moves to the
 * most recent end, and the oldest entries are dropped to keep at most `max`. Anything that isn't
 * a plain object of strings (a hand-edited or old pref) is treated as empty.
 */
export function notePage(saved: unknown, exhibit: string, page: string, max = 200): Record<string, string> {
  const out: Record<string, string> = {};
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    for (const [k, v] of Object.entries(saved)) if (k !== exhibit && typeof v === 'string') out[k] = v;
  }
  out[exhibit] = page;
  const keys = Object.keys(out);
  for (let i = 0; i < keys.length - max; i++) delete out[keys[i]];
  return out;
}

/** The page script's copy of these helpers. */
export const LAST_PAGE_JS = [pickPage, notePage].map((f) => f.toString()).join('\n');
