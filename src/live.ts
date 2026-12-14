// Live boards: artboards that show a route of the repo's running dev server.
//
// The viewer can't put its comment picker into a page from another origin, so each app gets a
// small reverse proxy on its own port. The proxy passes everything through, except that it:
//  - adds inspect.js (served by the proxy itself, so the app's own CSP 'self' allows it),
//  - drops the headers that forbid framing (X-Frame-Options, CSP frame-ancestors),
//  - points redirects to the app back at the proxy,
//  - passes websocket upgrades through, so the app's hot reload keeps working.
// Live frames drop the sandbox's opaque origin (logins and storage need a real one), which is
// safe only because each proxy port is an origin of its own, away from the viewer.

import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, request as httpRequest, type IncomingHttpHeaders, type Server } from 'node:http';
import { connect } from 'node:net';
import type { AddressInfo } from 'node:net';
import { LIVE_APP_URL } from './manifest.js';

export type LiveStatus = 'live' | 'starting' | 'down';

export interface LiveState {
  url: string;
  /** The proxy's origin as this request's host names it, e.g. http://localhost:4402. */
  origin: string;
  status: LiveStatus;
  /** Whether arteffect started the app's process and it is still running. */
  running: boolean;
  /** The last lines its start command printed. */
  log: string[];
}

interface Proc {
  child: ChildProcess;
  log: string[];
  exited: boolean;
}

const LOG_LINES = 200;

/** Removes the frame-ancestors directive from a CSP value. */
export function withoutFrameAncestors(csp: string): string {
  return csp
    .split(';')
    .map((d) => d.trim())
    .filter((d) => d && !/^frame-ancestors\b/i.test(d))
    .join('; ');
}

/**
 * Lets the picker script load under the app's CSP: its URL is added to the directive that
 * governs scripts (script-src-elem, else script-src, else default-src). A policy that runs
 * scripts by nonce also needs that nonce on the tag, so it is returned for the tag.
 */
export function allowScript(csp: string, src: string): { csp: string; nonce?: string } {
  const dirs = csp.split(';').map((d) => d.trim()).filter(Boolean);
  const name = (d: string) => d.split(/\s+/)[0].toLowerCase();
  const i = ['script-src-elem', 'script-src', 'default-src'].map((n) => dirs.findIndex((d) => name(d) === n)).find((x) => x >= 0);
  if (i === undefined) return { csp };
  const parts = dirs[i].split(/\s+/);
  const nonce = parts.map((p) => /^'nonce-([^']+)'$/.exec(p)?.[1]).find(Boolean);
  const rest = parts.slice(1).filter((p) => p.toLowerCase() !== "'none'");
  dirs[i] = [parts[0], ...rest, src].join(' ');
  return { csp: dirs.join('; '), nonce };
}

/** Puts the script tag into an HTML page: before </body> when there is one, else at the end. */
export function injectTag(html: string, tag: string): string {
  const i = html.search(/<\/body\s*>/i);
  return i < 0 ? html + tag : html.slice(0, i) + tag + html.slice(i);
}

export class LiveApps {
  private proxies = new Map<string, { server: Server; port: number }>();
  private procs = new Map<string, Proc>();
  /** Websockets passed through, closed with the proxies. */
  private sockets = new Set<{ destroy(): void }>();

  constructor(
    private readonly opts: { host: string; inspectJs: string; inspectTag: string },
  ) {}

  static valid(url: string): boolean {
    return LIVE_APP_URL.test(url);
  }

  /** The proxy for an app, started on first use. */
  async proxy(url: string): Promise<number> {
    const key = norm(url);
    const have = this.proxies.get(key);
    if (have) return have.port;
    const server = this.makeProxy(key);
    const port = await new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, this.opts.host, () => resolve((server.address() as AddressInfo).port));
    });
    this.proxies.set(key, { server, port });
    return port;
  }

  /** Whether the app answers (or arteffect is starting it), without starting a proxy for it. */
  async status(url: string): Promise<LiveStatus> {
    const key = norm(url);
    if (await answers(key)) return 'live';
    const p = this.procs.get(key);
    return p && !p.exited ? 'starting' : 'down';
  }

  /** Whether the app answers, what arteffect started, and the proxy's origin for `hostname`. */
  async state(url: string, hostname: string): Promise<LiveState> {
    const key = norm(url);
    const port = await this.proxy(key);
    const up = await answers(key);
    const p = this.procs.get(key);
    const running = !!p && !p.exited;
    return { url: key, origin: `http://${hostname}:${port}`, status: up ? 'live' : running ? 'starting' : 'down', running, log: p ? p.log.slice(-60) : [] };
  }

  /** Runs the app's start command from `cwd`, unless arteffect already runs it. */
  start(url: string, command: string, cwd: string): void {
    const key = norm(url);
    const have = this.procs.get(key);
    if (have && !have.exited) return;
    const log: string[] = [`$ ${command}`];
    const child = spawn(command, { cwd, shell: true, detached: process.platform !== 'win32', env: { ...process.env, FORCE_COLOR: '0', BROWSER: 'none' }, stdio: ['ignore', 'pipe', 'pipe'] });
    const proc: Proc = { child, log, exited: false };
    const add = (chunk: Buffer) => {
      // Escape codes and carriage-return redraws don't belong in a plain log.
      for (const line of chunk.toString('utf8').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/)) {
        const l = line.split('\r').pop() ?? '';
        if (l.trim() || log[log.length - 1] !== '') log.push(l);
      }
      if (log.length > LOG_LINES) log.splice(0, log.length - LOG_LINES);
    };
    child.stdout?.on('data', add);
    child.stderr?.on('data', add);
    child.on('error', (e) => { log.push(`Could not start: ${e.message}`); proc.exited = true; });
    child.on('exit', (code, signal) => { proc.exited = true; log.push(signal ? `Stopped (${signal})` : `Exited with code ${code}`); });
    this.procs.set(key, proc);
  }

  /** Adds a line of arteffect's own to the app's log, when arteffect runs the app. */
  note(url: string, line: string): void {
    const p = this.procs.get(norm(url));
    if (!p) return;
    p.log.push(line);
    if (p.log.length > LOG_LINES) p.log.splice(0, p.log.length - LOG_LINES);
  }

  /** Stops the app's process, if arteffect started it. */
  stop(url: string): boolean {
    const p = this.procs.get(norm(url));
    if (!p || p.exited || !p.child.pid) return false;
    try {
      // The start command usually runs the server as a child of a shell: stop the whole group.
      if (process.platform === 'win32') p.child.kill();
      else process.kill(-p.child.pid, 'SIGTERM');
    } catch {
      p.child.kill();
    }
    return true;
  }

  async close(): Promise<void> {
    for (const url of this.procs.keys()) this.stop(url);
    for (const s of this.sockets) s.destroy();
    this.sockets.clear();
    await Promise.all([...this.proxies.values()].map((p) => new Promise((r) => { p.server.close(r); p.server.closeAllConnections(); })));
    this.proxies.clear();
  }

  private makeProxy(target: string): Server {
    const up = new URL(target);
    const upOrigin = up.origin;
    const opts = this.opts;
    // Headers on the way in: the app sees requests as if made to it directly.
    const inbound = (h: IncomingHttpHeaders, self: string): IncomingHttpHeaders => {
      const out: IncomingHttpHeaders = { ...h, host: up.host };
      if (out.origin === self) out.origin = upOrigin;
      if (typeof out.referer === 'string' && out.referer.startsWith(self)) out.referer = upOrigin + out.referer.slice(self.length);
      return out;
    };
    const selfOf = (h: IncomingHttpHeaders) => `http://${h.host ?? ''}`;

    const server = createServer((req, res) => {
      const self = selfOf(req.headers);
      if ((req.url ?? '').startsWith('/__arteffect/inspect.js')) {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(opts.inspectJs);
      }
      // Ask for plain bytes, so an HTML page can be read and the picker added.
      const headers = { ...inbound(req.headers, self), 'accept-encoding': 'identity' };
      const out = httpRequest({ hostname: up.hostname.replace(/^\[|\]$/g, ''), port: up.port, method: req.method, path: req.url, headers }, (pres) => {
        const h: Record<string, string | string[] | number | undefined> = { ...pres.headers };
        delete h['x-frame-options'];
        for (const k of ['content-security-policy', 'content-security-policy-report-only']) {
          const v = h[k];
          if (typeof v === 'string') h[k] = withoutFrameAncestors(v);
          else if (Array.isArray(v)) h[k] = v.map(withoutFrameAncestors);
        }
        const loc = h.location;
        if (typeof loc === 'string' && loc.startsWith(upOrigin)) h.location = self + loc.slice(upOrigin.length);
        const html = /^text\/html/i.test(String(h['content-type'] ?? '')) && req.method !== 'HEAD' && !h['content-encoding'];
        if (!html) {
          res.writeHead(pres.statusCode ?? 502, h);
          return pres.pipe(res);
        }
        // The app's own CSP must let the picker in: its URL (or the policy's nonce) is added.
        let tag = opts.inspectTag;
        const pick = `${self}/__arteffect/inspect.js`;
        for (const k of ['content-security-policy', 'content-security-policy-report-only']) {
          const v = h[k];
          const fix = (c: string) => { const a = allowScript(c, pick); if (a.nonce && k === 'content-security-policy' && !/\snonce=/.test(tag)) tag = tag.replace('<script ', `<script nonce="${a.nonce.replace(/"/g, '')}" `); return a.csp; };
          if (typeof v === 'string') h[k] = fix(v);
          else if (Array.isArray(v)) h[k] = v.map(fix);
        }
        const chunks: Buffer[] = [];
        pres.on('data', (c: Buffer) => chunks.push(c));
        pres.on('end', () => {
          const body = Buffer.from(injectTag(Buffer.concat(chunks).toString('utf8'), tag), 'utf8');
          delete h['transfer-encoding'];
          h['content-length'] = body.length;
          res.writeHead(pres.statusCode ?? 200, h);
          res.end(body);
        });
        pres.on('error', () => res.destroy());
      });
      out.on('error', () => {
        if (res.headersSent) return res.destroy();
        res.writeHead(502, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(`<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;color:#777;display:grid;place-items:center;height:100vh;margin:0">${target} isn't answering</body>${opts.inspectTag}`);
      });
      req.pipe(out);
    });

    // Websockets (hot reload): replay the upgrade request to the app, then join the sockets.
    server.on('upgrade', (req, socket, head) => {
      const self = selfOf(req.headers);
      const upstream = connect(Number(up.port), up.hostname.replace(/^\[|\]$/g, ''), () => {
        const h = inbound(req.headers, self);
        const lines = [`${req.method} ${req.url} HTTP/1.1`];
        for (const [k, v] of Object.entries(h)) for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) lines.push(`${k}: ${one}`);
        upstream.write(lines.join('\r\n') + '\r\n\r\n');
        if (head?.length) upstream.write(head);
        upstream.pipe(socket);
        socket.pipe(upstream);
      });
      this.sockets.add(socket);
      this.sockets.add(upstream);
      const end = () => { upstream.destroy(); socket.destroy(); };
      socket.on('close', () => { this.sockets.delete(socket); this.sockets.delete(upstream); });
      upstream.on('error', end);
      socket.on('error', end);
      upstream.on('close', () => socket.destroy());
      socket.on('close', () => upstream.destroy());
    });
    return server;
  }
}

function norm(url: string): string {
  return url.replace(/\/+$/, '');
}

/** Whether something answers HTTP at the app's url (any status counts). */
function answers(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const u = new URL(url);
    const req = httpRequest({ hostname: u.hostname.replace(/^\[|\]$/g, ''), port: u.port, method: 'HEAD', path: '/', timeout: 1500 }, (res) => {
      res.resume();
      resolve(true);
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
    req.end();
  });
}
