import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RegionAnchor } from './store.js';

/**
 * Comments on a Picture that has no elements to point at (an image, a PDF page): a pin at a
 * point or a box a person dragged, as fractions of the image or page. With it the viewer
 * sends a PNG of the area, which is kept on disk so an agent that can't see the whole file
 * can look at what was pointed at.
 */

const frac = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : undefined);

/** A region anchor as sent by a client, checked and clamped; undefined when it isn't one. */
export function cleanRegion(a: unknown): RegionAnchor | undefined {
  if (!a || typeof a !== 'object') return undefined;
  const r = a as Record<string, unknown>;
  const x = frac(r.x), y = frac(r.y);
  if (x === undefined || y === undefined) return undefined;
  const out: RegionAnchor = { x: round(x), y: round(y) };
  if (typeof r.page === 'number' && Number.isInteger(r.page) && r.page >= 1 && r.page <= 100_000) out.page = r.page;
  const w = frac(r.w), h = frac(r.h);
  // A box needs some size; a click that barely moved is a pin.
  if (w !== undefined && h !== undefined && (w > 0.002 || h > 0.002)) {
    out.w = round(Math.min(w, 1 - x));
    out.h = round(Math.min(h, 1 - y));
  }
  if (Array.isArray(r.size) && r.size.length === 2 && r.size.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 1e6)) {
    out.size = [Math.round(r.size[0] as number), Math.round(r.size[1] as number)];
  }
  if (typeof r.file === 'string' && r.file && r.file.length <= 500) out.file = r.file;
  return out;
}

const round = (n: number) => Math.round(n * 10_000) / 10_000;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Largest snapshot kept, decoded. A crop of an area is far smaller. */
export const MAX_SNAPSHOT_BYTES = 4 * 1024 * 1024;

/** The PNG in a `data:image/png;base64,...` URL, or undefined when it isn't a PNG of a sane size. */
export function snapshotBytes(dataUrl: unknown): Buffer | undefined {
  if (typeof dataUrl !== 'string') return undefined;
  const m = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
  if (!m || m[1].length > Math.ceil((MAX_SNAPSHOT_BYTES * 4) / 3) + 4) return undefined;
  const png = Buffer.from(m[1], 'base64');
  if (png.length < 33 || png.length > MAX_SNAPSHOT_BYTES || !png.subarray(0, 8).equals(PNG_SIGNATURE)) return undefined;
  return png;
}

/**
 * Saves a snapshot under `<home store>/snapshots/<exhibit>/` and returns its path. The name
 * is random, so it can be written before the comment it belongs to exists.
 */
export async function saveSnapshot(homeRoot: string, exhibit: string, png: Buffer): Promise<string> {
  if (!/^[a-z0-9-]+$/.test(exhibit)) throw new Error('Bad exhibit id');
  const dir = join(homeRoot, 'snapshots', exhibit);
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${new Date().toISOString().slice(0, 10)}-${randomBytes(5).toString('hex')}.png`);
  await writeFile(path, png);
  return path;
}

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;

/** Where a region is, in words an agent can act on: the page, the spot or box, in pixels or points when the size is known. */
export function regionText(r: RegionAnchor): string {
  const on = r.page ? `page ${r.page}${r.file ? ` of ${r.file}` : ''}` : r.file ?? 'the image';
  const box = r.w !== undefined && r.h !== undefined;
  const frac = box
    ? `a box from ${pct(r.x)} across, ${pct(r.y)} down, ${pct(r.w!)} wide and ${pct(r.h!)} tall`
    : `a pin at ${pct(r.x)} across, ${pct(r.y)} down`;
  let units = '';
  if (r.size) {
    const [W, H] = r.size;
    const u = r.page ? 'pt' : 'px';
    const px = (f: number, n: number) => Math.round(f * n);
    units = box
      ? ` (x ${px(r.x, W)}, y ${px(r.y, H)}, ${px(r.w!, W)}×${px(r.h!, H)} ${u} of ${W}×${H})`
      : ` (x ${px(r.x, W)}, y ${px(r.y, H)} ${u} of ${W}×${H})`;
  }
  const lines = [`On ${on}: ${frac}${units}, measured from the top left.`];
  if (r.snapshot) lines.push(`Snapshot of that area: ${r.snapshot} (open it to see what was pointed at)`);
  return lines.join('\n    ');
}
