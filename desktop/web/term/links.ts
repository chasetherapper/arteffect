// Paths printed in a terminal (M1): the words on a line that may name a file, for the
// pane's link provider to check (terminal.rs term_links) and underline when they exist.
// Web addresses are the web-links addon's; OSC 8 links are xterm's own.

export interface Candidate {
  text: string;
  /** String offsets into the line, end exclusive. */
  start: number;
  end: number;
}

// Words are split on spaces, quotes and brackets; a path keeps its `:line:col`.
const WORD = /[^\s'"`<>()[\]{}|,;]+/g;
const URL = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
// `x.rs:12`: a file with a line number, even with no slash.
const FILE_AT_LINE = /^[\w.-]+\.\w+:\d+/;

/** The words in `line` that could be paths: with a slash, starting with ~, a file:// URL,
 * or `name.ext:line`. Not part of a web address; at most `max`. */
export function pathCandidates(line: string, max = 50): Candidate[] {
  const urls = [...line.matchAll(URL)].filter((m) => !/^file:/i.test(m[0])).map((m) => [m.index!, m.index! + m[0].length]);
  const inUrl = (i: number) => urls.some(([a, b]) => i >= a && i < b);
  const out: Candidate[] = [];
  for (const m of line.matchAll(WORD)) {
    let text = m[0];
    const start = m.index!;
    if (inUrl(start)) continue;
    // Trailing punctuation from prose ("see src/x.rs.").
    text = text.replace(/[.:]+$/, '');
    if (text.length < 2 || /^\/+$/.test(text)) continue;
    const pathy = text.includes('/') || text.startsWith('~') || FILE_AT_LINE.test(text);
    if (!pathy) continue;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/^file:\/\//i.test(text)) continue;
    // Numbers like 1/2 or dates like 2026/12/01 aren't worth a lookup.
    if (/^[\d/.:-]+$/.test(text)) continue;
    out.push({ text, start, end: start + text.length });
    if (out.length >= max) break;
  }
  return out;
}

/** Search is case sensitive only when the query has a capital (smart case). */
export const caseSensitive = (q: string) => q !== q.toLowerCase();
