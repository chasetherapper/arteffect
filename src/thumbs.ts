// Card previews: a small picture of each exhibit for the New tab page's cards. A Board shows
// its first artboard, a deck its first slide, a picture itself, anything else its page as the
// viewer draws it. Pictures are drawn by the same headless Chrome-family browser as exports,
// from the viewer's own content origin (same sandbox and content security policy), and kept
// under the home store by exhibit and version, so each version is drawn once.

import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { findBrowser, screenshot } from './export.js';
import { parseCanvas, textOf, type Artboard } from './manifest.js';
import type { ExhibitSnapshot } from './store.js';

const SAFE_ID = /^[a-z0-9-]{1,128}$/;
const SAFE_VERSION = /^[0-9a-f]{4,64}$/;
/** Width of a preview in pixels: a card is about 400 CSS pixels wide, drawn at 2x. */
export const THUMB_WIDTH = 800;
/** Cards are 16:10.5; pages and artboards are drawn at that shape, from the top. */
const RATIO = 10.5 / 16;
/** Widest part of an artboard a preview shows. */
const MAX_BOARD_WIDTH = 1600;

export interface Thumb {
  body: Buffer;
  type: string;
}

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif' };

/** Which artboard stands for a Board: the top-left one of the first page with a file (live boards need their app running). */
export function coverBoard(boards: Artboard[]): Artboard | undefined {
  return boards.filter((b) => b.file).sort((a, b) => a.y - b.y || a.x - b.x)[0];
}

/** What to draw for an exhibit: a URL on the content origin and the window to draw it in, or the picture's own bytes. */
export function thumbPlan(snap: ExhibitSnapshot, origin: string, id: string): { url: string; width: number; height: number; scale: number; settle: number } | { image: Thumb } | null {
  const base = `${origin}/a/${encodeURIComponent(id)}/${snap.version}/`;
  const t = snap.manifest.type;
  if (t === 'image') {
    const type = IMAGE_TYPES[extname(snap.manifest.entry).toLowerCase()];
    const body = snap.files[snap.manifest.entry];
    return type && body ? { image: { body: Buffer.from(body as Uint8Array), type } } : null;
  }
  if (t === 'canvas') {
    const canvas = parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files);
    const b = coverBoard(canvas.pages[0]?.artboards ?? []);
    if (!b) return null;
    // A very wide artboard (several directions side by side) is shown from its left, at a width people can read.
    const w = Math.min(Math.round(b.width), MAX_BOARD_WIDTH);
    return {
      url: base + b.file!.split('/').map(encodeURIComponent).join('/') + (b.mode === 'static' ? '?static=1' : ''),
      width: w, height: Math.min(Math.round(b.height), Math.round(w * RATIO)), scale: Math.max(0.25, Math.min(1, THUMB_WIDTH / w)), settle: 3000,
    };
  }
  if (t === 'slides') return { url: base + '?thumb=1', width: 1920, height: 1080, scale: THUMB_WIDTH / 1920, settle: 3000 };
  return { url: base, width: 1280, height: Math.round(1280 * RATIO), scale: THUMB_WIDTH / 1280, settle: t === 'cad' ? 8000 : 3000 };
}

/**
 * Draws and keeps previews. One browser at a time, so opening the New tab page with many
 * exhibits doesn't start dozens of browsers; asks for the same picture share one drawing.
 */
export class Thumbs {
  private queue: (() => Promise<void>)[] = [];
  private running = 0;
  private pending = new Map<string, Promise<Thumb | null>>();

  constructor(
    private home: string,
    private read: (id: string, version: string | undefined) => Promise<ExhibitSnapshot>,
    private origin: () => string,
    private concurrency = 2,
    private draw: typeof screenshot = screenshot,
    private browser: () => string | null = findBrowser,
  ) {}

  private dir(id: string) { return join(this.home, 'thumbs', id); }

  /** The preview of one version of an exhibit ('latest' for its newest), or null when it can't be drawn. */
  async get(id: string, version: string): Promise<Thumb | null> {
    if (!SAFE_ID.test(id)) return null;
    // A repo whose history isn't on this machine yet lists no version: draw what's there now.
    if (version === 'latest') {
      const snap = await this.read(id, undefined).catch(() => null);
      if (!snap || !SAFE_VERSION.test(snap.version)) return null;
      version = snap.version;
    }
    if (!SAFE_VERSION.test(version)) return null;
    const dir = this.dir(id);
    const png = await readFile(join(dir, version + '.png')).catch(() => null);
    if (png) return { body: png, type: 'image/png' };
    // Drawn before and failed: don't try that version again.
    if (await readFile(join(dir, version + '.none')).then(() => true, () => false)) return null;
    const key = id + '@' + version;
    let p = this.pending.get(key);
    if (!p) {
      p = this.make(id, version).finally(() => this.pending.delete(key));
      this.pending.set(key, p);
    }
    return p;
  }

  private async make(id: string, version: string): Promise<Thumb | null> {
    let snap: ExhibitSnapshot;
    try {
      snap = await this.read(id, version);
    } catch {
      return null;
    }
    let plan;
    try {
      plan = thumbPlan(snap, this.origin(), id);
    } catch {
      plan = null;
    }
    if (plan && 'image' in plan) return plan.image;
    // No browser on this machine: the cards keep their drawn placeholders, and nothing is noted,
    // so previews appear once one is installed.
    if (plan && !this.browser()) return null;
    const png = plan ? await this.run(() => this.draw(plan.url, { width: plan.width, height: plan.height, scale: plan.scale, settle: plan.settle })).catch(() => null) : null;
    const dir = this.dir(id);
    await mkdir(dir, { recursive: true });
    // Only the newest version is kept.
    for (const n of await readdir(dir).catch(() => [] as string[])) if (!n.startsWith(version + '.')) await rm(join(dir, n), { force: true }).catch(() => {});
    if (!png) {
      await writeFile(join(dir, version + '.none'), '');
      return null;
    }
    await writeFile(join(dir, version + '.png'), png);
    return { body: png, type: 'image/png' };
  }

  private run<T>(job: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      this.queue.push(() => job().then(resolve, reject));
      this.next();
    });
  }

  private next() {
    while (this.running < this.concurrency && this.queue.length) {
      const job = this.queue.shift()!;
      this.running++;
      job().finally(() => { this.running--; this.next(); });
    }
  }
}
