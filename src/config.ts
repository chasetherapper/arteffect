import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/**
 * Machine-wide settings, at a fixed path so every process finds them without environment
 * variables: hooks run by Codex's background daemon, the desktop app opened from Finder,
 * and MCP servers started by any agent.
 */
export interface Config {
  /** Where exhibits that aren't in a repo live. Default ~/.arteffect. */
  home?: string;
  /** Folders that hold the person's repos, for grouping the library by repo. */
  scanRoots?: string[];
  /** When first-run setup finished (ISO time). Unset: the viewer shows onboarding. */
  onboarded?: string;
  /**
   * Where new exhibits go when an agent doesn't say. "repo" (the default): the exhibits/
   * folder of the git repo the agent works in, or home outside a repo. "home": always home.
   */
  defaultStore?: 'repo' | 'home';
  /** `arteffect watch`: resume a stopped agent session when someone comments. Off unless enabled. See watch.ts. */
  watch?: { enabled?: boolean; resume?: Record<string, string[]>; graceMs?: number; exhibits?: Record<string, boolean>; visible?: boolean };
  /**
   * The viewer's Reconnect button: per agent, the command that resumes a session interactively
   * (argv, placeholders {session} {prompt}), and the terminal to open it in. See reconnect.ts.
   */
  /**
   * Also write comments to exhibits/.comments/ so they travel with the branch. Default: on in
   * cloud agent sessions, GitHub Actions and Codespaces, off elsewhere. See workspace.ts.
   */
  commentsOnBranch?: boolean;
  reconnect?: { resume?: Record<string, string[]>; fresh?: Record<string, string[]>; terminal?: string | string[] };
  /** Per agent, the model and effort arteffect starts it with (wakes, Reconnect). See agent-defaults.ts. */
  agents?: Record<string, { model?: string; effort?: string }>;
  /**
   * Sharing the viewer on the tailnet (Settings > Sharing, or `arteffect dev --tailscale`):
   * whether it starts on, the port of the viewer that turned it on (only that viewer starts
   * shared, so a second viewer on another port never takes the share over; 4400 when
   * missing), and tailnet logins let in besides this computer's own. See tailscale.ts.
   */
  tailscale?: { enabled?: boolean; port?: number; allow?: string[] };
  /**
   * Which agent profile (account) to use per folder: [{ folder, "claude-code": dir, codex: dir }].
   * The most specific folder wins. See profiles.ts.
   */
  profiles?: Record<string, string>[];
  /** A session on another profile than its folder's rule: "hold" (default) keeps comments from it, "warn" only warns. */
  profileMismatch?: 'warn' | 'hold';
  /** Experimental features turned on, by id. See experiments.ts. */
  experiments?: Record<string, boolean>;
  /** Who takes comments ("comment-agent", the default, or "any") and which agent the comment agent runs. See comment-agent.ts. */
  comments?: { taker?: 'comment-agent' | 'any'; agent?: string };
  /** Per project (repo path): its colour and icon, switcher visibility, dev server and comments-on-branch. See projects.ts. */
  projects?: Record<string, unknown>;
  /** MCP servers live dashboards read from, which tools each dashboard may call, and its timer. See connections.ts. */
  connections?: import('./connections.js').ConnectionsConfig;
}

/** `$ARTEFFECT_CONFIG`, else `$XDG_CONFIG_HOME/arteffect/config.json` (~/.config by default). */
export function configPath(): string {
  if (process.env.ARTEFFECT_CONFIG) return resolve(process.env.ARTEFFECT_CONFIG);
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(base, 'arteffect', 'config.json');
}

/** `~/x` to an absolute path; other paths resolved against the current directory. */
export function expandHome(p: string): string {
  if (p === '~') return homedir();
  if (p.startsWith('~/')) return join(homedir(), p.slice(2));
  return resolve(p);
}

/** `/Users/me/x` as `~/x`, for showing paths to people. */
export function tildify(p: string): string {
  const h = homedir();
  return p === h ? '~' : p.startsWith(h + '/') ? '~' + p.slice(h.length) : p;
}

export function readConfig(): Config {
  try {
    const v = JSON.parse(readFileSync(configPath(), 'utf8'));
    if (!v || typeof v !== 'object') return {};
    const out: Config = {};
    if (typeof v.home === 'string' && v.home.trim()) out.home = v.home.trim();
    if (Array.isArray(v.scanRoots)) out.scanRoots = v.scanRoots.filter((r: unknown): r is string => typeof r === 'string' && !!r.trim());
    if (typeof v.onboarded === 'string') out.onboarded = v.onboarded;
    if (v.defaultStore === 'repo' || v.defaultStore === 'home') out.defaultStore = v.defaultStore;
    else delete v.defaultStore;
    return { ...v, ...out };
  } catch {
    return {};
  }
}

/** Merges `patch` into the config file (keys set to undefined are removed) and returns the result. */
export function updateConfig(patch: Partial<Config>): Config {
  const next: Record<string, unknown> = { ...readConfig() };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  const file = configPath();
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n');
  renameSync(tmp, file);
  return next as Config;
}
