import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, platform, tmpdir } from 'node:os';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { parseCanvas, textOf, type Artboard } from './manifest.js';
import type { ExhibitSnapshot } from './store.js';
import { isHtmlDeck } from './kinds.js';
import { REPLAY_STEPS_JS } from './live-steps.js';
import { htmlDeckHtml, markdownDeckHtml } from './viewer/deck.js';

/**
 * Exports canvas artboards as PNG images. Boards are real web pages, so they are drawn by
 * a headless Chrome-family browser already on this machine (Chrome, Chromium, Edge or
 * Brave; or $ARTEFFECT_BROWSER). Nothing is downloaded. The exhibit's files are served
 * from a throwaway localhost server, so board scripts never get file:// access.
 */

export interface ExportOptions {
  /** Canvas page id (default: the first page). */
  page?: string;
  /** One artboard id; without it, every board on the page goes into one image. */
  board?: string;
  /** Pixels per CSS pixel (default 2). Lowered when the image would be too big. */
  scale?: number;
  /** Browser binary (default: $ARTEFFECT_BROWSER, then a Chrome-family browser found on this machine). */
  browser?: string;
}

export interface ExportResult {
  png: Buffer;
  width: number;
  height: number;
  scale: number;
  boards: number;
  /** Suggested file name, e.g. "Onboarding - Upload.png". */
  name: string;
}

const MAC_APPS = ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser', 'Google Chrome Canary'];
const LINUX_BINS = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'];

/** The browser used for exports, or null when none is installed. */
export function findBrowser(): string | null {
  const env = process.env.ARTEFFECT_BROWSER;
  if (env) return existsSync(env) ? env : null;
  const candidates: string[] = [];
  if (platform() === 'darwin') {
    for (const app of MAC_APPS) for (const root of ['/Applications', join(homedir(), 'Applications')]) candidates.push(join(root, app + '.app', 'Contents', 'MacOS', app));
  } else if (platform() === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean) as string[];
    for (const r of roots) candidates.push(join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'), join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), join(r, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'));
  } else {
    for (const dir of (process.env.PATH ?? '').split(':').filter(Boolean)) for (const b of LINUX_BINS) candidates.push(join(dir, b));
  }
  return candidates.find((c) => existsSync(c)) ?? null;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
// Largest side we ask the browser for; bigger bitmaps fail or come back blank.
const MAX_SIDE = 16000;

/** Renders one artboard, or every artboard on a page, of a canvas exhibit to PNG. */
export async function exportCanvas(snap: ExhibitSnapshot, opts: ExportOptions = {}): Promise<ExportResult> {
  if (snap.manifest.type !== 'canvas') throw new Error('Only canvas exhibits can be exported as images');
  const canvas = parseCanvas(textOf(snap.files[snap.manifest.entry]), snap.files);
  const page = opts.page ? canvas.pages.find((p) => p.id === opts.page) : opts.board ? canvas.pages.find((p) => p.artboards.some((b) => b.id === opts.board)) : canvas.pages[0];
  if (!page) throw new Error(opts.page ? `No page "${opts.page}" in this canvas` : `No artboard "${opts.board}" in this canvas`);
  let boards: Artboard[] = page.artboards;
  if (opts.board) {
    boards = page.artboards.filter((b) => b.id === opts.board);
    if (!boards.length) throw new Error(`No artboard "${opts.board}" on page "${page.id}"`);
  }
  if (!boards.length) throw new Error(`Page "${page.name}" has no artboards`);
  const browser = opts.browser ?? findBrowser();
  if (!browser) throw new Error('Exporting images needs Chrome, Chromium, Edge or Brave installed (or set ARTEFFECT_BROWSER to a Chrome-family browser)');

  // One board: exactly its size. A page: the boards where they sit on the canvas, with
  // their names above them, on the canvas background.
  const single = boards.length === 1 && !!opts.board;
  const pad = single ? 0 : 64, label = single ? 0 : 28;
  const minX = Math.min(...boards.map((b) => b.x)), minY = Math.min(...boards.map((b) => b.y));
  const width = Math.ceil(Math.max(...boards.map((b) => b.x + b.width)) - minX + pad * 2);
  const height = Math.ceil(Math.max(...boards.map((b) => b.y + b.height)) - minY + pad * 2 + label);
  const scale = Math.max(0.25, Math.min(opts.scale ?? 2, MAX_SIDE / width, MAX_SIDE / height));
  const items = boards.map((b) => {
    const left = b.x - minX + pad, top = b.y - minY + pad + label;
 // A live board is drawn from the running app itself.
    const src = b.path ? esc(canvas.app!.url.replace(/\/$/, '') + b.path) : '/' + b.file!.split('/').map(encodeURIComponent).join('/');
    return (single ? '' : `<div class="l" style="left:${left}px;top:${top - 24}px;max-width:${b.width}px">${esc(b.name)}</div>`) +
      `<iframe sandbox="allow-scripts${b.path ? ' allow-same-origin' : ''}" src="${src}" style="left:${left}px;top:${top}px;width:${b.width}px;height:${b.height}px"></iframe>`;
  }).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;background:${single ? '#fff' : '#f3f2ef'}}
iframe{position:absolute;border:0;background:#fff;${single ? '' : 'border-radius:4px;box-shadow:0 1px 3px rgb(0 0 0 / 8%)'}}
.l{position:absolute;font:12px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#6b6b66;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
</style>${items}`;

  const dir = await mkdtemp(join(tmpdir(), 'arteffect-export-'));
  const site = join(dir, 'site');
  const entry = '__arteffect_export.html';
  try {
    for (const [path, content] of Object.entries(snap.files)) {
      const dest = resolve(site, path);
      if (relative(site, dest).startsWith('..')) continue;
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, content);
    }
    await writeFile(join(site, entry), html);
    const server = await serve(site);
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${entry}`;
      const png = await screenshot(url, { width, height, scale, browser });
      const base = snap.manifest.name + (single ? ' - ' + boards[0].name : canvas.pages.length > 1 ? ' - ' + page.name : '');
      return { png, width: Math.round(width * scale), height: Math.round(height * scale), scale, boards: boards.length, name: safeName(base) + '.png' };
    } finally {
      server.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Prints a deck to PDF, one 16:9 page per slide, with the same Chrome-family browser. */
export async function exportDeckPdf(snap: ExhibitSnapshot, opts: { browser?: string } = {}): Promise<{ pdf: Buffer; name: string }> {
  if (snap.manifest.type !== 'slides') throw new Error('Only decks can be exported as PDF');
  const browser = opts.browser ?? findBrowser();
  if (!browser) throw new Error('Exporting a PDF needs Chrome, Chromium, Edge or Brave installed (or set ARTEFFECT_BROWSER to a Chrome-family browser)');
  const source = textOf(snap.files[snap.manifest.entry]);
  const html = isHtmlDeck(snap.manifest.entry) ? htmlDeckHtml(source) : markdownDeckHtml(snap.manifest.name, source, 'theme.css' in snap.files);
  const dir = await mkdtemp(join(tmpdir(), 'arteffect-pdf-'));
  const site = join(dir, 'site');
  const entry = '__arteffect_print.html';
  try {
    for (const [path, content] of Object.entries(snap.files)) {
      const dest = resolve(site, path);
      if (relative(site, dest).startsWith('..')) continue;
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, content);
    }
    // The entry's own folder, so relative images resolve the same as in the viewer.
    const at = join(site, dirname(snap.manifest.entry), entry);
    await mkdir(dirname(at), { recursive: true });
    await writeFile(at, html);
    const server = await serve(site);
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${relative(site, at).split('\\').join('/')}`;
      const out = join(dir, 'out.pdf');
      await runBrowser(browser, [
        '--headless=new', '--disable-gpu', '--mute-audio', '--no-first-run', '--no-default-browser-check',
        '--disable-extensions', '--disable-background-networking', '--disable-sync', '--use-mock-keychain', '--password-store=basic',
        `--user-data-dir=${join(dir, 'profile')}`, '--virtual-time-budget=4000', '--run-all-compositor-stages-before-draw',
        '--no-pdf-header-footer', `--print-to-pdf=${out}`,
        ...(platform() === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : []),
        url,
      ]);
      const pdf = await readFile(out).catch(() => null);
      if (!pdf || pdf.length < 8) throw new Error('The browser did not write a PDF');
      return { pdf, name: safeName(snap.manifest.name) + '.pdf' };
    } finally {
      server.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export interface ScreenshotOptions {
  width: number;
  height: number;
  /** Pixels per CSS pixel (default 1). */
  scale?: number;
  /** Browser binary (default: $ARTEFFECT_BROWSER, then a Chrome-family browser found on this machine). */
  browser?: string;
  /** Milliseconds of page time to let scripts run before drawing (default 4000). */
  settle?: number;
}

/** Draws one URL at a fixed window size in a headless Chrome-family browser and returns the PNG. */
export async function screenshot(url: string, opts: ScreenshotOptions): Promise<Buffer> {
  const browser = opts.browser ?? findBrowser();
  if (!browser) throw new Error('Drawing images needs Chrome, Chromium, Edge or Brave installed (or set ARTEFFECT_BROWSER to a Chrome-family browser)');
  const dir = await mkdtemp(join(tmpdir(), 'arteffect-shot-'));
  try {
    const out = join(dir, 'out.png');
    await runBrowser(browser, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-background-networking', '--disable-sync', '--use-mock-keychain', '--password-store=basic',
      `--user-data-dir=${join(dir, 'profile')}`,
      `--force-device-scale-factor=${opts.scale ?? 1}`, `--window-size=${opts.width},${opts.height}`,
      `--virtual-time-budget=${opts.settle ?? 4000}`, '--run-all-compositor-stages-before-draw',
      `--screenshot=${out}`,
      ...(platform() === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      url,
    ]);
    const png = await readFile(out).catch(() => null);
    if (!png || png.length < 8) throw new Error('The browser did not write an image');
    return png;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export interface LiveShotOptions {
  width: number;
  height: number;
  scale?: number;
  browser?: string;
  /** Real milliseconds to wait after the page loads before drawing (default 2500). */
  wait?: number;
  /** Real milliseconds after which the whole attempt gives up (default 20000). */
  deadline?: number;
  /** A live board's clicks, replayed after the page loads and before the wait. */
  steps?: { click: string }[];
  /** Told how the steps went: ok, or which one (from 0) it could not click. */
  onSteps?: (r: StepsResult) => void;
}

export interface StepsResult { ok: boolean; failed?: number; text?: string }

/**
 * Draws a running app's page. Unlike screenshot(), this uses real time, not a virtual-time
 * budget: an app that keeps a connection open (server-sent events, a long poll) never lets
 * virtual time settle, so the browser would wait forever. It drives the browser over the
 * DevTools pipe: load, wait, draw, with a hard deadline.
 */
export async function screenshotLive(url: string, opts: LiveShotOptions): Promise<Buffer> {
  const browser = opts.browser ?? findBrowser();
  if (!browser) throw new Error('Drawing images needs Chrome, Chromium, Edge or Brave installed (or set ARTEFFECT_BROWSER to a Chrome-family browser)');
  const dir = await mkdtemp(join(tmpdir(), 'arteffect-shot-'));
  const child = spawn(browser, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-sync', '--use-mock-keychain', '--password-store=basic',
    // The emulated viewport sets the picture size; a tiny real window can stall drawing.
    `--user-data-dir=${join(dir, 'profile')}`, `--window-size=${Math.max(opts.width, 800)},${Math.max(opts.height, 600)}`,
    '--remote-debugging-pipe',
    ...(platform() === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : []),
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  const toBrowser = child.stdio[3] as NodeJS.WritableStream;
  const fromBrowser = child.stdio[4] as NodeJS.ReadableStream;
  let err = '';
  child.stderr?.on('data', (d) => { err = (err + d).slice(-2000); });
  let nextId = 1;
  const waiting = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();
  const listeners: ((m: any) => void)[] = [];
  let buf = '';
  fromBrowser.on('data', (d: Buffer) => {
    buf += d.toString('utf8');
    let at: number;
    while ((at = buf.indexOf('\0')) >= 0) {
      const raw = buf.slice(0, at);
      buf = buf.slice(at + 1);
      let m: any;
      try { m = JSON.parse(raw); } catch { continue; }
      if (typeof m.id === 'number' && waiting.has(m.id)) {
        const w = waiting.get(m.id)!;
        waiting.delete(m.id);
        if (m.error) w.fail(new Error(m.error.message ?? 'DevTools error'));
        else w.ok(m.result);
      } else for (const l of listeners) l(m);
    }
  });
  const send = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((ok, fail) => {
    const id = nextId++;
    waiting.set(id, { ok, fail });
    toBrowser.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  });
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let timer: NodeJS.Timeout | undefined;
  // Each step may wait up to 6s for its element, so steps buy time.
  const limit = opts.deadline ?? 20_000 + (opts.steps?.length ?? 0) * 7_000;
  const deadline = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error(`The browser took longer than ${Math.round(limit / 1000)}s to draw ${url}`)), limit);
  });
  const exited = new Promise<never>((_, fail) => {
    child.on('error', fail);
    child.on('exit', (code) => fail(new Error(`The browser quit (exit ${code}): ${err.trim().split('\n').slice(-3).join(' ')}`)));
  });
  try {
    return await Promise.race([deadline, exited, (async () => {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      await send('Emulation.setDeviceMetricsOverride', { width: opts.width, height: opts.height, deviceScaleFactor: opts.scale ?? 1, mobile: false }, sessionId);
      await send('Page.enable', {}, sessionId);
      const loaded = new Promise<void>((ok) => listeners.push((m) => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') ok(); }));
      const nav = await send('Page.navigate', { url }, sessionId);
      if (nav?.errorText) throw new Error(`The browser could not open ${url}: ${nav.errorText}`);
      // Some apps never fire load (a stuck image); draw what's there after the wait anyway.
      await Promise.race([loaded, sleep(10_000)]);
      if (opts.steps?.length) {
        const r = await send('Runtime.evaluate', { expression: `(${REPLAY_STEPS_JS})(${JSON.stringify(opts.steps.slice(0, 20))})`, awaitPromise: true, returnByValue: true }, sessionId);
        const v = r?.result?.value;
        opts.onSteps?.(v && typeof v.ok === 'boolean' ? v : { ok: false, failed: 0, text: r?.exceptionDetails?.text ?? 'The steps did not run' });
      }
      await sleep(opts.wait ?? 2500);
      const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
      const png = Buffer.from(String(data ?? ''), 'base64');
      if (png.length < 8) throw new Error('The browser did not draw an image');
      return png;
    })()]);
  } finally {
    clearTimeout(timer);
    child.kill('SIGKILL');
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function safeName(s: string): string {
  return s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'export';
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
};

function serve(root: string) {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      const file = resolve(root, '.' + path);
      if (relative(root, file).startsWith('..')) throw new Error('outside');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise<typeof server>((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', () => ok(server)); });
}

function runBrowser(bin: string, args: string[]) {
  return new Promise<void>((ok, fail) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    const timer = setTimeout(() => { child.kill('SIGKILL'); fail(new Error('The browser took too long to draw the boards')); }, 60_000);
    child.on('error', (e) => { clearTimeout(timer); fail(e); });
    child.on('exit', (code) => { clearTimeout(timer); code === 0 ? ok() : fail(new Error(`The browser failed (exit ${code}): ${err.trim().split('\n').slice(-3).join(' ')}`)); });
  });
}
