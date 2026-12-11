import { randomBytes } from 'node:crypto';
import { NOTE_COLORS, parseCanvas, textOf, type Canvas, type Note, type Provenance } from './manifest.js';
import type { ExhibitSnapshot } from './store.js';
import type { Workspace } from './workspace.js';
import { ArteffectError } from './errors.js';

/**
 * Sticky notes on a Board. They live in canvas.json, on the page (`pages[].notes`), so they
 * version with the exhibit and every agent that reads the exhibit reads them. A note stuck to an
 * artboard (`on`) keeps its place relative to that board and moves with it.
 *
 * Notes are context, not requests: saving one never wakes an agent. Comments do that.
 */

export type NoteColor = (typeof NOTE_COLORS)[number];
export type NoteAuthor = { kind: 'person' | 'agent'; name: string };

/** One change to a page's notes. `put` adds a note or changes the fields it names. */
export type NoteOp =
  | { op: 'put'; id?: string; text?: string; color?: string; on?: string | null; x?: number; y?: number; width?: number }
  | { op: 'remove'; id: string };

export const NOTE_WIDTH = 200;

export function newNoteId(): string {
  return 'n-' + randomBytes(3).toString('hex');
}

function nowIso(): string {
  return new Date().toISOString().replace(/\.\d+Z$/, 'Z');
}

/** Applies ops to a copy of the canvas. Unknown ids in a remove are ignored (someone else removed it first). */
export function applyNoteOps(canvas: Canvas, pageId: string | undefined, ops: NoteOp[], by: NoteAuthor): { canvas: Canvas; page: string; added: string[]; changed: string[]; removed: string[] } {
  const next = structuredClone(canvas);
  const page = pageId ? next.pages.find((p) => p.id === pageId) : next.pages[0];
  if (!page) throw new ArteffectError('invalid_arguments', `No page "${pageId}" on this board. Pages: ${next.pages.map((p) => p.id).join(', ')}`);
  const notes: Note[] = (page.notes ??= []);
  const boards = new Map(next.pages.flatMap((p) => p.artboards).map((b) => [b.id, b]));
  const added: string[] = [], changed: string[] = [], removed: string[] = [];
  for (const op of ops) {
    if (op.op === 'remove') {
      const i = notes.findIndex((n) => n.id === op.id);
      if (i >= 0) { notes.splice(i, 1); removed.push(op.id); }
      continue;
    }
    if (op.color !== undefined && !(NOTE_COLORS as readonly string[]).includes(op.color)) throw new ArteffectError('invalid_arguments', `Note color is one of ${NOTE_COLORS.join(', ')}`);
    if (op.on && !page.artboards.some((b) => b.id === op.on)) throw new ArteffectError('invalid_arguments', `No artboard "${op.on}" on page ${page.id}`);
    for (const k of ['x', 'y', 'width'] as const) if (op[k] !== undefined && !Number.isFinite(op[k])) throw new ArteffectError('invalid_arguments', `Note ${k} must be a number`);
    if (op.text !== undefined && op.text.length > 2000) throw new ArteffectError('invalid_arguments', 'A note holds up to 2,000 characters');
    let note = op.id ? notes.find((n) => n.id === op.id) : undefined;
    if (!note) {
      if (op.id && !/^[A-Za-z0-9_-]{1,64}$/.test(op.id)) throw new ArteffectError('invalid_arguments', `Bad note id "${op.id}"`);
      // A new note: a place to put it is required, and an empty note isn't kept.
      if (!op.text || !op.text.trim()) continue;
      note = { id: op.id ?? newNoteId(), text: op.text, x: 0, y: 0, by, at: nowIso() };
      if (op.x === undefined || op.y === undefined) {
        // No place given: next to its board's top right, or below everything else on the page.
        const b = op.on ? boards.get(op.on) : undefined;
        if (b) { note.x = b.width - NOTE_WIDTH / 2; note.y = 24 + notes.filter((n) => n.on === b.id).length * 40; }
        else {
          const maxY = Math.max(0, ...page.artboards.map((a) => a.y + a.height), ...notes.filter((n) => !n.on).map((n) => n.y + 180));
          const minX = Math.min(0, ...page.artboards.map((a) => a.x));
          note.x = minX; note.y = maxY + 60;
        }
      }
      notes.push(note);
      added.push(note.id);
    } else if (!changed.includes(note.id) && !added.includes(note.id)) changed.push(note.id);
    if (op.text !== undefined && op.text !== note.text) { note.text = op.text; note.at = nowIso(); }
    if (op.color !== undefined) note.color = op.color as NoteColor;
    if (op.width !== undefined) note.width = Math.round(Math.max(80, Math.min(1200, op.width)));
    if (op.on !== undefined) { if (op.on) note.on = op.on; else delete note.on; }
    if (op.x !== undefined) note.x = Math.round(op.x);
    if (op.y !== undefined) note.y = Math.round(op.y);
    // An emptied note goes away.
    if (!note.text.trim()) {
      notes.splice(notes.indexOf(note), 1);
      const a = added.indexOf(note.id);
      if (a >= 0) added.splice(a, 1);
      else { changed.splice(changed.indexOf(note.id), 1); removed.push(note.id); }
    }
  }
  if (!notes.length) delete page.notes;
  // Put keys in a steady order, so canvas.json diffs stay small.
  if (page.notes) page.notes = page.notes.map((n) => ({ id: n.id, text: n.text, ...(n.color && n.color !== 'butter' ? { color: n.color } : {}), ...(n.on ? { on: n.on } : {}), x: n.x, y: n.y, ...(n.width && n.width !== NOTE_WIDTH ? { width: n.width } : {}), ...(n.by ? { by: n.by } : {}), ...(n.at ? { at: n.at } : {}) }));
  return { canvas: next, page: page.id, added, changed, removed };
}

function summary(r: { added: string[]; changed: string[]; removed: string[] }): string {
  const part = (n: number, verb: string) => (n ? `${verb} ${n === 1 ? 'a note' : n + ' notes'}` : '');
  const s = [part(r.added.length, 'add'), part(r.changed.length, 'edit'), part(r.removed.length, 'remove')].filter(Boolean).join(', ');
  return s[0].toUpperCase() + s.slice(1);
}

/** Saves note changes on a Board as one new version. Returns null when nothing changed. */
export async function saveNotes(ws: Workspace, id: string, input: { page?: string; ops: NoteOp[]; by: NoteAuthor; provenance?: Provenance }): Promise<{ snap: ExhibitSnapshot; page: string; added: string[]; changed: string[]; removed: string[] } | null> {
  const store = ws.storeFor(id);
  const snap = await store.read(id);
  if (snap.manifest.type !== 'canvas') throw new ArteffectError('invalid_arguments', `${id} is not a Board; notes go on Boards`);
  const canvas = parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files);
  const r = applyNoteOps(canvas, input.page, input.ops, input.by);
  if (!r.added.length && !r.changed.length && !r.removed.length) return null;
  const saved = await store.patch(id, {
    writes: [{ path: snap.manifest.entry, content: JSON.stringify(r.canvas, null, 2) + '\n' }],
    summary: summary(r),
    provenance: input.provenance ?? { agent: input.by.kind === 'person' ? `person:${input.by.name}` : input.by.name },
  });
  return { snap: saved, page: r.page, added: r.added, changed: r.changed, removed: r.removed };
}

const AGENT_NAMES: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex', cursor: 'Cursor', opencode: 'OpenCode', gemini: 'Gemini' };

/** Notes as plain text, for `arteffect board notes` and agents. */
export function formatNotes(canvas: Canvas, pageId?: string): string {
  const pages = pageId ? canvas.pages.filter((p) => p.id === pageId) : canvas.pages;
  const out: string[] = [];
  for (const p of pages) {
    const notes = p.notes ?? [];
    if (!notes.length) continue;
    out.push(`Page ${p.name} (${p.id}): ${notes.length} note${notes.length === 1 ? '' : 's'}`);
    for (const n of notes) {
      const who = n.by ? (n.by.kind === 'agent' ? AGENT_NAMES[n.by.name] ?? n.by.name : n.by.name) : 'someone';
      const where = n.on ? `on ${n.on}` : 'on the canvas';
      out.push(`  ${n.id}  ${who}, ${where}${n.color && n.color !== 'butter' ? `, ${n.color}` : ''}`);
      for (const line of n.text.split('\n')) out.push(`    ${line}`);
    }
  }
  return out.length ? out.join('\n') : `No notes${pageId ? ` on page ${pageId}` : ''}.`;
}
