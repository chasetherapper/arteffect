// Making live boards without an agent writing canvas.json by hand.
//
// A live board is a Board whose artboards show routes of the repo's running dev server (see
// live.ts). This module works out the dev server from package.json, lists the app's routes from
// its router files, makes a live board for a route (or finds the one that already exists), and
// saves where a board opens: a path, plus clicks ("steps") replayed after the page loads for
// what a URL alone can't reach, like a tab or a dialog. A page described in words is found
// once by an agent, which then saves it with `arteffect live save`.

import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { LIVE_APP_URL, parseCanvas, textOf, type Artboard, type Canvas, type LiveApp } from './manifest.js';
import type { Provenance } from './manifest.js';
import type { ExhibitSnapshot, Store } from './store.js';
import { projectSettings } from './projects.js';

export const LIVE_SIZES = {
  desktop: { name: 'Desktop', width: 1440, height: 900 },
  tablet: { name: 'Tablet', width: 834, height: 1112 },
  narrow: { name: 'Narrow', width: 390, height: 844 },
} as const;
export type LiveSize = keyof typeof LIVE_SIZES;
export const isLiveSize = (s: unknown): s is LiveSize => typeof s === 'string' && s in LIVE_SIZES;

export interface Step { click: string }

export interface DetectedApp extends LiveApp {
  start: string;
  /** Where it was worked out from, e.g. "package.json dev script". */
  from: string;
}

/** Whether `at` names a route ("/settings/billing") rather than a page described in words. */
export function isRoute(at: string): boolean {
  return /^\/\S*$/.test(at.trim());
}

// ---------- the dev server ----------

const DEFAULT_PORTS: [string, number][] = [
  ['next', 3000], ['nuxt', 3000], ['react-scripts', 3000], ['@remix-run/dev', 5173], ['astro', 4321], ['@sveltejs/kit', 5173],
  ['vite', 5173], ['@angular/cli', 4200], ['gatsby', 8000], ['@11ty/eleventy', 8080], ['parcel', 1234], ['webpack-dev-server', 8080],
];

/** The dev server new live boards in `root` show: the one set in Settings › Projects, else the one package.json names. */
export async function projectApp(root: string): Promise<DetectedApp | null> {
  const dev = projectSettings(root).dev;
  if (dev) return { url: dev.url, start: dev.start ?? '', from: 'project settings' };
  return detectApp(root);
}

/** The repo's dev server: the dev (or start) script of package.json, the package manager its lockfile names, and its port. */
export async function detectApp(root: string): Promise<DetectedApp | null> {
  const pkg = await readFile(join(root, 'package.json'), 'utf8').then((t) => JSON.parse(t) as Record<string, any>, () => null);
  if (!pkg || typeof pkg !== 'object') return null;
  const scripts: Record<string, string> = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  const name = ['dev', 'start', 'serve'].find((n) => typeof scripts[n] === 'string');
  if (!name) return null;
  const script = scripts[name];
  const pm = existsSync(join(root, 'pnpm-lock.yaml')) ? 'pnpm' : existsSync(join(root, 'yarn.lock')) ? 'yarn' : existsSync(join(root, 'bun.lockb')) || existsSync(join(root, 'bun.lock')) ? 'bun' : 'npm';
  const start = pm === 'pnpm' || pm === 'yarn' ? `${pm} ${name}` : `${pm} run ${name}`;
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) } as Record<string, string>;
  let port = Number(/(?:--port|-p)[\s=]+(\d{2,5})\b/.exec(script)?.[1] ?? /\bPORT=(\d{2,5})\b/.exec(script)?.[1] ?? 0);
  if (!port && (deps.vite || deps['@sveltejs/kit'] || deps.astro)) {
    for (const f of ['vite.config.ts', 'vite.config.js', 'vite.config.mjs', 'astro.config.mjs', 'astro.config.ts', 'svelte.config.js']) {
      const m = /\bport\s*:\s*(\d{2,5})\b/.exec(await readFile(join(root, f), 'utf8').catch(() => ''));
      if (m) { port = Number(m[1]); break; }
    }
  }
  if (!port) port = DEFAULT_PORTS.find(([d]) => d in deps)?.[1] ?? 3000;
  return { url: `http://localhost:${port}`, start, from: `package.json ${name} script` };
}

// ---------- routes ----------

const PAGE_EXT = /\.(tsx|ts|jsx|js|mdx|md|astro|vue|svelte|html)$/;

/** The app's routes, read from its router's files (Next, Astro, SvelteKit, Nuxt). Dynamic routes are left out. */
export async function routesOf(root: string): Promise<string[]> {
  const out = new Set<string>();
  const walk = async (dir: string, depth: number, visit: (rel: string[], file: string) => void, rel: string[] = []): Promise<void> => {
    if (depth > 8 || out.size > 400) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      if (e.isDirectory()) await walk(join(dir, e.name), depth + 1, visit, [...rel, e.name]);
      else visit(rel, e.name);
    }
  };
  const add = (segs: string[]) => {
    const parts = segs.filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith('@'));
    if (parts.some((s) => /[[\]]/.test(s) || s.startsWith('_') || s === 'api')) return;
    out.add('/' + parts.join('/'));
  };
  // Next app router and SvelteKit: a folder per route, with a page file in it.
  for (const d of ['app', 'src/app']) {
    if (existsSync(join(root, d))) await walk(join(root, d), 0, (rel, f) => { if (/^page\.(tsx|ts|jsx|js|mdx|md)$/.test(f)) add(rel); });
  }
  if (existsSync(join(root, 'src/routes'))) await walk(join(root, 'src/routes'), 0, (rel, f) => { if (/^\+page\.(svelte|ts|js|md|svx)$/.test(f)) add(rel); });
  // Next pages router, Astro, Nuxt: a file per route.
  for (const d of ['pages', 'src/pages']) {
    if (!existsSync(join(root, d))) continue;
    await walk(join(root, d), 0, (rel, f) => {
      if (!PAGE_EXT.test(f) || /\.(test|spec|d)\./.test(f)) return;
      const base = f.replace(PAGE_EXT, '');
      if (base.startsWith('_') || base === '404' || base === '500') return;
      add(base === 'index' ? rel : [...rel, base]);
    });
  }
  return [...out].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b)).slice(0, 300);
}

// ---------- boards ----------

export interface LiveBoardInfo {
  id: string;
  name: string;
  /** Where its first live artboard opens. */
  path: string;
  steps: number;
  app: LiveApp;
}

/** The live boards in a store: each Board whose canvas has an app, with where it opens. */
export async function liveBoards(store: Store): Promise<LiveBoardInfo[]> {
  const out: LiveBoardInfo[] = [];
  for (const s of await store.list()) {
    if (s.type !== 'canvas') continue;
    const canvas = await store.read(s.id).then((snap) => parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files), () => null);
    const board = canvas?.app && canvas.pages.flatMap((p) => p.artboards).find((b) => b.path);
    if (canvas?.app && board?.path) out.push({ id: s.id, name: s.name, path: board.path, steps: board.steps?.length ?? 0, app: canvas.app });
  }
  return out;
}

/** A short name for a board of a route: "/settings/billing" is "Settings › Billing". */
export function routeName(path: string): string {
  const parts = path.split(/[?#]/)[0].split('/').filter(Boolean).map((p) => decodeURIComponent(p).replace(/[-_]+/g, ' '));
  if (!parts.length) return 'Home';
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' › ');
}

/** A short name for a board of a page said in words: "the new invoice dialog" is "New invoice dialog". */
export function wordsName(words: string): string {
  const w = words.trim().replace(/^(the|a|an)\s+/i, '').split(/\s+/).slice(0, 6).join(' ').replace(/[.,;:!?"]+$/, '');
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : 'Live board';
}

/** Artboards side by side, one per size, all opening at `path`. */
export function liveArtboards(sizes: LiveSize[], path: string, steps?: Step[]): Artboard[] {
  let x = 0;
  return sizes.map((s) => {
    const z = LIVE_SIZES[s];
    const b: Artboard = { id: s, name: z.name, path, x, y: 0, width: z.width, height: z.height, ...(steps?.length ? { steps } : {}) };
    x += z.width + 80;
    return b;
  });
}

export interface NewLiveBoard {
  /** A route ("/settings") or a page in words ("the new invoice dialog"). */
  at: string;
  sizes?: LiveSize[];
  name?: string;
  /** The dev server. Left out: a live board already in this store's app, else package.json. */
  app?: LiveApp;
  provenance?: Provenance;
}

export interface NewLiveBoardResult {
  id: string;
  /** A board for that route was already there, so nothing was made. */
  reused: boolean;
  /** The page was said in words: the board opens at "/" until someone saves where it is. */
  find: boolean;
  app: LiveApp;
  snap?: ExhibitSnapshot;
}

/**
 * Makes a live board in a repo's store, or finds the one already there for that route (a board
 * opening at the route with no steps). A page said in words gets a board at "/" for an agent to
 * find the page and save it.
 */
export async function newLiveBoard(store: Store, root: string, input: NewLiveBoard): Promise<NewLiveBoardResult> {
  const at = input.at.trim();
  if (!at) throw new Error('Say which page: a route like /settings, or the page in words');
  const route = isRoute(at);
  const existing = await liveBoards(store);
  if (route) {
    const same = existing.find((b) => b.path === at && !b.steps);
    if (same) return { id: same.id, reused: true, find: false, app: same.app };
  }
  const app = input.app ?? (projectSettings(root).dev ? await projectApp(root) : existing[0] ? existing[0].app : await detectApp(root));
  if (!app) throw new Error('No dev server found: package.json has no dev or start script. Give the app\'s url and start command.');
  if (!LIVE_APP_URL.test(app.url)) throw new Error(`${app.url} isn't a dev server on this machine (http://localhost:<port>)`);
  const sizes = input.sizes?.length ? [...new Set(input.sizes)] : (['desktop'] as LiveSize[]);
  const canvas: Canvas = { app: { url: app.url, ...(app.start ? { start: app.start } : {}) }, pages: [{ id: 'live', name: 'Live', artboards: liveArtboards(sizes, route ? at : '/') }] };
  const name = input.name?.trim() || (route ? routeName(at) : wordsName(at));
  const snap = await store.create({
    name,
    type: 'canvas',
    entry: 'canvas.json',
    files: { 'canvas.json': JSON.stringify(canvas, null, 2) + '\n' },
    description: route ? `Live board of ${at}` : `Live board of ${at.slice(0, 300)}`,
    tags: ['live'],
    summary: `Live board of ${at.slice(0, 120)}`,
    provenance: input.provenance,
  });
  return { id: snap.manifest.id, reused: false, find: !route, app: canvas.app!, snap };
}

/** Sets where a live board's artboards open (every live artboard, or just `board`), and the clicks after load. */
export async function saveLivePath(store: Store, id: string, input: { path: string; steps?: Step[]; board?: string; provenance?: Provenance }): Promise<{ snap: ExhibitSnapshot; boards: string[] }> {
  if (!isRoute(input.path)) throw new Error('--path is a route that starts with "/", e.g. /settings/billing');
  const steps = (input.steps ?? []).map((s) => ({ click: s.click.trim() })).filter((s) => s.click);
  const snap = await store.read(id);
  if (snap.manifest.type !== 'canvas') throw new Error(`${id} is not a Board`);
  const canvas = parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files);
  const boards: string[] = [];
  for (const p of canvas.pages) {
    for (const b of p.artboards) {
      if (!b.path || (input.board && b.id !== input.board)) continue;
      b.path = input.path;
      if (steps.length) b.steps = steps;
      else delete b.steps;
      boards.push(b.id);
    }
  }
  if (!boards.length) throw new Error(input.board ? `${id} has no live artboard "${input.board}"` : `${id} has no live artboards`);
  const text = JSON.stringify(canvas, null, 2) + '\n';
  parseCanvas(text, snap.files);
  const saved = await store.patch(id, {
    writes: [{ path: snap.manifest.entry, content: text }],
    summary: `Open at ${input.path}${steps.length ? ` then ${steps.map((s) => `click "${s.click}"`).join(', ')}` : ''}`,
    provenance: input.provenance,
  });
  return { snap: saved, boards };
}

/** What an agent is asked when someone makes a live board of a page said in words. */
export function findPrompt(id: string, words: string, cli = 'arteffect'): string {
  return [
    `Someone made a live board (exhibit ${id}) of this repo's running app and wants it to open on: "${words}".`,
    '',
    'Find that page once, and save how to get there:',
    `1. Work out the route from this repo's code (its router, links and components). Prefer a URL that reaches the page directly.`,
    `2. If the page needs clicks after it loads (a tab, a button that opens a dialog), note each button's or link's visible text.`,
    `3. Save it: ${cli} live save ${id} --path <route> [--step "<button text>"]...`,
    `4. Check it: ${cli} live check ${id}. It opens the page in a headless browser, replays the clicks, says whether each one worked, and saves a picture. Look at the picture.`,
    `5. If a click failed or the picture isn't the page, fix the path or steps and save again.`,
    '',
    "Don't change the app's code for this. When it's right, say in one line where the board opens.",
  ].join('\n');
}
