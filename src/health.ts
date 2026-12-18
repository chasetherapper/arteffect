import { exec, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, openSync, readdirSync, readFileSync, readSync, closeSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tildify } from './config.js';
import { deliveries, LEASE_MS, releaseFeedback } from './delivery.js';
import { cliArgv, cliCommand, installHooks, openCodePluginBin, openCodePluginCli, shellJoin, writeStatusHooks } from './hooks.js';
import { SERVER_VERSION } from './version.js';
import { livePresence, liveWaiters } from './presence.js';
import { configuredArgv, connectAgent, detectAgents, type AgentInstall } from './setup.js';
import { homeStorePath } from './workspace.js';
import { tailscaleBinary } from './tailscale.js';

/**
 * The startup health check behind `arteffect doctor` and the viewer's fix row. Each
 * problem comes with one line that fixes it (`arteffect doctor --fix <id>`), the files or
 * folders that fix touches, and the fix itself, so the viewer can show what will change,
 * run it, and check again. When everything is fine it returns nothing.
 */
export interface Issue {
  /** Stable id, e.g. "opencode:plugin"; `arteffect doctor --fix <id>` runs its fix. */
  id: string;
  /** The agent it's about (its AgentInstall id), when it's about one. */
  agent?: string;
  /** `problem` is shown in the viewer; a `note` only in `arteffect doctor`. */
  level: 'problem' | 'note';
  /** One line, e.g. "OpenCode plugin won't load". */
  title: string;
  /** More about what was found, for doctor and the fix preview. */
  detail?: string;
  /** What the fix will change, one line each. */
  changes: string[];
  /** One line that fixes it, to paste in a terminal. */
  command: string;
  /** Whether the viewer can run the fix itself (otherwise it offers the command only). */
  fixable: boolean;
  /** What to do after the fix, e.g. "Restart OpenCode to load it." */
  after?: string;
}

interface Found extends Issue {
  run?: () => Promise<void>;
}

const strip = ({ run: _run, ...i }: Found): Issue => i;
const nameOf = (a: AgentInstall) => (a.profile ? `${a.name} (${a.profile})` : a.name);
const fixCmd = (id: string) => `${cliCommand()} doctor --fix ${id}`;

// ---- builds ---------------------------------------------------------------------------

export interface BuildInfo {
  version: string;
  commit?: string;
  committedAt?: string;
  builtAt?: string;
  /** The package folder the build lives in (the checkout, for a source build). */
  root?: string;
}

/** This arteffect's build: the stamp `npm run build` leaves in dist/build-info.json. */
export function buildInfo(): BuildInfo {
  const here = dirname(fileURLToPath(import.meta.url));
  let stamp: Partial<BuildInfo> = {};
  try {
    stamp = JSON.parse(readFileSync(join(here, 'build-info.json'), 'utf8'));
  } catch {
    // Run from source, or built before stamps.
  }
  return { version: SERVER_VERSION, ...stamp, root: dirname(here) };
}

/** Runs `<cli> version --json` the way a hook would (through the shell). */
function probe(cli: string): Promise<BuildInfo | { error: string }> {
  return new Promise((resolveP) => {
    exec(`${cli} version --json`, { timeout: 20_000, env: process.env }, (err, stdout, stderr) => {
      if (err) return resolveP({ error: (stderr || err.message).trim().split('\n')[0] || 'exited with an error' });
      const out = stdout.trim();
      try {
        return resolveP(JSON.parse(out));
      } catch {
        // A build from before `version --json`: it prints the bare version.
        const script = cli.match(/(?:^|\s)"?([^"\s]*cli\.js)"?(?:\s|$)/)?.[1];
        return resolveP({ version: out.split('\n')[0], root: script ? dirname(dirname(script)) : undefined });
      }
    });
  });
}

function git(cwd: string, ...args: string[]): Promise<string | undefined> {
  return new Promise((resolveP) => execFile('git', ['-C', cwd, ...args], { timeout: 10_000 }, (err, out) => resolveP(err ? undefined : out.trim())));
}

/**
 * Why `git pull --ff-only` in this checkout can't bring it up to date, if it can't: it's on no
 * branch, on a branch other than the remote's default, or on a branch that tracks nothing.
 * Pulling there "works" but leaves the checkout where it was, so Fix would quietly do nothing.
 */
export async function pullBlocker(root: string): Promise<{ reason: string; base: string } | undefined> {
  const remoteHead = await git(root, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD');
  const base = remoteHead?.replace(/^origin\//, '') || ((await git(root, 'rev-parse', '--verify', '--quiet', 'refs/heads/main')) ? 'main' : 'the main branch');
  const branch = await git(root, 'symbolic-ref', '--quiet', '--short', 'HEAD');
  if (!branch) return { reason: `${tildify(root)} isn't on a branch`, base };
  if (base !== 'the main branch' && branch !== base) return { reason: `${tildify(root)} is on the branch ${branch}, not ${base}`, base };
  if (!(await git(root, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'))) return { reason: `${tildify(root)}'s ${branch} branch doesn't follow a remote branch`, base };
  return undefined;
}

const short = (c?: string) => (c ? c.slice(0, 7) : 'an unknown commit');
const tag = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 6);

function runShell(cmd: string): Promise<void> {
  return new Promise((resolveP, reject) =>
    exec(cmd, { timeout: 10 * 60_000, env: process.env, maxBuffer: 16 << 20 }, (err, _out, stderr) => (err ? reject(new Error((stderr || err.message).trim().split('\n').slice(-3).join(' '))) : resolveP())),
  );
}

// ---- hooks ----------------------------------------------------------------------------

function hookFile(a: AgentInstall): string {
  if (a.kind === 'claude-code') return join(a.configDir, 'settings.json');
  if (a.kind === 'opencode') return join(a.configDir, 'plugin', 'arteffect.js');
  return join(a.configDir, 'hooks.json');
}

const OURS = /(arteffect|cli\.js)"?\s+hook\s+(stop|wake)\b/;

/** The command line arteffect's hooks run for this agent, as written in its config. */
export function hookCli(a: AgentInstall): string | undefined {
  const file = hookFile(a);
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  if (a.kind === 'opencode') return openCodePluginCli(text);
  for (const h of ourHooks(text)) {
    const cmd = String(h.command ?? '');
    const at = cmd.search(/\s+hook\s+(stop|wake)\b/);
    if (at > 0) return cmd.slice(0, at);
  }
  return undefined;
}

/** arteffect's own hook entries in a JSON hook config, from either shape agents use. */
function ourHooks(json: string | object): Record<string, unknown>[] {
  let cfg: any;
  try {
    cfg = typeof json === 'string' ? JSON.parse(json) : json;
  } catch {
    return [];
  }
  const out: Record<string, unknown>[] = [];
  for (const [event, list] of Object.entries(cfg?.hooks ?? {})) {
    if (!Array.isArray(list)) continue;
    for (const g of list) {
      for (const h of Array.isArray(g?.hooks) ? g.hooks : [g]) {
        if (OURS.test(String(h?.command ?? ''))) out.push({ event, ...h });
      }
    }
  }
  return out;
}

const hookKey = (hs: Record<string, unknown>[]) => hs.map((h) => JSON.stringify(h, Object.keys(h).sort())).sort().join('\n');

/** Whether the installed hooks differ from what this arteffect's installer writes now. */
async function hooksStale(a: AgentInstall, cli: string): Promise<boolean> {
  if (a.kind === 'opencode') {
    // Keep the plugin's own session binary, so only its comment part counts here: its
    // status section has a check of its own (D52).
    const bin = openCodePluginBin(readFileSync(hookFile(a), 'utf8')) ?? null;
    return (await installHooks(a.kind, { project: process.cwd(), user: true, configDir: a.configDir, command: cli, dryRun: true, sessionBin: bin })).changed;
  }
  const r = await installHooks(a.kind, { project: process.cwd(), user: true, configDir: a.configDir, command: cli, dryRun: true });
  // Compare only arteffect's entries, so where they sit among other hooks doesn't count.
  return hookKey(ourHooks(readFileSync(hookFile(a), 'utf8'))) !== hookKey(ourHooks(r.after as object));
}

/** The latest "failed to load plugin … arteffect" line in OpenCode's newest log, if it came after the plugin was written. */
export function openCodeLoadError(pluginFile: string): string | undefined {
  const dir = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'opencode', 'log');
  let newest: { path: string; mtime: number } | undefined;
  try {
    for (const n of readdirSync(dir)) {
      if (!n.endsWith('.log')) continue;
      const path = join(dir, n);
      const mtime = statSync(path).mtimeMs;
      if (!newest || mtime > newest.mtime) newest = { path, mtime };
    }
  } catch {
    return undefined;
  }
  if (!newest) return undefined;
  let written = 0;
  try {
    written = statSync(pluginFile).mtimeMs;
  } catch {}
  if (newest.mtime < written) return undefined;
  const lines = tail(newest.path, 512 * 1024).split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!/fail\w*\s+to\s+load\s+plugin/i.test(line) || !/arteffect/i.test(line)) continue;
    const ts = line.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?/);
    // OpenCode writes UTC without a zone.
    const at = ts ? Date.parse(ts[1] ? ts[0] : ts[0] + 'Z') : newest.mtime;
    if (at < written) return undefined;
    const why = line.match(/(Plugin must[^(]*|LoadError:[^(]*)/)?.[1]?.trim();
    return why ?? line.trim().slice(0, 200);
  }
  return undefined;
}

function tail(file: string, bytes: number): string {
  const fd = openSync(file, 'r');
  try {
    const size = statSync(file).size;
    const len = Math.min(size, bytes);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, size - len);
    return buf.toString('utf8');
  } finally {
    closeSync(fd);
  }
}

// ---- the check ------------------------------------------------------------------------

export interface HealthOptions {
  agents?: AgentInstall[];
  /** Also check things only `arteffect doctor` reports: notes and whether the viewer runs. */
  notes?: boolean;
  /** The viewer to look for, for the `notes` check. */
  viewerUrl?: string;
  /** Run each hook command to check the arteffect build it calls (default true). */
  builds?: boolean;
  /** Finds the Tailscale CLI, for the `notes` check (default: tailscale.ts). */
  tailscaleBinary?: () => string | undefined;
}

async function find(o: HealthOptions = {}): Promise<Found[]> {
  const agents = o.agents ?? detectAgents();
  const out: Found[] = [];
  const connected = agents.filter((a) => a.mcp || a.hooks);
  const claudeArgv = connected.filter((a) => a.kind === 'claude-code').map(configuredArgv).find(Boolean);

  // Agent by agent: connected, hooks there and current, OpenCode's plugin loading.
  const clis = new Map<string, AgentInstall[]>();
  const userWide: { a: AgentInstall; cli: string }[] = [];
  for (const a of agents) {
    const name = nameOf(a);
    const reconnect = (argv?: string[]) => async () => {
      await connectAgent(a, { argv: argv ?? configuredArgv(a) ?? cliArgv() });
    };
    const files = [a.mcpFile, hookFile(a)].map(tildify);
    if (!a.mcp && !a.hooks) {
      // A second Claude Code profile (say `claude-p`) left out while another is connected.
      if (a.kind === 'claude-code' && a.installed && claudeArgv) {
        out.push({ id: `${a.id}:connect`, agent: a.id, level: 'problem', title: `${name} isn't connected`, detail: `Sessions started with this profile won't get arteffect's tools or your comments.`, changes: files.map((f) => `Add arteffect to ${f}`), command: fixCmd(`${a.id}:connect`), fixable: true, after: 'Restart those Claude Code sessions to load it.', run: reconnect(claudeArgv) });
      }
      continue;
    }
    if (!a.mcp || !a.hooks) {
      const missing = !a.mcp ? `arteffect's tools are missing from ${tildify(a.mcpFile)}` : `arteffect's hooks are missing, so comments won't reach ${a.name} on their own`;
      out.push({ id: `${a.id}:connect`, agent: a.id, level: 'problem', title: !a.mcp ? `${name} is missing arteffect's tools` : `${name} won't get your comments`, detail: missing, changes: [`Add arteffect to ${tildify(!a.mcp ? a.mcpFile : hookFile(a))}`], command: fixCmd(`${a.id}:connect`), fixable: true, after: restartNote(a), run: reconnect() });
      continue;
    }
    const cli = hookCli(a);
    if (!cli) continue;
    clis.set(cli, [...(clis.get(cli) ?? []), a]);
    const loadError = a.kind === 'opencode' ? openCodeLoadError(hookFile(a)) : undefined;
    const stale = await hooksStale(a, cli).catch(() => false);
    if (loadError || stale) {
      const what = a.kind === 'opencode' ? 'plugin' : 'hooks';
      out.push({
        id: `${a.id}:hooks`,
        agent: a.id,
        level: 'problem',
        title: loadError ? `${name} plugin won't load` : `${name} ${what} ${a.kind === 'opencode' ? 'is' : 'are'} out of date`,
        detail: loadError ? `OpenCode's log says: ${loadError}` : `Doesn't match what this version of arteffect installs.`,
        changes: [`Rewrite arteffect's ${what} in ${tildify(hookFile(a))}`],
        command: fixCmd(`${a.id}:hooks`),
        fixable: true,
        after: restartNote(a),
        run: async () => {
          await installHooks(a.kind, { project: process.cwd(), user: true, configDir: a.configDir, command: cli });
        },
      });
    }
    // Status hooks for the app's shells (D45): missing, or pointing at another app build.
    if (a.status === 'off' || a.status === 'outdated') {
      out.push({
        id: `${a.id}:status`,
        agent: a.id,
        level: 'problem',
        title: a.status === 'off' ? `${name} won't show its status in the app's shells` : `${name} status hooks point at another app build`,
        detail: a.status === 'off' ? `Without status hooks, the sidebar can't show when ${a.name} is working, needs you, or has finished.` : `They run an arteffect-session that isn't this app's.`,
        changes: [`${a.status === 'off' ? 'Add' : 'Rewrite'} arteffect's status hooks in ${tildify(hookFile(a))}`],
        command: fixCmd(`${a.id}:status`),
        fixable: true,
        after: restartNote(a),
        run: async () => {
          await writeStatusHooks(hookFile(a), a.kind);
        },
      });
    }
    if (o.notes && a.kind === 'claude-code') userWide.push({ a, cli });
  }
  // One note for every Claude Code profile with user-wide hooks, not one each.
  if (userWide.length) {
    const [{ a: first, cli }] = userWide;
    const env = (a: AgentInstall) => (a.configDir === join(homedir(), '.claude') ? '' : `CLAUDE_CONFIG_DIR=${shellJoin([a.configDir])} `);
    const others = userWide.slice(1).map(({ a }) => a.profile ?? basename(a.configDir));
    out.push({
      id: 'claude-code:user-wide',
      level: 'note',
      title: `Claude Code hooks are on for every session${userWide.length > 1 ? ` (${userWide.length} profiles)` : ''}`,
      detail: `Any Claude Code session on this computer can pick up comments meant for Claude Code. To keep them to one project, take them out of the user settings and install them in that repo.${others.length ? ` Repeat with CLAUDE_CONFIG_DIR set for the ${others.join(', ')}.` : ''}`,
      changes: [],
      command: `${env(first)}${cli} hooks install --agent claude-code --user --remove && cd <repo> && ${cli} hooks install --agent claude-code`,
      fixable: false,
    });
  }

  // The arteffect each distinct hook command runs: does it start, and is it current?
  const mine = buildInfo();
  for (const [cli, users] of o.builds === false ? [] : clis) {
    const who = users.map(nameOf).join(', ');
    const info = await probe(cli);
    if ('error' in info) {
      const id = `cli-${tag(cli)}`;
      out.push({ id, level: 'problem', title: `${who} can't run arteffect`, detail: `Their hooks run \`${cli}\`, which fails: ${info.error}`, changes: users.map((a) => `Point ${nameOf(a)} at ${shellJoin(cliArgv())}`), command: fixCmd(id), fixable: true, after: users.map(restartNote).find(Boolean), run: async () => {
        for (const a of users) await connectAgent(a, { argv: cliArgv() });
      } });
      continue;
    }
    if (!info.root || !existsSync(join(info.root, '.git'))) continue;
    const root = info.root;
    const head = await git(root, 'rev-parse', 'HEAD');
    const id = `build-${tag(root)}`;
    if (head && head !== info.commit) {
      const cmd = `cd ${shellJoin([root])} && npm run build`;
      out.push({ id, level: 'problem', title: `Agents run an old arteffect build`, detail: `${who} use ${tildify(root)}, built from ${info.commit ? short(info.commit) : 'an older commit'}; the checkout is at ${short(head)}.`, changes: [`Rebuild ${tildify(join(root, 'dist'))}`], command: cmd, fixable: true, run: () => runShell(cmd) });
    } else if (mine.commit && info.commit && mine.commit !== info.commit && info.committedAt && mine.committedAt && Date.parse(info.committedAt) < Date.parse(mine.committedAt)) {
      const title = `Agents run an older arteffect than this app`;
      const detail = `${who} use ${tildify(root)} at ${short(info.commit)}; this app is at ${short(mine.commit)}.`;
      const blocked = await pullBlocker(root);
      if (blocked) {
        // Pulling here can't reach the app's build, so don't offer a Fix that would quietly change nothing.
        const cmd = `cd ${shellJoin([root])} && git switch ${shellJoin([blocked.base])} && git pull --ff-only && npm install && npm run build`;
        out.push({ id, level: 'problem', title, detail: `${detail} ${blocked.reason}, so pulling can't update it. Switch it back to ${blocked.base} once the work there is done.`, changes: [], command: cmd, fixable: false });
        continue;
      }
      const cmd = `cd ${shellJoin([root])} && git pull --ff-only && npm install && npm run build`;
      const target = mine.commit;
      out.push({ id, level: 'problem', title, detail, changes: [`Pull new commits into ${tildify(root)}`, `Rebuild ${tildify(join(root, 'dist'))}`], command: cmd, fixable: true, run: async () => {
        await runShell(cmd);
        // `git merge-base --is-ancestor` prints nothing and exits 0 when it is; git() gives '' then.
        if ((await git(root, 'merge-base', '--is-ancestor', target, 'HEAD')) === undefined) {
          throw new Error(`Pulled and rebuilt, but ${tildify(root)} still doesn't have this app's commit ${short(target)}. This app may be built from a branch that isn't merged yet.`);
        }
      } });
    }
  }

  // Comments held by an agent that's gone: they'd wait out the rest of the lease.
  const stuck = await stuckLeases();
  if (stuck.ids.length) {
    const n = stuck.ids.length;
    const until = new Date(stuck.until).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    out.push({ id: 'leases', level: 'problem', title: `${n} comment${n === 1 ? ' is' : 's are'} held by an agent that's gone`, detail: `${stuck.who.join(', ')} took ${n === 1 ? 'it' : 'them'} and stopped answering. ${n === 1 ? 'It frees' : 'They free'} itself at ${until}.`, changes: [`Hand ${n === 1 ? 'it' : 'them'} to the next agent now`], command: fixCmd('leases'), fixable: true, run: () => releaseFeedback(stuck.ids) });
  }

  // Only `arteffect dev --tailscale` needs it, so a missing CLI is a note, not a problem.
  if (o.notes && !(o.tailscaleBinary ?? tailscaleBinary)()) {
    out.push({ id: 'tailscale', level: 'note', title: `Tailscale CLI not found`, detail: `Sharing the viewer on your tailnet (Settings > Sharing) needs it. Install Tailscale, or put its CLI on PATH.`, changes: [], command: 'https://tailscale.com/download', fixable: false });
  }

  if (o.notes && o.viewerUrl && !(await reachable(o.viewerUrl))) {
    out.push({ id: 'viewer', level: 'note', title: `The viewer isn't running`, detail: `Nothing answers at ${o.viewerUrl}. Open the desktop app or start it.`, changes: [], command: `${cliCommand()} dev`, fixable: false });
  }
  return out;
}

function restartNote(a: AgentInstall): string | undefined {
  return { 'claude-code': 'Restart Claude Code sessions to load it.', codex: 'Open Codex and run /hooks to trust the new hooks.', cursor: 'Restart Cursor to load it.', opencode: 'Restart OpenCode to load it.' }[a.kind];
}

/** A lease is stuck when nobody renewed it for this long and its holder isn't running. */
const QUIET_MS = 5 * 60_000;

async function stuckLeases(now = Date.now()): Promise<{ ids: string[]; until: number; who: string[] }> {
  const home = homeStorePath();
  // Reading these also clears files left by processes that died.
  const present = new Set(livePresence(home, now).map((p) => p.agent).filter(Boolean));
  const waiting = new Set(liveWaiters(home).map((w) => w.session).filter(Boolean));
  const ids: string[] = [];
  const who = new Set<string>();
  let until = 0;
  for (const [id, r] of Object.entries(await deliveries(home))) {
    if (!r.until) continue;
    const end = Date.parse(r.until);
    if (end <= now || now - (end - LEASE_MS) < QUIET_MS) continue;
    if ((r.session && waiting.has(r.session)) || present.has(r.to)) continue;
    ids.push(id);
    who.add(r.to);
    until = Math.max(until, end);
  }
  return { ids, until, who: [...who] };
}

function reachable(url: string): Promise<boolean> {
  return fetch(url, { signal: AbortSignal.timeout(1500) }).then(
    () => true,
    () => false,
  );
}

/** Everything that's wrong. Empty when all is well. */
export async function healthCheck(o: HealthOptions = {}): Promise<Issue[]> {
  return (await find(o)).map(strip);
}

export interface FixResult {
  /** The fix ran without an error. */
  ok: boolean;
  error?: string;
  /** The issue is gone when checked again. */
  fixed: boolean;
  after?: string;
  /** What's still wrong after the fix. */
  issues: Issue[];
}

/** Runs one issue's fix, then checks again. */
export async function fixIssue(id: string, o: HealthOptions = {}): Promise<FixResult> {
  const before = await find(o);
  const issue = before.find((i) => i.id === id);
  if (!issue) return { ok: true, fixed: true, issues: before.map(strip) };
  if (!issue.run) return { ok: false, error: `This one can't be fixed automatically. Run: ${issue.command}`, fixed: false, issues: before.map(strip) };
  let error: string | undefined;
  try {
    await issue.run();
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  const issues = await healthCheck({ ...o, agents: undefined });
  return { ok: !error, error, fixed: !issues.some((i) => i.id === id), after: issue.after, issues };
}
