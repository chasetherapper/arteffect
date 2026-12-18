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

/**
 * The Tailscale CLI. On a Mac the app's own binary comes first: the `tailscale` the app
 * puts on PATH is a shell script that runs it as a child instead of exec'ing it, so
 * killing the script would leave the real Serve running and holding its port.
 */
export function tailscaleBinary(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string | undefined {
  const exe = (p: string) => {
    try {
      accessSync(p, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
  if (platform === 'darwin' && exe(MAC_APP_CLI)) return MAC_APP_CLI;
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const p = join(dir, platform === 'win32' ? 'tailscale.exe' : 'tailscale');
    if (exe(p)) return p;
  }
  return undefined;
}

/**
 * The environment to run the CLI in. The macOS app's binary decides from its environment
 * whether to act as the CLI or start the GUI, and with no terminal around (the viewer
 * started detached, with a clean environment) it tries the GUI, prints "Cannot run
 * Tailscale GUI" and exits. TAILSCALE_BE_CLI=1 tells it to be the CLI.
 */
export function cliEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...env, TAILSCALE_BE_CLI: '1' };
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
    execFile(bin, args, { timeout: 15_000, env: cliEnv() }, (err, stdout, stderr) => {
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
  /** This device's owner, lower case: the one login that may open shells here (term-bridge.ts). */
  owner?: string;
}

/** The viewer's view of the tailnet: its two origins and who may use them. */
export function tailnetFor(self: TailnetSelf, extra: string[] = []): Tailnet {
  const allow = [...new Set([self.owner, ...extra].filter((l): l is string => !!l).map((l) => l.trim().toLowerCase()).filter(Boolean))];
  if (!allow.length) throw new Error(`Couldn't tell who this computer is signed in as, so nobody would be let in. Name the login: arteffect dev --tailscale --allow you@example.com`);
  return {
    origin: `https://${self.dnsName}`,
    contentOrigin: `https://${self.dnsName}:${TAILNET_PORTS.content}`,
    allow,
    ...(self.owner ? { owner: self.owner.trim().toLowerCase() } : {}),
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
/** Tries and back-off (times the try number) when the port or config is busy: about 6s in all. */
const RETRIES = 5;
const RETRY_MS = 400;
/** How long to wait for one Serve to say it's up before starting the next. */
const SERVE_READY_MS = 5_000;
/** What Serve says when another client changed the serve config under it. */
const CONFIG_BUSY = /etag mismatch|another client is changing the serve config/i;
/**
 * What Serve says when the port is still held. Right after a restart that's usually the
 * previous viewer's Serve, which was told to stop but hasn't let go yet, so it's worth
 * waiting for; a Serve that really keeps the port still ends in an error after the tries.
 */
const PORT_HELD = /listener already exists/i;

export async function startServe(bin: string, ports: { app: number; content: number }, log: (line: string) => void = (l) => console.error(l), onExit?: (why: string) => void): Promise<Serve> {
  const children: ChildProcess[] = [];
  let stopping = false;
  const pairs: [number, number][] = [
    [TAILNET_PORTS.app, ports.app],
    [TAILNET_PORTS.content, ports.content],
  ];
  // A viewer that was killed outright leaves its Serves running, and they keep the ports
  // ("listener already exists"); `serve --https=N off` can't remove a foreground Serve.
  await stopLeftoverServes(pairs, log);
  // One at a time: Tailscale lets one client change the serve config at once, and a
  // second Serve started alongside the first is refused ("etag mismatch") and exits.
  for (const [https, local] of pairs) {
    if (stopping) break;
    await serveOne(https, local);
  }

  /** Starts Serve for one port; resolves once it's up, has given up, or has a link to show. */
  function serveOne(https: number, local: number, tries = 0): Promise<void> {
    return new Promise((ready) => {
      // Its own process group, so stopping takes down anything it started too (a wrapper
      // script's child, say), not just the process we spawned.
      const child = spawn(bin, serveArgs(https, local), { env: cliEnv(), stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
      children.push(child);
      const settled = setTimeout(ready, SERVE_READY_MS);
      const done = () => {
        clearTimeout(settled);
        ready();
      };
      // The last thing Serve said, so an exit can say why instead of only its code.
      let said = '';
      let busy = false;
      // Serve prints a link here when the tailnet hasn't enabled it yet; pass that on.
      const relay = (b: Buffer) => {
        for (const line of String(b).split('\n')) {
          if (!line.trim()) continue;
          said = line.trim();
          if (CONFIG_BUSY.test(said) || PORT_HELD.test(said)) busy = true;
          log(`tailscale: ${said}`);
          if (/available (within|on) your tailnet/i.test(said) || TS_LINK.test(said)) done();
        }
      };
      child.stdout?.on('data', relay);
      child.stderr?.on('data', relay);
      // The CLI couldn't be run at all: 'close' follows and says so.
      child.on('error', (e) => { said = e.message; });
      // 'close', not 'exit': it waits for the output, so the reason has arrived.
      child.on('close', (code, signal) => {
        children.splice(children.indexOf(child), 1);
        if (stopping) return done();
        // Another client was changing the config at the same moment, or an old Serve hasn't
        // let go of the port yet: wait and go again.
        if (busy && tries < RETRIES) {
          log(`tailscale serve on :${https}: the port or serve config was busy, trying again`);
          clearTimeout(settled);
          setTimeout(() => void serveOne(https, local, tries + 1).then(ready), RETRY_MS * (tries + 1));
          return;
        }
        // A foreground serve only ends on its own when something went wrong.
        const why = `tailscale serve on :${https} stopped (${signal ?? `exit ${code}`})${said ? `: ${said.replace(/^error:\s*/i, '').replace(/\.$/, '')}` : ''}.`;
        if (code || signal) log(why);
        onExit?.(why);
        done();
      });
      child.on('error', (e) => {
        log(`tailscale serve on :${https} failed: ${e.message}`);
        if (!stopping) onExit?.(`tailscale serve on :${https} failed: ${e.message}`);
        done();
      });
    });
  }
  return {
    async stop() {
      if (stopping) return;
      stopping = true;
      // Wait for them to go: a viewer that exits right after (a restart) would otherwise leave
      // its Serves still holding the ports while the next viewer starts its own.
      const gone = children.map((c) => new Promise<void>((r) => (c.exitCode !== null || c.signalCode !== null ? r() : c.once('close', () => r()))));
      for (const c of children) killGroup(c);
      await Promise.race([Promise.all(gone), new Promise((r) => setTimeout(r, 3_000))]);
      await Promise.all(pairs.map(([https]) => run(bin, ['serve', `--https=${https}`, 'off']).catch(() => undefined)));
    },
  };
}

function killGroup(c: ChildProcess) {
  if (c.pid === undefined) return;
  try {
    if (process.platform === 'win32') c.kill('SIGTERM');
    else process.kill(-c.pid, 'SIGTERM');
  } catch {
    // Already gone.
  }
}

/** The pids of `tailscale serve` processes proxying these ports, from `ps -axo pid=,command=` output. */
export function leftoverServes(ps: string, pairs: [number, number][], self = process.pid): number[] {
  const wanted = new Set(pairs.map(([https, local]) => serveArgs(https, local).join(' ')));
  const pids: number[] = [];
  for (const line of ps.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(.*)$/);
    if (!m) continue;
    const pid = Number(m[1]);
    if (pid === self) continue;
    const words = m[2].trim().split(/\s+/);
    const at = words.indexOf('serve');
    if (at < 1 || !/tailscale$/i.test(words[at - 1].split('/').pop() ?? '')) continue;
    if (wanted.has(words.slice(at, at + 3).join(' '))) pids.push(pid);
  }
  return pids;
}

/** Stops Serves an earlier viewer on these same local ports left running. */
async function stopLeftoverServes(pairs: [number, number][], log: (line: string) => void): Promise<void> {
  if (process.platform === 'win32') return;
  const ps = await new Promise<string>((resolve) => execFile('ps', ['-axo', 'pid=,command='], { timeout: 5_000 }, (err, out) => resolve(err ? '' : String(out))));
  const pids = leftoverServes(ps, pairs);
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM');
      log(`stopped a leftover tailscale serve (pid ${pid})`);
    } catch {
      // Gone, or not ours to stop.
    }
  }
  // Wait until they've gone (up to 3s), so the new Serves don't find the ports still held.
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  for (let i = 0; i < 30 && pids.some(alive); i++) await new Promise((r) => setTimeout(r, 100));
  if (pids.length) await new Promise((r) => setTimeout(r, 300));
}

/** What Settings shows about sharing on the tailnet. */
export interface ShareStatus {
  /** off, starting, on, or error (on was asked for and something is in the way). */
  state: 'off' | 'starting' | 'on' | 'error';
  /** Whether the Tailscale CLI is on this computer. */
  installed: boolean;
  /** Whether the person turned it on (saved in the config; it comes back on at the next start). */
  wanted: boolean;
  /** https://<name> while on. */
  url?: string;
  /** The tailnet logins let in while on. */
  allow?: string[];
  /** What went wrong, in a sentence. */
  error?: string;
  /** A link that fixes it, when Tailscale gave one (turning Serve on for the tailnet, say). */
  link?: string;
}

export interface ShareDeps {
  binary?: () => string | undefined;
  self?: (bin: string) => Promise<TailnetSelf>;
  serve?: typeof startServe;
  log?: (line: string) => void;
  /** How long to wait after starting Serve for it to say something's wrong (default 1.5s). */
  settleMs?: number;
}

/** Tailscale's own links, e.g. the page that turns Serve on for a tailnet. */
const TS_LINK = /https:\/\/login\.tailscale\.com\/\S+/;

/**
 * Turns sharing on the tailnet on and off inside a running viewer, so Settings can do what
 * `arteffect dev --tailscale` does without a restart. `tailnet` is what the viewer lets in
 * while sharing; it is undefined when off.
 */
export class TailnetShare {
  tailnet: Tailnet | undefined;
  private serve: Serve | undefined;
  private wanted = false;
  private busy: Promise<void> = Promise.resolve();
  private error: string | undefined;
  private link: string | undefined;
  private starting = false;
  private gen = 0;
  private deps: Required<ShareDeps>;

  constructor(
    private ports: { app: number; content: number },
    private extra: () => string[] = () => [],
    deps: ShareDeps = {},
  ) {
    this.deps = { binary: () => tailscaleBinary(), self: tailnetSelf, serve: startServe, log: (l) => console.error(l), settleMs: 1500, ...deps };
  }

  status(): ShareStatus {
    const installed = !!this.deps.binary();
    const base = { installed, wanted: this.wanted };
    if (!this.wanted) return { ...base, state: 'off' };
    if (this.starting) return { ...base, state: 'starting' };
    if (this.error || !this.tailnet) return { ...base, state: 'error', error: this.error ?? 'Not on the tailnet.', ...(this.link ? { link: this.link } : {}) };
    return { ...base, state: 'on', url: this.tailnet.origin, allow: this.tailnet.allow };
  }

  /** Turns sharing on or off; calls run one after another. Resolves once it has settled. */
  set(on: boolean): Promise<ShareStatus> {
    this.busy = this.busy.then(() => (on ? this.start() : this.stop())).catch(() => undefined);
    return this.busy.then(() => this.status());
  }

  private async start() {
    await this.stop();
    this.wanted = true;
    this.error = this.link = undefined;
    const bin = this.deps.binary();
    if (!bin) {
      this.error = "Tailscale isn't installed on this computer.";
      return;
    }
    this.starting = true;
    const gen = ++this.gen;
    try {
      const tailnet = tailnetFor(await this.deps.self(bin), this.extra());
      const log = (line: string) => {
        this.deps.log(line);
        // Serve prints a link when the tailnet hasn't allowed it yet, then waits.
        if (gen !== this.gen) return;
        if (/available within your tailnet|available on your tailnet/i.test(line)) this.error = this.link = undefined;
        const m = line.match(TS_LINK);
        if (m) {
          this.link = m[0];
          this.error = "Serve isn't turned on for your tailnet yet. Turn it on, then try again.";
        }
      };
      const onExit = (why: string) => {
        if (gen !== this.gen) return;
        this.error ??= why.replace(/^tailscale serve/, 'Tailscale Serve');
        this.tailnet = undefined;
      };
      this.serve = await this.deps.serve(bin, this.ports, log, onExit);
      this.tailnet = tailnet;
      // Serve complains (or exits) right away when it can't run; give it a moment to.
      if (this.deps.settleMs) await new Promise((r) => setTimeout(r, this.deps.settleMs));
    } catch (e) {
      this.error = (e as Error).message.replace(/arteffect dev --tailscale --allow/, 'Add the login to "tailscale": {"allow": [...]} in the config:');
    } finally {
      this.starting = false;
    }
  }

  private async stop() {
    this.gen++;
    this.wanted = false;
    this.tailnet = undefined;
    this.error = this.link = undefined;
    const s = this.serve;
    this.serve = undefined;
    await s?.stop();
  }
}
