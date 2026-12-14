import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Workspace } from '../src/workspace.js';
import { parseCanvas } from '../src/manifest.js';
import { applyNoteOps, formatNotes, saveNotes } from '../src/notes.js';
import { tempHome } from './helpers.js';

const canvasJson = (notes?: unknown[]) =>
  JSON.stringify({ pages: [{ id: 'main', name: 'Main', artboards: [{ id: 'pricing', name: 'Pricing', file: 'boards/pricing.html', x: 100, y: 0, width: 480, height: 360 }], ...(notes ? { notes } : {}) }] });
const files = (notes?: unknown[]) => ({ 'canvas.json': canvasJson(notes), 'boards/pricing.html': '<h1>Pro $12</h1>' });
const person = { kind: 'person' as const, name: 'chase' };
const agent = { kind: 'agent' as const, name: 'claude-code' };

describe('sticky note data', () => {
  it('keeps notes through canvas.json parsing and rejects duplicates and bad colors', () => {
    const c = parseCanvas(canvasJson([{ id: 'n-1', text: 'Hi', color: 'sky', on: 'pricing', x: 10, y: 20 }]), files());
    expect(c.pages[0].notes).toEqual([{ id: 'n-1', text: 'Hi', color: 'sky', on: 'pricing', x: 10, y: 20 }]);
    expect(() => parseCanvas(canvasJson([{ id: 'a', text: '', x: 0, y: 0 }, { id: 'a', text: '', x: 0, y: 0 }]), files())).toThrow('Duplicate note id');
    expect(() => parseCanvas(canvasJson([{ id: 'a', text: '', x: 0, y: 0, color: 'neon' }]), files())).toThrow();
    // A page without notes stays without them.
    expect(parseCanvas(canvasJson(), files()).pages[0]).not.toHaveProperty('notes');
  });

  it('drops empty notes and refuses bad input', () => {
    const canvas = parseCanvas(canvasJson([{ id: 'n-1', text: 'Hi', x: 0, y: 0 }]), files());
    const r = applyNoteOps(canvas, 'main', [{ op: 'put', text: '   ', x: 0, y: 0 }, { op: 'put', id: 'n-1', text: '' }], person);
    expect(r.added).toEqual([]);
    expect(r.removed).toEqual(['n-1']);
    expect(r.canvas.pages[0]).not.toHaveProperty('notes');
    expect(() => applyNoteOps(canvas, 'main', [{ op: 'put', text: 'x', color: 'neon' }], person)).toThrow('Note color');
    expect(() => applyNoteOps(canvas, 'main', [{ op: 'put', text: 'x', on: 'nope' }], person)).toThrow('No artboard');
    expect(() => applyNoteOps(canvas, 'other', [{ op: 'put', text: 'x' }], person)).toThrow('No page');
  });

  it('places a note with no place next to its board, or below everything', () => {
    const canvas = parseCanvas(canvasJson(), files());
    const r = applyNoteOps(canvas, undefined, [{ op: 'put', id: 'a', text: 'On it', on: 'pricing' }, { op: 'put', id: 'b', text: 'Free' }], agent);
    const [a, b] = r.canvas.pages[0].notes!;
    expect(a).toMatchObject({ on: 'pricing', x: 380, y: 24 });
    expect(b.y).toBeGreaterThan(360);
  });

  it('lists notes for agents', () => {
    const canvas = parseCanvas(canvasJson([{ id: 'n-1', text: 'Line one\nline two', on: 'pricing', x: 0, y: 0, by: agent }]), files());
    expect(formatNotes(canvas)).toBe('Page Main (main): 1 note\n  n-1  Claude Code, on pricing\n    Line one\n    line two');
    expect(formatNotes(parseCanvas(canvasJson(), files()))).toBe('No notes.');
  });
});

describe('sticky notes', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  let ws: Workspace;
  let id: string;
  beforeEach(async () => {
    home = await tempHome();
    ws = await Workspace.open();
    id = (await ws.create({ name: 'Pricing', type: 'canvas', files: files() })).manifest.id;
  });
  afterEach(() => home.cleanup());

  it('adds, edits, sticks, frees and removes notes as one version each save', async () => {
    const a = await saveNotes(ws, id, { ops: [{ op: 'put', id: 'n-a', text: 'Too many plans', on: 'pricing', x: 300, y: 40, color: 'rose' }, { op: 'put', text: 'Ship it', x: -300, y: 0 }], by: person });
    expect(a!.added).toHaveLength(2);
    let notes = JSON.parse(a!.snap.files['canvas.json'] as string).pages[0].notes;
    expect(notes[0]).toMatchObject({ id: 'n-a', text: 'Too many plans', color: 'rose', on: 'pricing', x: 300, y: 40, by: person });
    expect(notes[1]).toMatchObject({ text: 'Ship it', x: -300, y: 0, by: person });
    expect(notes[1]).not.toHaveProperty('color'); // butter is the default, left out

    const b = await saveNotes(ws, id, { ops: [{ op: 'put', id: 'n-a', on: null, x: 700, y: 40 }, { op: 'put', id: notes[1].id, text: 'Ship it today', color: 'sage' }], by: agent });
    expect(b!.changed).toEqual(['n-a', notes[1].id]);
    notes = JSON.parse(b!.snap.files['canvas.json'] as string).pages[0].notes;
    expect(notes[0]).not.toHaveProperty('on');
    expect(notes[0]).toMatchObject({ x: 700, by: person });
    expect(notes[1]).toMatchObject({ text: 'Ship it today', color: 'sage' });

    const c = await saveNotes(ws, id, { ops: [{ op: 'remove', id: 'n-a' }, { op: 'remove', id: 'gone' }], by: person });
    expect(c!.removed).toEqual(['n-a']);
    expect(await saveNotes(ws, id, { ops: [{ op: 'remove', id: 'n-a' }], by: person })).toBeNull();

    const history = await ws.storeFor(id).history(id);
    expect(history.slice(0, 3).map((v) => v.summary)).toEqual(['Remove a note', 'Edit 2 notes', 'Add 2 notes']);
  });

  it('refuses notes on anything but a Board', async () => {
    const page = (await ws.create({ name: 'Doc', type: 'html', files: { 'index.html': '<p>x</p>' } })).manifest.id;
    await expect(saveNotes(ws, page, { ops: [{ op: 'put', text: 'x' }], by: person })).rejects.toThrow('not a Board');
  });
});
