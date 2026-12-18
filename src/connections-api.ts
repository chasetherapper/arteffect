// What the viewer's Settings › Connections reads and sends, kept out of server.ts.

import { alreadyAdded, foundInAgents, guessName, listServers, parseTarget, saveServer, secretStore, SERVER_NAME, serverNamed, type ServerEntry } from './connections.js';
import type { ConnectionPool, ServerStatus, ToolInfo } from './mcp-client.js';
import type { Manifest } from './manifest.js';
import { liveSources } from './dashboards.js';

export interface ServerRow {
  name: string;
  url?: string;
  command?: string;
  args?: string[];
  from?: string;
  off: boolean;
  remote: boolean;
  status: ServerStatus;
}

const row = (pool: ConnectionPool, s: ServerEntry): ServerRow => ({
  name: s.name,
  ...(s.url ? { url: s.url } : { command: s.command, args: s.args ?? [] }),
  ...(s.from ? { from: s.from } : {}),
  off: !!s.off,
  remote: !!s.url,
  status: pool.statusOf(s.name),
});

export function connectionsState(pool: ConnectionPool) {
  const servers = listServers();
  return { servers: servers.map((s) => row(pool, s)), found: foundInAgents().filter((f) => !alreadyAdded(f, servers)).length };
}

/** One server for its page in Settings: connects to list its tools, and the dashboards that read from it. */
export async function connectionDetail(pool: ConnectionPool, name: string, dashboards: () => Promise<{ id: string; name: string; manifest: Manifest }[]>) {
  const s = serverNamed(name);
  if (!s) throw new Error(`No server named "${name}"`);
  const checked = s.off ? { status: { state: 'off' as const } } : await pool.check(s.name);
  const secrets = secretStore().get(s.name);
  const used = (await dashboards())
    .map((d) => ({ id: d.id, name: d.name, sources: liveSources(d.manifest).filter((x) => x.server.toLowerCase() === s.name.toLowerCase()) }))
    .filter((d) => d.sources.length)
    .map((d) => ({ id: d.id, name: d.name, every: d.sources.map((x) => x.every!).sort()[0], tools: [...new Set(d.sources.map((x) => x.tool))] }));
  const tools: (ToolInfo & { usedBy: number })[] | undefined = checked.tools?.map((t) => ({ ...t, usedBy: used.filter((u) => u.tools.includes(t.name)).length }));
  return {
    ...row(pool, s),
    status: checked.status,
    signedIn: !!secrets.tokens,
    env: Object.keys(secrets.env ?? {}),
    headers: Object.keys(secrets.headers ?? {}),
    ...(tools ? { tools } : {}),
    dashboards: used,
  };
}

export function foundState() {
  const servers = listServers();
  return {
    found: foundInAgents().map((f) => ({ name: f.name, from: f.from, ...(f.url ? { url: f.url } : { command: f.command, args: f.args ?? [] }), added: alreadyAdded(f, servers) })),
  };
}

/**
 * Add server: servers picked from the agents' settings (`import`, by name), and/or one typed
 * as a URL or command line (`line`, with an optional `name`). Returns the names added.
 */
export function addConnection(body: Record<string, unknown>): string[] {
  const added: string[] = [];
  if (Array.isArray(body.import) && body.import.length) {
    const found = foundInAgents();
    for (const n of body.import) {
      const f = found.find((x) => x.name === n);
      if (!f || alreadyAdded(f)) continue;
      const { env, headers, ...entry } = f;
      added.push(saveServer(entry, { env, headers }).name);
    }
  }
  if (typeof body.line === 'string' && body.line.trim()) {
    const target = parseTarget(body.line);
    let name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : guessName(target);
    if (!SERVER_NAME.test(name)) throw new Error('Name it with letters, numbers, spaces, dots, dashes or underscores');
    if (typeof body.name !== 'string' || !body.name.trim()) {
      const base = name;
      for (let i = 2; serverNamed(name); i++) name = `${base}-${i}`;
    } else if (serverNamed(name)) throw new Error(`There's already a server named "${name}"`);
    added.push(saveServer({ name, ...target }).name);
  }
  if (!added.length) throw new Error('Pick a server or type a URL or command');
  return added;
}

/** The page the browser lands on after a server's sign-in. */
export function signInDone(server: string | undefined, error?: string): string {
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const msg = error ? `<h1>Couldn't sign in</h1><p>${esc(error)}</p>` : `<h1>Signed in to ${esc(server ?? 'the server')}</h1><p>You can close this tab and go back to arteffect.</p>`;
  return `<!doctype html><meta charset="utf-8"><title>arteffect</title><style>body{font:15px/1.5 -apple-system,system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;color:#1f1f1e;background:#edf0f4}main{background:#fff;padding:28px 32px;border-radius:14px;box-shadow:0 8px 24px rgb(0 0 0/12%);max-width:420px}h1{font-size:18px;margin:0 0 6px}p{margin:0;color:#5e6772}</style><main>${msg}</main>`;
}
