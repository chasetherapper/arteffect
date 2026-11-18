/**
 * Tables: reading a data exhibit (a JSON array, CSV or TSV) as rows, and writing a person's
 * edits back into the same file without disturbing what they didn't touch. Unchanged CSV
 * lines are kept byte for byte (quoting and all), JSON keeps its key order, value types and
 * indentation, and line endings and the trailing newline stay as they were.
 */

export interface Table {
  head: string[];
  rows: string[][];
}

/** One row of an edited table: `from` is its index in the table it was read from (absent for a new row). */
export interface EditedRow {
  from?: number;
  cells: string[];
}

const extOf = (file: string) => file.split('.').pop()?.toLowerCase();
const isDelimited = (file: string) => extOf(file) === 'csv' || extOf(file) === 'tsv';
const sepOf = (file: string) => (extOf(file) === 'tsv' ? '\t' : ',');

/** Splits one CSV or TSV line, honouring double quotes, and notes which cells were quoted. */
function splitCells(line: string, sep: string): { cells: string[]; quoted: boolean[] } {
  const cells: string[] = [];
  const quoted: boolean[] = [];
  let cur = '';
  let q = false;
  let wasQuoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') { q = true; wasQuoted = true; }
    else if (c === sep) { cells.push(cur); quoted.push(wasQuoted); cur = ''; wasQuoted = false; }
    else cur += c;
  }
  cells.push(cur);
  quoted.push(wasQuoted);
  return { cells, quoted };
}

const cellText = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Where the rows live in a JSON data file: the array itself, or the first array value of an object. */
function jsonRows(text: string): { data: unknown; key?: string; arr: unknown[] } | null {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return null; }
  if (Array.isArray(data)) return { data, arr: data };
  if (data && typeof data === 'object') {
    const key = Object.keys(data).find((k) => Array.isArray((data as Record<string, unknown>)[k]));
    if (key === undefined) return null;
    return { data, key, arr: (data as Record<string, unknown[]>)[key] };
  }
  return null;
}

type Shape = 'arrays' | 'objects' | 'values';
function shapeOf(arr: unknown[]): Shape {
  if (arr.every((r) => Array.isArray(r))) return 'arrays';
  if (arr.every((r) => r && typeof r === 'object')) return 'objects';
  return 'values';
}

/** Rows for a data exhibit shown as a table: a JSON array, or CSV/TSV. Null when it isn't tabular. */
export function tableRows(file: string, text: string): Table | null {
  if (isDelimited(file)) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
    if (!lines.length) return null;
    const [head, ...rest] = lines.map((l) => splitCells(l, sepOf(file)).cells);
    return { head, rows: rest };
  }
  const found = jsonRows(text);
  if (!found || !found.arr.length) return null;
  const arr = found.arr;
  const shape = shapeOf(arr);
  if (shape === 'arrays') {
    const [head, ...rest] = arr as unknown[][];
    return { head: head.map(cellText), rows: rest.map((r) => r.map(cellText)) };
  }
  if (shape === 'values') return { head: ['value'], rows: arr.map((r) => [cellText(r)]) };
  const head = [...new Set(arr.flatMap((r) => Object.keys(r as object)))];
  return { head, rows: arr.map((r) => head.map((k) => cellText((r as Record<string, unknown>)[k]))) };
}

/**
 * A cell typed back into JSON: it takes the type of the value it replaces (or, in a new row,
 * of the column's first value), so numbers stay numbers and nested values stay nested.
 */
function jsonValue(text: string, prior: unknown): unknown {
  if (typeof prior === 'number' && text.trim() !== '' && Number.isFinite(Number(text))) return Number(text);
  if (typeof prior === 'boolean' && (text === 'true' || text === 'false')) return text === 'true';
  if (prior && typeof prior === 'object') {
    try { const v = JSON.parse(text); if (v && typeof v === 'object') return v; } catch { /* keep as text */ }
  }
  if (text === '' && prior !== undefined && typeof prior !== 'string') return null;
  return text;
}

const sameCells = (a: string[], b: string[]) => a.length === b.length && a.every((c, i) => c === b[i]);

/**
 * Writes edited rows back into a data file's text. `rows` is the whole table after the
 * edit, in order: each row says which original row it came from (if any), so removed rows
 * drop out, new rows slot in, and rows nobody changed are written exactly as they were.
 * The header stays as it is. Throws when the file isn't a table.
 */
export function editTable(file: string, text: string, rows: EditedRow[]): string {
  const table = tableRows(file, text);
  if (!table) throw new Error(`${file} isn't a table`);
  const width = table.head.length;
  const clean = rows.map((r) => {
    const from = Number.isInteger(r.from) && r.from! >= 0 && r.from! < table.rows.length ? r.from : undefined;
    const cells = Array.from({ length: width }, (_, i) => String(r.cells[i] ?? '').replace(/\r?\n/g, ' '));
    return { from, cells };
  });
  const untouched = clean.length === table.rows.length && clean.every((r, i) => r.from === i && sameCells(r.cells, table.rows[i]));
  if (untouched) return text;
  return isDelimited(file) ? editDelimited(file, text, table, clean) : editJson(text, clean);
}

function editDelimited(file: string, text: string, table: Table, rows: { from?: number; cells: string[] }[]): string {
  const sep = sepOf(file);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const trailing = /\r?\n$/.test(text);
  const lines = text.split(/\r?\n/);
  if (trailing) lines.pop();
  // Everything up to and including the header line stays as is.
  const headAt = lines.findIndex((l) => l.trim() !== '');
  const dataLines = lines.slice(headAt + 1).filter((l) => l.trim() !== '');
  const parsed = dataLines.map((l) => splitCells(l, sep));
  // A column every row quotes is quoted in new and changed rows too.
  const alwaysQuoted = table.head.map((_, i) => parsed.length > 0 && parsed.every((p) => p.quoted[i]));
  const needsQuotes = (v: string) => v.includes(sep) || v.includes('"') || v !== v.trim();
  const write = (v: string, quote: boolean) => (quote || needsQuotes(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
  const out = rows.map((r) => {
    if (r.from !== undefined && sameCells(r.cells, table.rows[r.from])) return dataLines[r.from];
    const was = r.from !== undefined ? parsed[r.from].quoted : [];
    return r.cells.map((v, i) => write(v, !!was[i] || alwaysQuoted[i])).join(sep);
  });
  return [...lines.slice(0, headAt + 1), ...out].join(eol) + (trailing ? eol : '');
}

function editJson(text: string, rows: { from?: number; cells: string[] }[]): string {
  const found = jsonRows(text)!;
  const arr = found.arr;
  const shape = shapeOf(arr);
  const table = tableRows('x.json', text)!;
  const offset = shape === 'arrays' ? 1 : 0;
  const body = arr.slice(offset);
  // A value from each column, to type the cells of new rows.
  const sample = table.head.map((k, i) =>
    body.map((r) => (shape === 'objects' ? (r as Record<string, unknown>)[k] : shape === 'arrays' ? (r as unknown[])[i] : r)).find((v) => v !== null && v !== undefined),
  );
  const next = rows.map((r) => {
    const base = r.from !== undefined ? body[r.from] : undefined;
    const before = r.from !== undefined ? table.rows[r.from] : undefined;
    if (shape === 'values') return before && before[0] === r.cells[0] ? base : jsonValue(r.cells[0], base ?? sample[0]);
    if (shape === 'arrays') {
      const row = base ? [...(base as unknown[])] : [];
      r.cells.forEach((v, i) => {
        if (before && before[i] === v) return;
        if (!before && v === '' && i >= row.length) return;
        row[i] = jsonValue(v, base ? (base as unknown[])[i] : sample[i]);
      });
      return row;
    }
    const obj: Record<string, unknown> = base ? { ...(base as Record<string, unknown>) } : {};
    table.head.forEach((k, i) => {
      const v = r.cells[i];
      if (before && before[i] === v) return;
      if (v === '' && !(k in obj)) return; // an empty cell for a key the row doesn't have
      obj[k] = jsonValue(v, k in obj ? obj[k] : sample[i]);
    });
    return obj;
  });
  const all = offset ? [arr[0], ...next] : next;
  const data = found.key === undefined ? all : { ...(found.data as Record<string, unknown>), [found.key]: all };
  const indent = text.match(/\n([ \t]+)\S/)?.[1] ?? (text.trim().includes('\n') ? 2 : undefined);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  let out = JSON.stringify(data, null, indent);
  if (eol !== '\n') out = out.replace(/\n/g, eol);
  return out + (/\r?\n$/.test(text) ? eol : '');
}
