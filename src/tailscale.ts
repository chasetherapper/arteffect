import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { IncomingMessage } from 'node:http';

/**
 * `arteffect dev --tailscale`: reach the viewer from the person's other devices over
 * HTTPS at this computer's tailnet name, through `tailscale serve`. The viewer still
 * listens on 127.0.0.1 only; Tailscale terminates TLS and proxies in, adding the
 * tailnet identity of whoever is asking (Tailscale-User-Login), which the viewer checks.
 *
 * The app and the sandboxed exhibit content keep separate origins, so each gets its own
 * HTTPS port on the tailnet name (Serve allows 443, 8443 and 10000).
 */
export const TAILNET_PORTS = { app: 443, content: 8443 } as const;

/** Where the macOS app keeps its CLI when `tailscale` isn't on PATH. */
const MAC_APP_CLI = '/Applications/Tailscale.app/Contents/MacOS/Tailscale';

/** The Tailscale CLI: `tailscale` on PATH, else the one inside the macOS app. */
export function tailscaleBinary(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string | undefined {
  const exe = (p: string) => {
    try {
      accessSync(p, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const p = join(dir, platform === 'win32' ? 'tailscale.exe' : 'tailscale');
    if (exe(p)) return p;
  }
  if (platform === 'darwin' && exe(MAC_APP_CLI)) return MAC_APP_CLI;
  return undefined;
}

export interface TailnetSelf {
  /** This computer's MagicDNS name, e.g. "mac.tail1234.ts.net" (no trailing dot). */
  dnsName: string;
  /** The login of the person this computer is signed in as, e.g. "chase@github". */
  owner?: string;
}

/** Reads this device's name and owner out of `tailscale status --json`. */
export function parseStatus(json: string): TailnetSelf {
  let s: any;
  try {
    s = JSON.parse(json);
  } catch {
    throw new Error('tailscale status --json printed something that is not JSON');
  }
  if (s?.BackendState && s.BackendState !== 'Running') throw new Error(`Tailscale is ${String(s.BackendState).toLowerCase()}. Sign in and connect, then try again.`);
  const dnsName = typeof s?.Self?.DNSName === 'string' ? s.Self.DNSName.replace(/\.$/, '') : '';
  if (!dnsName) throw new Error('This computer has no tailnet name. Turn on MagicDNS for the tailnet, then try again.');
  const user = s?.User?.[String(s?.Self?.UserID)];
  const owner = typeof user?.LoginName === 'string' && user.LoginName ? user.LoginName : undefined;
  return { dnsName, owner };
}

function run(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: 15_000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`${['tailscale', ...args].join(' ')} failed: ${(String(stderr).trim() || err.message).split('\n')[0]}`));
      resolve(String(stdout));
    });
  });
}

export async function tailnetSelf(bin: string): Promise<TailnetSelf> {
  return parseStatus(await run(bin, ['status', '--json']));
}

export interface Tailnet {
  /** https://<name> for the app. */
  origin: string;
  /** https://<name>:8443 for exhibit content. */
  contentOrigin: string;
  /** The tailnet logins let in, lower case. */
  allow: string[];
}

/** The viewer's view of the tailnet: its two origins and who may use them. */
export function tailnetFor(self: TailnetSelf, extra: string[] = []): Tailnet {
  const allow = [...new Set([self.owner, ...extra].filter((l): l is string => !!l).map((l) => l.trim().toLowerCase()).filter(Boolean))];
  if (!allow.length) throw new Error(`Couldn't tell who this computer is signed in as, so nobody would be let in. Name the login: arteffect dev --tailscale --allow you@example.com`);
  return {
    origin: `https://${self.dnsName}`,
    contentOrigin: `https://${self.dnsName}:${TAILNET_PORTS.content}`,
    allow,
  };
}

const header = (req: Pick<IncomingMessage, 'headers'>, name: string) => {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
};

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

/**
 * Whether a request came in through `tailscale serve` rather than straight from this
 * computer. Serve keeps the tailnet Host and adds X-Forwarded-* and identity headers;
 * a local browser asks for 127.0.0.1 or localhost with none of them. Anything else (a
 * page that rebinds its own name to 127.0.0.1, say) is treated as remote, so it has to
 * carry an allowed tailnet identity too.
 */
export function viaTailnet(req: Pick<IncomingMessage, 'headers'>): boolean {
  if (!LOOPBACK_HOST.test(header(req, 'host') ?? '')) return true;
  return ['x-forwarded-for', 'x-forwarded-host', 'tailscale-user-login'].some((h) => header(req, h) !== undefined);
}

/**
 * Lets a request in or says why not. Local requests pass. Tailnet requests need
 * Tailscale-User-Login (Serve sets it, and drops any the client sent) to be an allowed
 * login; tagged devices and Funnel traffic carry none, so they are refused.
 */
export function tailnetAccess(req: Pick<IncomingMessage, 'headers'>, tailnet: Pick<Tailnet, 'allow'>): { ok: true; remote: boolean; login?: string } | { ok: false; reason: string } {
  if (!viaTailnet(req)) return { ok: true, remote: false };
  const login = header(req, 'tailscale-user-login')?.trim();
  if (!login) return { ok: false, reason: 'This viewer only answers signed-in tailnet users.' };
  if (!tailnet.allow.includes(login.toLowerCase())) return { ok: false, reason: `${login} isn't allowed on this viewer.` };
  return { ok: true, remote: true, login };
}

/** The `tailscale serve` arguments that proxy one tailnet HTTPS port to a local port. */
export function serveArgs(httpsPort: number, localPort: number): string[] {
  return ['serve', `--https=${httpsPort}`, `http://127.0.0.1:${localPort}`];
}

export interface Serve {
  stop(): Promise<void>;
}

/**
 * Runs `tailscale serve` in the foreground for the app and content ports. Foreground
 * serves end with their process, so stopping (or the viewer exiting) takes the viewer
 * off the tailnet; `stop` also turns both ports off in case a process outlived its kill.
 */
export async function startServe(bin: string, ports: { app: number; content: number }, log: (line: string) => void = (l) => console.error(l)): Promise<Serve> {
  const children: ChildProcess[] = [];
  let stopping = false;
  const pairs: [number, number][] = [
    [TAILNET_PORTS.app, ports.app],
    [TAILNET_PORTS.content, ports.content],
  ];
  for (const [https, local] of pairs) {
    const child = spawn(bin, serveArgs(https, local), { stdio: ['ignore', 'pipe', 'pipe'] });
    // Serve prints a link here when the tailnet hasn't enabled it yet; pass that on.
    const relay = (b: Buffer) => {
      for (const line of String(b).split('\n')) if (line.trim()) log(`tailscale: ${line.trim()}`);
    };
    child.stdout?.on('data', relay);
    child.stderr?.on('data', relay);
    child.on('exit', (code, signal) => {
      if (!stopping && (code || signal)) log(`tailscale serve on :${https} stopped (${signal ?? `exit ${code}`}).`);
    });
    child.on('error', (e) => log(`tailscale serve on :${https} failed: ${e.message}`));
    children.push(child);
  }
  return {
    async stop() {
      if (stopping) return;
      stopping = true;
      for (const c of children) if (c.exitCode === null && c.signalCode === null) c.kill('SIGTERM');
      await Promise.all(pairs.map(([https]) => run(bin, ['serve', `--https=${https}`, 'off']).catch(() => undefined)));
    },
  };
}
