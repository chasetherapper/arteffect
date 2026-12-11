import { createHash, randomBytes } from 'node:crypto';
import { parseCanvas, textOf, type Canvas, type CanvasImage, type Provenance } from './manifest.js';
import type { ExhibitSnapshot } from './store.js';
import type { Workspace } from './workspace.js';
import { ArteffectError } from './errors.js';

/**
 * Pictures on a Board: screenshots and references people drop or paste onto the canvas, or that
 * agents place. The file is saved inside the exhibit under images/, and the page lists it in
 * canvas.json (`pages[].images`) with its place and shown size, so the board stays portable and
 * every agent that reads the exhibit can open the pictures. Comments on a picture carry a crop
 * of the area (see regions.ts), so the agent that gets the comment sees what was pointed at.
 *
 * Adding a picture never wakes an agent. Comments do that.
 */

export type ImageAuthor = { kind: 'person' | 'agent'; name: string };

/** One change to a page's pictures. A put with `bytes` adds a picture; without, it moves, resizes or renames one. */
export type ImageOp =
  | { op: 'put'; id?: string; bytes?: Uint8Array; name?: string; source?: string; x?: number; y?: number; width?: number }
  | { op: 'remove'; id: string };

/** Largest picture kept. Screenshots are far smaller; this stops a stray video still or a scan. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/** Widest a new picture lands on the canvas before it is scaled down to fit next to artboards. */
export const IMAGE_LAND_WIDTH = 640;
export const IMAGE_DIR = 'images';

export function newImageId(): string {
  return 'img-' + randomBytes(3).toString('hex');
}

function nowIso(): string {
  return new Date().toISOString().replace(/\.\d+Z$/, 'Z');
}

/** The picture's format and pixel size from its first bytes: PNG, JPEG, GIF or WebP. Undefined for anything else. */
export function sniffImage(b: Uint8Array): { ext: 'png' | 'jpg' | 'gif' | 'webp'; width: number; height: number } | undefined {
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.toString('latin1', 12, 16) === 'IHDR') {
    return { ext: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 10 && buf.toString('latin1', 0, 3) === 'GIF') {
    return { ext: 'gif', width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  }
  if (buf.length >= 30 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const kind = buf.toString('latin1', 12, 16);
    if (kind === 'VP8 ') return { ext: 'webp', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') { const v = buf.readUInt32LE(21); return { ext: 'webp', width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }; }
    if (kind === 'VP8X') return { ext: 'webp', width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    return undefined;
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    // Walk the JPEG markers to the first frame header (SOF0..SOF15, not DHT/JPG/DAC).
    for (let at = 2; at + 9 < buf.length; ) {
      if (buf[at] !== 0xff) { at++; continue; }
      const m = buf[at + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { at += m === 0xff ? 1 : 2; continue; }
      const len = buf.readUInt16BE(at + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { ext: 'jpg', width: buf.readUInt16BE(at + 7), height: buf.readUInt16BE(at + 5) };
      at += 2 + len;
    }
  }
  return undefined;
}

/** A file name for a picture: its name in lower-case words, then a short hash of its bytes, so the same picture twice is one file. */
export function imageFileName(name: string | undefined, bytes: Uint8Array, ext: string): string {
  const base = (name ?? '').replace(/\.[A-Za-z0-9]{1,5}$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'image';
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
  return `${IMAGE_DIR}/${base}-${hash}.${ext}`;
}

/** Applies ops to a copy of the canvas. Returns the files to write and delete with it. */
export function applyImageOps(canvas: Canvas, files: Record<string, unknown>, pageId: string | undefined, ops: ImageOp[], by: ImageAuthor): { canvas: Canvas; page: string; writes: { path: string; content: Uint8Array }[]; deletes: string[]; added: string[]; changed: string[]; removed: string[] } {
  const next = structuredClone(canvas);
  const page = pageId ? next.pages.find((p) => p.id === pageId) : next.pages[0];
  if (!page) throw new ArteffectError('invalid_arguments', `No page "${pageId}" on this board. Pages: ${next.pages.map((p) => p.id).join(', ')}`);
  const images: CanvasImage[] = (page.images ??= []);
  const writes: { path: string; content: Uint8Array }[] = [];
  const added: string[] = [], changed: string[] = [], removed: string[] = [];
  for (const op of ops) {
    if (op.op === 'remove') {
      const i = images.findIndex((m) => m.id === op.id);
      if (i >= 0) { images.splice(i, 1); removed.push(op.id); }
      continue;
    }
    for (const k of ['x', 'y', 'width'] as const) if (op[k] !== undefined && !Number.isFinite(op[k])) throw new ArteffectError('invalid_arguments', `Image ${k} must be a number`);
    let im = op.id ? images.find((m) => m.id === op.id) : undefined;
    if (!im) {
      if (op.id && !/^[A-Za-z0-9_-]{1,64}$/.test(op.id)) throw new ArteffectError('invalid_arguments', `Bad image id "${op.id}"`);
      if (!op.bytes) throw new ArteffectError('invalid_arguments', op.id ? `No image "${op.id}" on page ${page.id}` : 'A new image needs the picture');
      if (op.bytes.length > MAX_IMAGE_BYTES) throw new ArteffectError('invalid_arguments', `That picture is ${(op.bytes.length / 1048576).toFixed(1)} MB; the limit is ${MAX_IMAGE_BYTES / 1048576} MB`);
      const kind = sniffImage(op.bytes);
      if (!kind || !kind.width || !kind.height) throw new ArteffectError('invalid_arguments', 'Only PNG, JPEG, GIF and WebP pictures can go on a board');
      const file = imageFileName(op.name, op.bytes, kind.ext);
      if (!(file in files) && !writes.some((w) => w.path === file)) writes.push({ path: file, content: op.bytes });
      const w = op.width ?? Math.min(IMAGE_LAND_WIDTH, kind.width);
      im = { id: op.id ?? newImageId(), file, x: 0, y: 0, width: w, height: w * (kind.height / kind.width), size: [kind.width, kind.height], by, at: nowIso() };
      if (op.name) im.name = op.name.slice(0, 200);
      if (op.source) im.source = op.source.slice(0, 2000);
      if (op.x === undefined || op.y === undefined) {
        // No place given: left of everything on the page, top aligned with it.
        const minX = Math.min(0, ...page.artboards.map((a) => a.x), ...images.map((m) => m.x));
        const minY = Math.min(0, ...page.artboards.map((a) => a.y));
        const col = images.filter((m) => m.x + m.width <= minX + 1);
        im.x = minX - im.width - 80;
        im.y = col.length ? Math.max(...col.map((m) => m.y + m.height)) + 40 : minY;
      }
      images.push(im);
      added.push(im.id);
    } else if (!changed.includes(im.id) && !added.includes(im.id)) changed.push(im.id);
    if (op.width !== undefined) {
      const ratio = im.height / im.width;
      im.width = Math.round(Math.max(16, Math.min(20000, op.width)));
      im.height = Math.round(im.width * ratio);
    }
    if (op.name !== undefined && !op.bytes) { if (op.name.trim()) im.name = op.name.trim().slice(0, 200); else delete im.name; }
    if (op.x !== undefined) im.x = Math.round(op.x);
    if (op.y !== undefined) im.y = Math.round(op.y);
    im.width = Math.round(im.width); im.height = Math.round(im.height);
  }
  if (!images.length) delete page.images;
  // Put keys in a steady order, so canvas.json diffs stay small.
  if (page.images) page.images = page.images.map((m) => ({ id: m.id, file: m.file, ...(m.name ? { name: m.name } : {}), x: m.x, y: m.y, width: m.width, height: m.height, ...(m.size ? { size: m.size } : {}), ...(m.source ? { source: m.source } : {}), ...(m.by ? { by: m.by } : {}), ...(m.at ? { at: m.at } : {}) }));
  // A file no picture on any page uses any more goes with the last one.
  const used = new Set(next.pages.flatMap((p) => (p.images ?? []).map((m) => m.file)));
  const gone = new Set(canvas.pages.flatMap((p) => (p.images ?? []).map((m) => m.file)).filter((f) => !used.has(f) && f in files));
  return { canvas: next, page: page.id, writes, deletes: [...gone], added, changed, removed };
}

function summary(r: { added: string[]; changed: string[]; removed: string[] }): string {
  const part = (n: number, verb: string) => (n ? `${verb} ${n === 1 ? 'an image' : n + ' images'}` : '');
  const s = [part(r.added.length, 'add'), part(r.changed.length, 'move'), part(r.removed.length, 'remove')].filter(Boolean).join(', ');
  return s[0].toUpperCase() + s.slice(1);
}

/** Saves picture changes on a Board as one new version. Returns null when nothing changed. */
export async function saveImages(ws: Workspace, id: string, input: { page?: string; ops: ImageOp[]; by: ImageAuthor; provenance?: Provenance }): Promise<{ snap: ExhibitSnapshot; page: string; added: string[]; changed: string[]; removed: string[]; images: CanvasImage[] } | null> {
  const store = ws.storeFor(id);
  const snap = await store.read(id);
  if (snap.manifest.type !== 'canvas') throw new ArteffectError('invalid_arguments', `${id} is not a Board; images go on Boards`);
  const canvas = parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files);
  const r = applyImageOps(canvas, snap.files, input.page, input.ops, input.by);
  if (!r.added.length && !r.changed.length && !r.removed.length) return null;
  const saved = await store.patch(id, {
    writes: [...r.writes, { path: snap.manifest.entry, content: JSON.stringify(r.canvas, null, 2) + '\n' }],
    deletes: r.deletes.length ? r.deletes : undefined,
    summary: summary(r),
    provenance: input.provenance ?? { agent: input.by.kind === 'person' ? `person:${input.by.name}` : input.by.name },
  });
  const page = r.canvas.pages.find((p) => p.id === r.page);
  return { snap: saved, page: r.page, added: r.added, changed: r.changed, removed: r.removed, images: page?.images ?? [] };
}

const AGENT_NAMES: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex', cursor: 'Cursor', opencode: 'OpenCode', gemini: 'Gemini' };

/** Pictures as plain text, for `arteffect board images` and agents. `dir` is the exhibit's folder, when known, so paths can be opened. */
export function formatImages(canvas: Canvas, pageId?: string, dir?: string): string {
  const pages = pageId ? canvas.pages.filter((p) => p.id === pageId) : canvas.pages;
  const out: string[] = [];
  for (const p of pages) {
    const images = p.images ?? [];
    if (!images.length) continue;
    out.push(`Page ${p.name} (${p.id}): ${images.length} image${images.length === 1 ? '' : 's'}`);
    for (const m of images) {
      const who = m.by ? (m.by.kind === 'agent' ? AGENT_NAMES[m.by.name] ?? m.by.name : m.by.name) : 'someone';
      out.push(`  ${m.id}  ${m.name ? `"${m.name}", ` : ''}added by ${who}${m.size ? `, ${m.size[0]}×${m.size[1]} px` : ''}`);
      out.push(`    ${dir ? `${dir.replace(/\/$/, '')}/${m.file}` : m.file}  at (${m.x}, ${m.y}), shown ${m.width}×${m.height}`);
      if (m.source) out.push(`    from ${m.source}`);
    }
  }
  return out.length ? out.join('\n') + '\nOpen an image file to look at it.' : `No images${pageId ? ` on page ${pageId}` : ''}.`;
}
