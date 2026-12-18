// Shells for the workbench page in a browser (the viewer serves the desktop app's page at /).
// The page opens a WebSocket at /api/term; each connection runs `arteffect-session --web`
// (crates/session/src/web.rs) and relays it: the page's JSON requests go to its stdin, one
// per line, and its framed output comes back as binary messages of `view:u32 LE` + a
// message (crates/session/src/term.rs), the same messages the app's own page gets.
//
// A shell is the whole computer, so who may open one is narrow: this computer's own browser
// (the viewer's own origins), or over Tailscale only the device's owner, never the other
// logins Sharing lets in to look at exhibits.

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { statSync } from 'node:fs';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';

export const TERM_PATH = '/api/term';

/** Whether this request may open shells, and if not, why (shown on the page). */
export type ShellAccess = { ok: true } | { ok: false; reason: string };

export interface TermBridgeOptions {
  /** The app's arteffect-session binary (hooks.ts sessionBin), if there is one. */
  bin(): string | undefined;
  /** Who is asking: this computer's browser, the tailnet's owner, or nobody else. A WebSocket
   * (`upgrade`) must also come from the viewer's own page (its Origin). */
  access(req: IncomingMessage, upgrade: boolean): ShellAccess;
}

/** Splits `len:u32 LE` frames out of a byte stream. */
export class Frames {
  private buf: Buffer = Buffer.alloc(0);
  push(chunk: Buffer, each: (frame: Buffer) => void) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    while (this.buf.length >= 4) {
      const n = this.buf.readUInt32LE(0);
      if (this.buf.length < 4 + n) break;
      each(this.buf.subarray(4, 4 + n));
      this.buf = this.buf.subarray(4 + n);
    }
  }
}

/** Whether `bin` is a session binary new enough for `--web` (an app from before it isn't). */
const canWeb = new Map<string, boolean>();
export function speaksWeb(bin: string): boolean {
  let key = bin;
  try {
    key += ':' + statSync(bin).mtimeMs;
  } catch {
    return false;
  }
  let ok = canWeb.get(key);
  if (ok === undefined) {
    try {
      ok = execFileSync(bin, ['--help'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).includes('--web');
    } catch {
      ok = false;
    }
    canWeb.set(key, ok);
  }
  return ok;
}

export class TermBridge {
  private wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  private children = new Set<ChildProcess>();

  constructor(private opts: TermBridgeOptions) {}

  /** Whether the page asking may have shells here: what /api/term/status answers. */
  status(req: IncomingMessage): { available: boolean; reason?: string } {
    const a = this.opts.access(req, false);
    if (!a.ok) return { available: false, reason: a.reason };
    const bin = this.opts.bin();
    if (!bin) return { available: false, reason: 'Shells need the arteffect app on this computer.' };
    if (!speaksWeb(bin)) return { available: false, reason: 'Shells need a newer arteffect app on this computer.' };
    return { available: true };
  }

  /** Take /api/term upgrades on `server`; leave every other upgrade alone. */
  attach(server: Server) {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      if (new URL(req.url ?? '/', 'http://x').pathname !== TERM_PATH) return;
      const refuse = (code: number, why: string) => {
        socket.end(`HTTP/1.1 ${code} ${code === 403 ? 'Forbidden' : 'Service Unavailable'}\r\ncontent-type: text/plain\r\nconnection: close\r\n\r\n${why}`);
      };
      const a = this.opts.access(req, true);
      if (!a.ok) return refuse(403, a.reason);
      const bin = this.opts.bin();
      if (!bin || !speaksWeb(bin)) return refuse(503, 'Shells need a newer arteffect app on this computer.');
      this.wss.handleUpgrade(req, socket, head, (ws) => this.serve(ws, bin));
    });
  }

  private serve(ws: WebSocket, bin: string) {
    const child = spawn(bin, ['--web'], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.children.add(child);
    const frames = new Frames();
    let err = '';
    child.stdout!.on('data', (d: Buffer) => frames.push(d, (f) => ws.readyState === ws.OPEN && ws.send(f, { binary: true })));
    child.stderr!.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-400); });
    child.on('error', (e) => { err = e.message; });
    child.on('close', (code) => {
      this.children.delete(child);
      if (ws.readyState === ws.OPEN) ws.close(1011, (code === 0 ? 'The shell bridge ended' : err.trim().split('\n').pop() || 'The shell bridge stopped').slice(0, 120));
    });
    child.stdin!.on('error', () => {});
    // A bad frame or a dropped connection is that page's problem, never the viewer's.
    ws.on('error', () => ws.terminate());
    ws.on('message', (data, binary) => {
      if (binary) return;
      const line = data.toString().replace(/\n/g, ' ');
      child.stdin!.write(line + '\n');
    });
    // The page went away: let go of its views (their shells keep running), then stop.
    ws.on('close', () => {
      child.stdin!.end();
      setTimeout(() => child.kill(), 3000).unref();
    });
  }

  close() {
    for (const c of this.children) c.kill();
    for (const ws of this.wss.clients) ws.terminate();
    this.wss.close();
  }
}
