import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { platform, tmpdir } from 'node:os';
import { join } from 'node:path';
import { findBrowser } from './export.js';
import { parseCanvas, textOf } from './manifest.js';
import { startViewer } from './viewer/server.js';
import type { Workspace } from './workspace.js';

/**
 * The render check: an agent opens its own exhibit in a headless browser, the way the
 * viewer shows it (same content server, same content security policy), and gets back what
 * went wrong and a screenshot, before it tells the person the exhibit is ready.
 *
 * It drives a Chrome-family browser already on this machine over the DevTools protocol, so
 * each page is drawn at an exact viewport size and every script error, console error,
 * failed or blocked request is caught. Nothing is downloaded.
 */

export interface CheckOptions {
  version?: string;
  /** Viewport width(s) for page exhibits. Default: 1280 and 390 (a phone) for html and markdown, 1280 for the rest. */
  widths?: number[];
  /** Viewport height for page exhibits (default 800). Artboards use their own size. */
  height?: number;
  /** Canvas only: check just this page or this artboard. */
  page?: string;
  board?: string;
  /** Take a screenshot of each view (default true). */
  screenshot?: boolean;
  /** Pixels per CSS pixel in screenshots (default 1). */
  scale?: number;
  /** Browser binary (default: $ARTEFFECT_BROWSER, then a Chrome-family browser found on this machine). */
  browser?: string;
  /** How long to wait for one view to load, in ms (default 15000). */
  timeout?: number;
}

export type IssueKind = 'exception' | 'console' | 'request' | 'blocked' | 'blank' | 'overflow' | 'timeout';

export interface CheckIssue {
  level: 'error' | 'warning';
  kind: IssueKind;
  message: string;
  /** Where it happened: a script location or a URL path inside the exhibit. */
  where?: string;
  /** What to do about it, when there is an obvious fix. */
  hint?: string;
}

export interface CheckView {
  /** e.g. "index.html at 1280x800" or "Home / First pass (v1)". */
  label: string;
  file: string;
  width: number;
  height: number;
  issues: CheckIssue[];
  /** Characters of visible text, and images, SVGs, canvases and videos drawn. */
  text: number;
  visuals: number;
  png?: Buffer;
}

export interface CheckReport {
  id: string;
  name: string;
  type: string;
  version: string;
  /** No errors in any view (warnings are allowed). */
  ok: boolean;
  views: CheckView[];
  /** Set when this exhibit type can't be checked, e.g. a 3D model. */
  skipped?: string;
}

interface Target {
  label: string; file: string; path: string; width: number; height: number;
  /** An artboard: a fixed-size frame, so content taller than it is cut off. */
  fixed: boolean;
  /** The viewer builds the page from the file (Markdown, SVG, data, Mermaid), so its line numbers mean nothing. */
  generated: boolean;
}

const MAX_BOARDS = 24;
/** The sandbox on the viewer's exhibit frames (src/viewer/app.ts). */
const SANDBOX = 'allow-scripts allow-popups allow-forms';
const PAGE_TYPES = new Set(['html', 'react', 'markdown']);

/** Opens an exhibit in a headless browser and reports what is broken in it. */
export async function checkExhibit(ws: Workspace, id: string, opts: CheckOptions = {}): Promise<CheckReport> {
  const snap = await ws.read(id, opts.version);
  const { manifest } = snap;
  const report: CheckReport = { id: manifest.id, name: manifest.name, type: manifest.type, version: snap.version, ok: true, views: [] };
  if (manifest.type === 'cad') return { ...report, skipped: '3D models are drawn with WebGL in the viewer and are not render-checked yet' };

  const targets: Target[] = [];
  if (manifest.type === 'canvas') {
    const canvas = parseCanvas(textOf(snap.files[manifest.entry]), snap.files);
    const pages = opts.page ? canvas.pages.filter((p) => p.id === opts.page) : canvas.pages;
    if (opts.page && !pages.length) throw new Error(`No page "${opts.page}" in this canvas`);
    for (const p of pages) {
      for (const b of p.artboards) {
        if (opts.board && b.id !== opts.board) continue;
        // A live board shows a running app, not a file of the exhibit: nothing here to check.
        if (!b.file) continue;
        targets.push({ label: `${canvas.pages.length > 1 ? p.name + ' / ' : ''}${b.name} (${b.id})`, file: b.file, path: b.file, width: Math.round(b.width), height: Math.round(b.height), fixed: true, generated: false });
      }
    }
    if (opts.board && !targets.length) throw new Error(canvas.pages.some((p) => p.artboards.some((b) => b.id === opts.board)) ? `Artboard "${opts.board}" is a live board (a route of the running app), which check doesn't render` : `No artboard "${opts.board}" in this canvas`);
    if (!targets.length) throw new Error('This canvas has no artboards to check');
    if (targets.length > MAX_BOARDS) targets.length = MAX_BOARDS;
  } else {
    const widths = opts.widths?.length ? opts.widths : PAGE_TYPES.has(manifest.type) ? [1280, 390] : [1280];
    const height = opts.height ?? 800;
    for (const w of widths) {
      if (!(w >= 100 && w <= 4000)) throw new Error('Widths must be between 100 and 4000 pixels');
      const h = w < 600 && !opts.height ? 844 : height;
      targets.push({ label: `${manifest.entry} at ${w}x${h}`, file: manifest.entry, path: '', width: w, height: h, fixed: false, generated: manifest.type !== 'html' });
    }
  }

  const bin = opts.browser ?? findBrowser();
  if (!bin) throw new Error('The render check needs Chrome, Chromium, Edge or Brave installed (or set ARTEFFECT_BROWSER to a Chrome-family browser)');

  const viewer = await startViewer(ws, { port: 0, contentPort: 0, live: false });
  const browser = await Browser.launch(bin).catch(async (err) => { await viewer.close(); throw err; });
  try {
    const base = `${viewer.contentOrigin}/a/${manifest.id}/${snap.version}/`;
    for (const t of targets) {
      const url = base + t.path.split('/').map(encodeURIComponent).join('/');
      const view = await browser.check(url, base, t, { screenshot: opts.screenshot !== false, scale: opts.scale ?? 1, timeout: opts.timeout ?? 15_000 });
      report.views.push(view);
    }
  } finally {
    await browser.close();
    await viewer.close();
  }
  report.ok = report.views.every((v) => v.issues.every((i) => i.level !== 'error'));
  return report;
}

/** The report as plain text for an agent or a terminal. */
export function formatReport(r: CheckReport, shots: string[] = []): string {
  const head = `${r.name} (${r.id}, ${r.type}) at version ${r.version.slice(0, 12)}`;
  if (r.skipped) return `${head}: not checked. ${r.skipped}.`;
  const errors = r.views.reduce((n, v) => n + v.issues.filter((i) => i.level === 'error').length, 0);
  const warnings = r.views.reduce((n, v) => n + v.issues.filter((i) => i.level === 'warning').length, 0);
  const lines = [`${head}: ${r.ok ? (warnings ? `renders, with ${plural(warnings, 'warning')}` : 'renders cleanly') : `${plural(errors, 'problem')} to fix${warnings ? ` and ${plural(warnings, 'warning')}` : ''}`}.`];
  // The same page at another width mostly repeats its errors; say so instead of listing them again.
  const shown = new Set<string>();
  const key = (x: CheckIssue) => x.kind + '\0' + x.message + '\0' + (x.where ?? '');
  r.views.forEach((v, i) => {
    lines.push('', `${v.label}: ${v.issues.length ? '' : 'no problems. '}${v.text} characters of text, ${plural(v.visuals, 'image')} or drawing${v.visuals === 1 ? '' : 's'}.${shots[i] ? ` Screenshot: ${shots[i]}` : ''}`);
    const fresh = v.issues.filter((x) => !shown.has(key(x)));
    if (fresh.length < v.issues.length) lines.push(`  (${plural(v.issues.length - fresh.length, 'problem')} as above)`);
    for (const x of fresh) {
      shown.add(key(x));
      lines.push(`  ${x.level === 'error' ? 'ERROR' : 'warning'} [${x.kind}] ${x.message}${x.where ? ` (${x.where})` : ''}`);
      if (x.hint) lines.push(`    ${x.hint}`);
    }
  });
  if (!r.ok) lines.push('', 'Fix these before showing the exhibit, then check it again.');
  return lines.join('\n');
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** Runs in the page once it has settled: how much it shows and whether it fits. */
const MEASURE = `(() => {
  const vw = innerWidth, vh = innerHeight, de = document.documentElement, body = document.body;
  const text = ((body && body.innerText) || '').replace(/\\s+/g, ' ').trim().length;
  let visuals = 0;
  for (const el of document.querySelectorAll('img, svg, canvas, video, picture, iframe, object, embed')) {
    if (el.parentElement && el.parentElement.closest('svg')) continue;
    const r = el.getBoundingClientRect();
    if (r.width >= 4 && r.height >= 4 && (el.tagName !== 'IMG' || el.naturalWidth > 0)) visuals++;
  }
  const sel = (el) => {
    if (el.id) return '#' + el.id;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2) : [];
    return el.tagName.toLowerCase() + cls.map((c) => '.' + c).join('');
  };
  const wide = [];
  if (de.scrollWidth > vw + 1) {
    const all = document.body ? document.body.querySelectorAll('*') : [];
    for (let i = 0; i < all.length && i < 5000; i++) {
      const el = all[i], r = el.getBoundingClientRect();
      if (r.right > vw + 1 && r.width > 0 && getComputedStyle(el).position !== 'fixed') {
        // Report the outermost element that sticks out, not each of its children.
        if (!wide.some((w) => w.el.contains(el))) wide.push({ el, right: Math.round(r.right) });
        if (wide.length >= 3) break;
      }
    }
  }
  return { text, visuals, scrollWidth: de.scrollWidth, scrollHeight: de.scrollHeight, vw, vh, wide: wide.map((w) => ({ sel: sel(w.el), right: w.right })) };
})()`;

interface Measure { text: number; visuals: number; scrollWidth: number; scrollHeight: number; vw: number; vh: number; wide: { sel: string; right: number }[] }

type Msg = { id?: number; method?: string; params?: any; result?: any; error?: { message: string }; sessionId?: string };

/** A headless Chrome-family browser, driven over the DevTools protocol. */
class Browser {
  private next = 1;
  private pending = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();
  private listeners = new Set<(m: Msg) => void>();

  private constructor(private child: ChildProcess, private ws: WebSocket, private dir: string) {
    ws.addEventListener('message', (e) => {
      const msg = JSON.parse(String(e.data)) as Msg;
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p?.fail(new Error(msg.error.message));
        else p?.ok(msg.result);
      } else for (const l of this.listeners) l(msg);
    });
    ws.addEventListener('close', () => {
      for (const p of this.pending.values()) p.fail(new Error('The browser closed'));
      this.pending.clear();
    });
  }

  static async launch(bin: string): Promise<Browser> {
    const dir = await mkdtemp(join(tmpdir(), 'arteffect-check-'));
    const child = spawn(bin, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-component-update',
      // The page is a sandboxed (opaque-origin) document loading from 127.0.0.1, as in the
      // viewer, where the frame's localhost parent makes that a local request. Here there is
      // no parent, so local network access checks would block every file of the exhibit.
      '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights',
      `--user-data-dir=${join(dir, 'profile')}`, '--remote-debugging-port=0',
      ...(platform() === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      'about:blank',
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr?.on('data', (d) => { err = (err + d).slice(-2000); });
    // A browser that can't be run at all: said below as a failed start, not as a crash here.
    child.on('error', (e) => { err = e.message; });
    try {
      // Chrome writes the port it picked, and the browser's endpoint, to this file.
      const portFile = join(dir, 'profile', 'DevToolsActivePort');
      const started = Date.now();
      let endpoint = '';
      while (!endpoint) {
        if (child.exitCode !== null) throw new Error(`The browser failed to start (exit ${child.exitCode}): ${err.trim().split('\n').slice(-3).join(' ')}`);
        if (Date.now() - started > 20_000) throw new Error('The browser took too long to start');
        const [port, path] = (await readFile(portFile, 'utf8').catch(() => '')).split('\n');
        if (port && path) endpoint = `ws://127.0.0.1:${port.trim()}${path.trim()}`;
        else await new Promise((r) => setTimeout(r, 50));
      }
      const ws = new WebSocket(endpoint);
      await new Promise<void>((ok, fail) => {
        ws.addEventListener('open', () => ok(), { once: true });
        ws.addEventListener('error', () => fail(new Error('Could not connect to the browser')), { once: true });
      });
      return new Browser(child, ws, dir);
    } catch (e) {
      child.kill('SIGKILL');
      await rm(dir, { recursive: true, force: true }).catch(() => {});
      throw e;
    }
  }

  private send(method: string, params: object = {}, sessionId?: string): Promise<any> {
    const id = this.next++;
    return new Promise((ok, fail) => {
      this.pending.set(id, { ok, fail });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  async check(url: string, base: string, t: Target, o: { screenshot: boolean; scale: number; timeout: number }): Promise<CheckView> {
    const issues: CheckIssue[] = [];
    const seen = new Set<string>();
    const add = (i: CheckIssue) => {
      const key = i.kind + '\0' + i.message + '\0' + (i.where ?? '');
      if (seen.has(key) || issues.length >= 40) return;
      seen.add(key);
      issues.push(i);
    };
    const rel = (u: string) => (u.startsWith(base) ? decodeURIComponent(u.slice(base.length).split(/[?#]/)[0]) || t.file : u);
    const inflight = new Set<string>();
    const requests = new Map<string, string>();
    let lastNet = Date.now();
    let loaded = false;
    const policyLog: string[] = [];
    const later: Promise<unknown>[] = [];
    const blockedUrls: string[] = [];

    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m: string, p: object = {}) => this.send(m, p, sessionId);
    const listener = (m: Msg) => {
      if (m.sessionId !== sessionId) return;
      const p = m.params;
      switch (m.method) {
        case 'Fetch.requestPaused':
          void this.sandbox(p, sessionId);
          break;
        case 'Page.loadEventFired':
          loaded = true;
          break;
        case 'Runtime.exceptionThrown': {
          const d = p.exceptionDetails;
          const where = !d.url ? undefined : t.generated && rel(d.url) === t.file ? undefined : `${rel(d.url)}:${d.lineNumber + 1}`;
          const ex = d.exception;
          if (ex?.subtype !== 'error' && ex?.type === 'object' && ex.objectId) {
            // A thrown plain object (Mermaid throws these for syntax errors): ask it for its message.
            const prefix = d.text && d.text !== 'Uncaught' ? d.text + ' ' : 'Uncaught ';
            later.push(s('Runtime.callFunctionOn', { objectId: ex.objectId, returnByValue: true, functionDeclaration: 'function () { try { return String(this.message || this.str || JSON.stringify(this)).slice(0, 400) } catch (e) { return "" } }' })
              .then((r) => r.result?.value || ex.description || 'object')
              .catch(() => ex.description || 'object')
              .then((m: string) => add({ level: 'error', kind: 'exception', message: (prefix + m.replace(/\s*\n\s*/g, ' ')).trim().slice(0, 400), where })));
            break;
          }
          const msg = (ex?.description ?? d.text ?? 'Uncaught error').split('\n')[0];
          add({ level: 'error', kind: 'exception', message: msg, where });
          break;
        }
        case 'Runtime.consoleAPICalled': {
          if (p.type !== 'error' && p.type !== 'warning' && p.type !== 'assert') break;
          const msg = (p.args as any[]).map((a) => a.value ?? a.description ?? a.unserializableValue ?? a.type).join(' ').slice(0, 400);
          const frame = p.stackTrace?.callFrames?.[0];
          add({ level: p.type === 'warning' ? 'warning' : 'error', kind: 'console', message: `console.${p.type === 'warning' ? 'warn' : p.type}: ${msg}`, where: frame?.url ? `${rel(frame.url)}:${frame.lineNumber + 1}` : undefined });
          break;
        }
        case 'Log.entryAdded': {
          // Content security policy refusals that are not requests, e.g. eval or inline handlers.
          const e = p.entry;
          if (e.level === 'error' && (e.source === 'security' || e.source === 'violation')) policyLog.push(e.text.slice(0, 400));
          break;
        }
        case 'Network.requestWillBeSent':
          inflight.add(p.requestId);
          requests.set(p.requestId, p.request.url);
          lastNet = Date.now();
          break;
        case 'Network.responseReceived': {
          const u: string = p.response.url;
          if (p.response.status >= 400 && !/\/favicon\.ico$/.test(u)) {
            const inside = u.startsWith(base);
            add({ level: 'error', kind: 'request', message: `${p.response.status} for ${rel(u)}`, hint: inside && p.response.status === 404 ? `There is no file "${rel(u)}" in the exhibit: add it or fix the path.` : undefined });
          }
          break;
        }
        case 'Network.loadingFinished':
          inflight.delete(p.requestId);
          lastNet = Date.now();
          break;
        case 'Network.loadingFailed': {
          inflight.delete(p.requestId);
          lastNet = Date.now();
          const u = requests.get(p.requestId) ?? '';
          if (p.canceled || /\/favicon\.ico$/.test(u)) break;
          if (p.blockedReason === 'csp') {
            blockedUrls.push(u);
            let host = '';
            try { host = new URL(u).host; } catch { /* not a URL */ }
            add({ level: 'error', kind: 'blocked', message: `Blocked loading ${u.slice(0, 300)}`, hint: host && !u.startsWith(base) ? `Exhibits load nothing from outside unless the manifest allows it: add "${host}" to permissions.network (exhibit_patch network), or put the file in the exhibit.` : undefined });
          } else {
            add({ level: 'error', kind: 'request', message: `${p.errorText} for ${rel(u).slice(0, 300)}` });
          }
          break;
        }
      }
    };
    this.listeners.add(listener);
    try {
      await Promise.all([s('Page.enable'), s('Runtime.enable'), s('Network.enable'), s('Log.enable')]);
      // The viewer shows exhibits in sandboxed frames; documents get the same sandbox here.
      await s('Fetch.enable', { patterns: [{ urlPattern: base + '*', resourceType: 'Document', requestStage: 'Response' }] });
      await s('Emulation.setDeviceMetricsOverride', { width: t.width, height: t.height, deviceScaleFactor: o.scale, mobile: false });
      const nav = await s('Page.navigate', { url });
      if (nav.errorText) add({ level: 'error', kind: 'request', message: `${nav.errorText} opening ${t.file}` });
      // Wait for the load event, then for the network to go quiet, so pages that fetch their
      // data or draw after load are seen finished.
      const start = Date.now();
      while (!loaded && Date.now() - start < o.timeout) await sleep(50);
      if (!loaded) add({ level: 'error', kind: 'timeout', message: `The page did not finish loading within ${Math.round(o.timeout / 1000)}s` });
      while (Date.now() - start < o.timeout && (inflight.size > 0 || Date.now() - lastNet < 400)) await sleep(50);
      await sleep(300);

      await Promise.all(later);
      // A refused request shows up twice, as a failed request and as a console line; keep the request.
      for (const line of policyLog) if (!blockedUrls.some((u) => line.includes(u))) add({ level: 'error', kind: 'blocked', message: line });

      const { result } = await s('Runtime.evaluate', { expression: MEASURE, returnByValue: true });
      const m = result?.value as Measure | undefined;
      if (m) {
        if (m.text === 0 && m.visuals === 0) add({ level: 'error', kind: 'blank', message: 'The page shows nothing: no text, images, SVG or canvas drawn', hint: issues.length ? 'Probably caused by the errors above.' : undefined });
        if (m.scrollWidth > m.vw + 1) {
          add({
            level: 'warning', kind: 'overflow',
            message: `Content is ${m.scrollWidth}px wide in a ${m.vw}px ${t.fixed ? 'artboard' : 'viewport'}, so it scrolls sideways`,
            where: m.wide.length ? m.wide.map((w) => `${w.sel} reaches ${w.right}px`).join(', ') : undefined,
          });
        }
        if (t.fixed && m.scrollHeight > m.vh + 1) add({ level: 'warning', kind: 'overflow', message: `Content is ${m.scrollHeight}px tall in a ${m.vh}px artboard, so the bottom is cut off or scrolls` });
      }
      let png: Buffer | undefined;
      if (o.screenshot) png = Buffer.from((await s('Page.captureScreenshot', { format: 'png' })).data, 'base64');
      return { label: t.label, file: t.file, width: t.width, height: t.height, issues, text: m?.text ?? 0, visuals: m?.visuals ?? 0, png };
    } finally {
      this.listeners.delete(listener);
      await this.send('Target.closeTarget', { targetId }).catch(() => {});
    }
  }

  /** Serves a paused document with the sandbox the viewer's frames have, so storage, cookies and the origin behave the same. */
  private async sandbox(p: any, sessionId: string) {
    try {
      const { body, base64Encoded } = await this.send('Fetch.getResponseBody', { requestId: p.requestId }, sessionId);
      const headers = [...(p.responseHeaders ?? []), { name: 'Content-Security-Policy', value: `sandbox ${SANDBOX}` }];
      await this.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: p.responseStatusCode ?? 200, responseHeaders: headers, body: base64Encoded ? body : Buffer.from(body).toString('base64') }, sessionId);
    } catch {
      await this.send('Fetch.continueRequest', { requestId: p.requestId }, sessionId).catch(() => {});
    }
  }

  async close() {
    try { this.ws.close(); } catch { /* already closed */ }
    if (this.child.exitCode === null) {
      this.child.kill();
      await Promise.race([new Promise((r) => this.child.once('exit', r)), sleep(3000)]);
      if (this.child.exitCode === null) this.child.kill('SIGKILL');
    }
    await rm(this.dir, { recursive: true, force: true }).catch(() => {});
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
