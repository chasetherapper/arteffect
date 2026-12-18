import { mkdir, readFile } from 'node:fs/promises';
import { serial, writeFileAtomic } from './file-lock.js';
import { join } from 'node:path';

/**
 * The sidebar's arrangement: the order each group's rows were dragged into and the rows
 * pinned, kept in the home store. The viewer keeps them in localStorage too, but the Mac app's
 * WKWebView can drop recent localStorage writes when the app quits, and each viewer origin has
 * its own, so this file is what a page starts from.
 */
export interface SidebarLayout {
  /** Group key (a repo's path, '' for Loose) to its rows' keys, in order. */
  order: Record<string, string[]>;
  pinned: string[];
  /** False until something was saved: a viewer then hands over what its localStorage has. */
  saved: boolean;
}

const file = (home: string) => join(home, 'sidebar.json');
const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length < 2000))].slice(0, 5000) : []);

/** Keeps only well-formed order lists and pins. */
export function cleanLayout(raw: unknown): { order: Record<string, string[]>; pinned: string[] } {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const order: Record<string, string[]> = {};
  if (r.order && typeof r.order === 'object' && !Array.isArray(r.order)) {
    for (const [k, v] of Object.entries(r.order as Record<string, unknown>).slice(0, 2000)) {
      const list = ids(v);
      if (list.length) order[k] = list;
    }
  }
  return { order, pinned: ids(r.pinned) };
}

export async function readSidebar(home: string): Promise<SidebarLayout> {
  try {
    return { ...cleanLayout(JSON.parse(await readFile(file(home), 'utf8'))), saved: true };
  } catch {
    return { order: {}, pinned: [], saved: false };
  }
}

export async function writeSidebar(home: string, patch: unknown): Promise<SidebarLayout> {
  const next = cleanLayout(patch);
  // In the order they were asked for, so the layout saved last is the one kept.
  return serial(file(home), async () => {
    await mkdir(home, { recursive: true });
    await writeFileAtomic(file(home), JSON.stringify(next, null, 2) + '\n');
    return { ...next, saved: true };
  });
}
