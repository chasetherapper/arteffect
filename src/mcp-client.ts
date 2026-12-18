// arteffect as an MCP client: one connection per server in Settings › Connections, opened when a
// dashboard first needs it and closed after a few idle minutes. Remote servers that ask for a
// sign-in get the standard MCP OAuth flow: Sign in opens the server's page in the browser, which
// comes back to the viewer's /api/connections/callback.

import { randomBytes } from 'node:crypto';
import { Client, StreamableHTTPClientTransport, SSEClientTransport, UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/client';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/client/stdio';
import { secretStore, serverNamed, type ServerEntry } from './connections.js';
import { expandHome } from './config.js';

export type ServerState = 'ok' | 'signin' | 'down' | 'off' | 'missing';

export interface ServerStatus {
  state: ServerState;
  /** How long the last call or connect took. */
  ms?: number;
  /** What went wrong, in the server's or the network's words. */
  error?: string;
  at?: string;
}

export interface ToolInfo {
  name: string;
  description?: string;
  /** The server marks it read only (annotations.readOnlyHint). */
  readOnly: boolean;
  /** Dashboards may call it: read only and not turned off, or turned on by hand. */
  allowed: boolean;
}

export interface CallResult {
  /** The tool's answer, as the data file keeps it. */
  content: string;
  ms: number;
  /** Items in the answer when it's a list (or a list under one key), for "96 issues". */
  count?: number;
}

const IDLE_MS = 5 * 60_000;
const CALL_TIMEOUT_MS = 30_000;
const VERSION = '1';

interface Live {
  client: Client;
  close: () => Promise<void>;
  used: number;
  tools?: { at: number; list: { name: string; description?: string; readOnly: boolean }[] };
}

export class SignInNeeded extends Error {
  constructor(server: string) {
    super(`${server} needs you to sign in`);
  }
}

export class ConnectionPool {
  private live = new Map<string, Promise<Live>>();
  private status = new Map<string, ServerStatus>();
  /** Sign-ins under way, by OAuth state: which server, and the transport that will finish it. */
  private pending = new Map<string, { server: string; transport: StreamableHTTPClientTransport; at: number }>();
  /** The last page a server asked the person to sign in on, by server. */
  private signInUrl = new Map<string, string>();
  private sweep: NodeJS.Timeout;

  constructor(private opts: { callbackUrl: () => string; clientName?: string } ) {
    this.sweep = setInterval(() => this.closeIdle(), 60_000);
    this.sweep.unref();
  }

  statusOf(name: string): ServerStatus {
    const s = serverNamed(name);
    if (!s) return { state: 'missing' };
    if (s.off) return { state: 'off' };
    return this.status.get(s.name) ?? (s.url && !this.hasTokens(s) && this.signInUrl.has(s.name) ? { state: 'signin' } : { state: 'ok' });
  }

  private hasTokens(s: ServerEntry): boolean {
    return !!secretStore().get(s.name).tokens;
  }

  private setStatus(name: string, st: ServerStatus) {
    this.status.set(name, { ...st, at: new Date().toISOString() });
  }

  /** The server's tools, with whether dashboards may call each. */
  async tools(name: string, fresh = false): Promise<ToolInfo[]> {
    const s = this.entry(name);
    const l = await this.connect(s);
    if (fresh || !l.tools || Date.now() - l.tools.at > 10 * 60_000) {
      const list: { name: string; description?: string; readOnly: boolean }[] = [];
      let cursor: string | undefined;
      do {
        const page = await l.client.listTools(cursor ? { cursor } : undefined);
        for (const t of page.tools) list.push({ name: t.name, description: t.description, readOnly: t.annotations?.readOnlyHint === true });
        cursor = page.nextCursor;
      } while (cursor && list.length < 1000);
      l.tools = { at: Date.now(), list };
    }
    return l.tools.list.map((t) => ({ ...t, allowed: toolAllowed(s, t.name, t.readOnly) }));
  }

  /**
   * Calls a tool for a dashboard. Refuses one dashboards may not call (it changes things, or
   * the person turned it off).
   */
  async call(name: string, tool: string, args: Record<string, unknown> = {}): Promise<CallResult> {
    const s = this.entry(name);
    const started = Date.now();
    try {
      const tools = await this.tools(s.name);
      const t = tools.find((x) => x.name === tool);
      if (!t) throw new Error(`${s.name} has no tool "${tool}"`);
      if (!t.allowed) throw new Error(t.readOnly ? `${tool} is turned off for dashboards` : `${tool} can change things, so dashboards can't call it`);
      const l = await this.connect(s);
      const res = (await l.client.callTool({ name: tool, arguments: args }, { timeout: CALL_TIMEOUT_MS })) as { content?: unknown[]; structuredContent?: unknown; isError?: boolean };
      const ms = Date.now() - started;
      if (res.isError) throw new Error(textOf(res.content) || `${tool} failed`);
      const out = answerOf(res);
      this.setStatus(s.name, { state: 'ok', ms });
      return { ...out, ms };
    } catch (err) {
      this.failed(s, err, Date.now() - started);
      throw err instanceof UnauthorizedError ? new SignInNeeded(s.name) : err;
    }
  }

  /** Connects (or reconnects) now, for Settings: the server's state and tools. */
  async check(name: string): Promise<{ status: ServerStatus; tools?: ToolInfo[] }> {
    const s = this.entry(name);
    if (s.off) return { status: { state: 'off' } };
    const started = Date.now();
    try {
      const tools = await this.tools(s.name, true);
      this.setStatus(s.name, { state: 'ok', ms: Date.now() - started });
      return { status: this.statusOf(s.name), tools };
    } catch (err) {
      this.failed(s, err, Date.now() - started);
      return { status: this.statusOf(s.name) };
    }
  }

  private failed(s: ServerEntry, err: unknown, ms: number) {
    if (err instanceof UnauthorizedError || err instanceof SignInNeeded) this.setStatus(s.name, { state: 'signin', ms });
    else this.setStatus(s.name, { state: 'down', ms, error: err instanceof Error ? err.message.slice(0, 300) : String(err) });
    // A broken connection is opened again next time.
    if (!(err instanceof Error && /can't call it|turned off|has no tool/.test(err.message))) void this.drop(s.name);
  }

  /** Starts a sign-in: the page to open in the browser. */
  async signIn(name: string): Promise<{ url?: string; done?: boolean }> {
    const s = this.entry(name);
    if (!s.url) throw new Error(`${s.name} runs on this computer and has no sign-in`);
    await this.drop(s.name);
    this.signInUrl.delete(s.name);
    try {
      await this.connect(s, true);
      this.setStatus(s.name, { state: 'ok' });
      return { done: true };
    } catch (err) {
      const url = this.signInUrl.get(s.name);
      if (url) return { url };
      throw err;
    }
  }

  /** The browser came back from a server's sign-in page. */
  async finish(state: string, code: string): Promise<string> {
    const p = this.pending.get(state);
    if (!p) throw new Error('This sign-in expired. Start it again from Settings › Connections.');
    this.pending.delete(state);
    await p.transport.finishAuth(code);
    this.signInUrl.delete(p.server);
    this.status.delete(p.server);
    await this.drop(p.server);
    await this.check(p.server);
    return p.server;
  }

  signOut(name: string): void {
    const s = this.entry(name);
    secretStore().update(s.name, (x) => { const { tokens: _t, verifier: _v, ...rest } = x; return rest; });
    void this.drop(s.name);
    this.setStatus(s.name, { state: 'signin' });
  }

  /** After Settings changed a server: forget its connection and state. */
  async forget(name: string): Promise<void> {
    this.status.delete(name);
    this.signInUrl.delete(name);
    await this.drop(name);
  }

  async close(): Promise<void> {
    clearInterval(this.sweep);
    await Promise.all([...this.live.keys()].map((n) => this.drop(n)));
  }

  private entry(name: string): ServerEntry {
    const s = serverNamed(name);
    if (!s) throw new Error(`No server named "${name}" in Settings › Connections`);
    if (s.off) throw new Error(`${s.name} is turned off in Settings › Connections`);
    return s;
  }

  private async drop(name: string) {
    const l = this.live.get(name);
    this.live.delete(name);
    if (l) await l.then((x) => x.close()).catch(() => undefined);
  }

  private closeIdle() {
    for (const [name, p] of this.live) p.then((l) => { if (Date.now() - l.used > IDLE_MS && this.live.get(name) === p) void this.drop(name); }).catch(() => undefined);
  }

  private connect(s: ServerEntry, interactive = false): Promise<Live> {
    const have = this.live.get(s.name);
    if (have) return have.then((l) => ((l.used = Date.now()), l));
    const p = this.open(s, interactive);
    this.live.set(s.name, p);
    p.catch(() => { if (this.live.get(s.name) === p) this.live.delete(s.name); });
    return p;
  }

  private async open(s: ServerEntry, interactive: boolean): Promise<Live> {
    const secrets = secretStore().get(s.name);
    const client = new Client({ name: this.opts.clientName ?? 'arteffect', version: VERSION });
    if (s.command) {
      const transport = new StdioClientTransport({
        command: s.command,
        args: s.args ?? [],
        env: { ...getDefaultEnvironment(), PATH: process.env.PATH ?? '', ...(secrets.env ?? {}) },
        ...(s.cwd ? { cwd: expandHome(s.cwd) } : {}),
        stderr: 'ignore',
      });
      await withTimeout(client.connect(transport), 30_000, `${s.name} didn't start within 30 seconds`);
      return { client, close: () => client.close(), used: Date.now() };
    }
    const url = new URL(s.url!);
    const headers = secrets.headers ?? {};
    const state = randomBytes(16).toString('hex');
    const provider = this.provider(s.name, state, interactive);
    const http = new StreamableHTTPClientTransport(url, { authProvider: provider, requestInit: { headers } });
    this.pending.set(state, { server: s.name, transport: http, at: Date.now() });
    for (const [k, v] of this.pending) if (Date.now() - v.at > 30 * 60_000) this.pending.delete(k);
    try {
      await withTimeout(client.connect(http), 30_000, `${s.name} didn't answer within 30 seconds`);
      if (!interactive) this.pending.delete(state);
      return { client, close: () => client.close(), used: Date.now() };
    } catch (err) {
      if (err instanceof UnauthorizedError) throw err;
      // Older servers speak SSE rather than Streamable HTTP.
      if (/40[45]|405|Not Found|Method Not Allowed/i.test(err instanceof Error ? err.message : '')) {
        this.pending.delete(state);
        const sseClient = new Client({ name: this.opts.clientName ?? 'arteffect', version: VERSION });
        const sse = new SSEClientTransport(url, { authProvider: this.provider(s.name, state, interactive), requestInit: { headers } });
        await withTimeout(sseClient.connect(sse), 30_000, `${s.name} didn't answer within 30 seconds`);
        return { client: sseClient, close: () => sseClient.close(), used: Date.now() };
      }
      throw err;
    }
  }

  /** OAuth for one server, its secrets in the secret store. */
  private provider(server: string, state: string, interactive: boolean): OAuthClientProvider {
    const store = secretStore();
    const pool = this;
    return {
      get redirectUrl() { return pool.opts.callbackUrl(); },
      get clientMetadata() {
        return { client_name: 'arteffect', redirect_uris: [pool.opts.callbackUrl()], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
      },
      state: () => state,
      // A client registered for another callback (the viewer moved to another port) is registered again.
      clientInformation: () => {
        const c = store.get(server).client as { redirect_uris?: unknown } | undefined;
        return (c && (!Array.isArray(c.redirect_uris) || c.redirect_uris.includes(pool.opts.callbackUrl())) ? c : undefined) as never;
      },
      saveClientInformation: (info) => store.update(server, (s) => ({ ...s, client: info as Record<string, unknown> })),
      tokens: () => store.get(server).tokens as never,
      saveTokens: (tokens) => store.update(server, (s) => ({ ...s, tokens: tokens as Record<string, unknown> })),
      redirectToAuthorization: (u: URL) => { pool.signInUrl.set(server, u.toString()); if (!interactive) pool.setStatus(server, { state: 'signin' }); },
      saveCodeVerifier: (v: string) => store.update(server, (s) => ({ ...s, verifier: v })),
      codeVerifier: () => store.get(server).verifier ?? '',
    } as OAuthClientProvider;
  }
}

/** A tool dashboards may call: read only unless turned off, or turned on by hand. */
export function toolAllowed(s: ServerEntry, tool: string, readOnly: boolean): boolean {
  const set = s.tools?.[tool];
  if (set === false) return false;
  if (set === true) return true;
  return readOnly;
}

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let t: NodeJS.Timeout;
  return Promise.race([p, new Promise<T>((_, no) => { t = setTimeout(() => no(new Error(message)), ms); })]).finally(() => clearTimeout(t));
}

function textOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content.map((c) => (c && typeof c === 'object' && (c as { type?: string }).type === 'text' ? String((c as { text?: unknown }).text ?? '') : '')).join('\n').trim();
}

/**
 * A tool's answer as the data file keeps it: its structured content, or its text, as JSON
 * when the text is JSON.
 */
export function answerOf(res: { content?: unknown[]; structuredContent?: unknown }): { content: string; count?: number } {
  let value: unknown;
  if (res.structuredContent !== undefined && res.structuredContent !== null) value = res.structuredContent;
  else {
    const text = textOf(res.content);
    try { value = JSON.parse(text); } catch { return { content: text }; }
  }
  return { content: JSON.stringify(value, null, 2) + '\n', count: countOf(value) };
}

function countOf(v: unknown): number | undefined {
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === 'object') {
    const lists = Object.values(v as Record<string, unknown>).filter(Array.isArray);
    if (lists.length === 1) return (lists[0] as unknown[]).length;
  }
  return undefined;
}
