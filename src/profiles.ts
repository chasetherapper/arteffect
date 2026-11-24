import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { agentKey } from './agent-names.js';
import { readConfig, updateConfig, type Config } from './config.js';

/**
 * Agent profiles: one agent signed in to different accounts on one computer. Claude Code
 * keeps each profile in its own config folder (CLAUDE_CONFIG_DIR, e.g. ~/.claude-acme), and
 * Codex in its own home folder (CODEX_HOME). A session's profile is the folder its process
 * was started with, and every hook and MCP server it runs inherits that variable, so
 * arteffect can tell which profile a session runs under and start or resume it on the same one.
 *
 * Agents with no profile variable here (OpenCode, Cursor) have one profile as far as
 * arteffect knows.
 */

/** Per agent key, the environment variable that picks the profile. */
export const PROFILE_ENV: Record<string, string> = {
  'claude-code': 'CLAUDE_CONFIG_DIR',
  codex: 'CODEX_HOME',
};

/** Per agent key, the profile folder used when the variable isn't set. */
export function defaultProfile(agent: string, home = homedir()): string | undefined {
  const k = agentKey(agent) ?? agent;
  if (k === 'claude-code') return join(home, '.claude');
  if (k === 'codex') return join(home, '.codex');
  return undefined;
}

/**
 * The profile folder a session of `agent` runs under, from its environment: the variable
 * when set, else the agent's default folder. Undefined for agents without profiles.
 */
export function profileOf(agent: string | undefined, env: NodeJS.ProcessEnv = process.env, home = homedir()): string | undefined {
  const k = agentKey(agent) ?? agent;
  if (!k) return undefined;
  const v = PROFILE_ENV[k] && env[PROFILE_ENV[k]]?.trim();
  if (v) return resolve(v.startsWith('~/') ? join(home, v.slice(2)) : v);
  return defaultProfile(k, home);
}

/** Whether `dir` is `agent`'s default profile. */
export function isDefaultProfile(agent: string, dir: string, home = homedir()): boolean {
  const d = defaultProfile(agent, home);
  return !!d && resolve(d) === resolve(dir);
}

/**
 * The variables that start `agent` on `profile`: nothing for agents without profiles, or for
 * the default profile when this process doesn't set the variable (so commands stay short).
 */
export function profileEnv(agent: string, profile: string | undefined, env: NodeJS.ProcessEnv = process.env, home = homedir()): Record<string, string> {
  const k = agentKey(agent) ?? agent;
  const name = PROFILE_ENV[k];
  if (!name || !profile) return {};
  if (isDefaultProfile(k, profile, home) && !env[name]) return {};
  return { [name]: profile };
}

/**
 * A short name for a profile folder, for people: "acme" for ~/.claude-acme or ~/.codex-acme,
 * undefined for the agent's default folder. Other folders go by their folder name.
 */
export function profileLabel(agent: string, dir: string | undefined, home = homedir()): string | undefined {
  if (!dir || isDefaultProfile(agent, dir, home)) return undefined;
  const b = basename(dir);
  return b.replace(/^\.(claude|codex)[-_.]?/, '') || b;
}

/** Codex home folders on this computer: ~/.codex, $CODEX_HOME, and any ~/.codex-<name>. */
export function codexProfileDirs(home = homedir(), env: NodeJS.ProcessEnv = process.env): string[] {
  const dirs = new Set<string>([join(home, '.codex')]);
  if (env.CODEX_HOME) dirs.add(resolve(env.CODEX_HOME));
  try {
    for (const e of readdirSync(home)) {
      if (!/^\.codex[-_.]./.test(e)) continue;
      const d = join(home, e);
      try {
        if (statSync(d).isDirectory() && ['config.toml', 'auth.json', 'sessions'].some((f) => existsSync(join(d, f)))) dirs.add(d);
      } catch {}
    }
  } catch {}
  return [...dirs];
}

/** Every profile folder per agent that has profiles, for pickers. */
export function profileChoices(home = homedir(), env: NodeJS.ProcessEnv = process.env): Record<string, { dir: string; name: string }[]> {
  const of = (agent: string, dirs: string[]) => dirs.map((dir) => ({ dir, name: profileLabel(agent, dir, home) ?? 'default' }));
  return { 'claude-code': of('claude-code', claudeProfileDirs(home, env)), codex: of('codex', codexProfileDirs(home, env)) };
}

/** Claude Code config folders on this computer: ~/.claude, $CLAUDE_CONFIG_DIR, and any ~/.claude-<name> profile. */
export function claudeProfileDirs(home = homedir(), env: NodeJS.ProcessEnv = process.env): string[] {
  const dirs = new Set<string>();
  dirs.add(join(home, '.claude'));
  if (env.CLAUDE_CONFIG_DIR) dirs.add(resolve(env.CLAUDE_CONFIG_DIR));
  try {
    for (const e of readdirSync(home)) {
      if (!/^\.claude[-_.]./.test(e) || e === '.claude.json' || e.endsWith('.json') || e.endsWith('.backup')) continue;
      const d = join(home, e);
      try {
        if (statSync(d).isDirectory() && ['settings.json', '.claude.json', 'projects'].some((f) => existsSync(join(d, f)))) dirs.add(d);
      } catch {}
    }
  } catch {}
  return [...dirs];
}

// ---- folder rules ---------------------------------------------------------------------

/**
 * A folder rule: which profile each agent uses for work in `folder` and everything under it
 * (so a rule on ~/Clients/acme covers every repo cloned there later). The most specific
 * folder wins. Config: `profiles: [{ "folder": "~/Clients/acme", "claude-code": "~/.claude-acme", "codex": "~/.codex-acme" }]`.
 */
export interface ProfileRule {
  /** Absolute folder path. */
  folder: string;
  /** Per agent key, the absolute profile folder. */
  agents: Record<string, string>;
}

/** What happens when a session on another profile works in a folder with a rule. "hold" (default): it gets no comments there. */
export type MismatchMode = 'warn' | 'hold';

const expand = (p: string, home = homedir()) => resolve(p === '~' ? home : p.startsWith('~/') ? join(home, p.slice(2)) : p);
const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};
const under = (path: string, folder: string) => path === folder || path.startsWith(folder.endsWith('/') ? folder : folder + '/');

/** The folder rules from the config file (or `cfg`), malformed entries left out. */
export function readProfileRules(cfg: Config = readConfig()): ProfileRule[] {
  const out: ProfileRule[] = [];
  if (!Array.isArray(cfg.profiles)) return out;
  for (const r of cfg.profiles as unknown[]) {
    if (!r || typeof r !== 'object') continue;
    const { folder, ...rest } = r as Record<string, unknown>;
    if (typeof folder !== 'string' || !folder.trim()) continue;
    const agents: Record<string, string> = {};
    for (const [k, v] of Object.entries(rest)) if (PROFILE_ENV[k] && typeof v === 'string' && v.trim()) agents[k] = expand(v.trim());
    out.push({ folder: expand(folder.trim()), agents });
  }
  return out;
}

export function mismatchMode(cfg: Config = readConfig()): MismatchMode {
  return cfg.profileMismatch === 'warn' ? 'warn' : 'hold';
}

/** The rule for `folder` (the most specific one that contains it) that names a profile for `agent`, if any. */
export function ruleFor(agent: string, folder: string | undefined, rules: ProfileRule[] = readProfileRules()): ProfileRule | undefined {
  const k = agentKey(agent) ?? agent;
  if (!folder || !PROFILE_ENV[k]) return undefined;
  const paths = [...new Set([resolve(folder), real(folder)])];
  let best: ProfileRule | undefined;
  for (const r of rules) {
    if (!r.agents[k]) continue;
    const fs = [r.folder, real(r.folder)];
    if (paths.some((p) => fs.some((f) => under(p, f))) && (!best || r.folder.length > best.folder.length)) best = r;
  }
  return best;
}

/** The profile `agent` should use in `folder`, by the rules; undefined when no rule says. */
export function expectedProfile(agent: string, folder: string | undefined, rules?: ProfileRule[]): string | undefined {
  const k = agentKey(agent) ?? agent;
  return ruleFor(k, folder, rules)?.agents[k];
}

/** A session on another profile than its folder's rule asks for. */
export interface ProfileMismatch {
  agent: string;
  folder: string;
  /** The rule's folder. */
  rule: string;
  expected: string;
  actual: string;
}

/** Whether a session of `agent` on `profile` in `folder` is on the wrong profile, and how. */
export function profileMismatch(agent: string, profile: string | undefined, folder: string | undefined, rules?: ProfileRule[]): ProfileMismatch | undefined {
  const k = agentKey(agent) ?? agent;
  const r = ruleFor(k, folder, rules);
  if (!r || !profile || !folder) return undefined;
  const expected = r.agents[k];
  if (resolve(expected) === resolve(profile) || real(expected) === real(profile)) return undefined;
  return { agent: k, folder, rule: r.folder, expected, actual: profile };
}

/** Whether such a session should be kept from comments there: on the wrong profile, and the person chose to hold. */
export function heldForProfile(agent: string | undefined, profile: string | undefined, folder: string | undefined, cfg?: Config): boolean {
  if (!agent || !profile || !folder) return false;
  const c = cfg ?? readConfig();
  return mismatchMode(c) === 'hold' && !!profileMismatch(agent, profile, folder, readProfileRules(c));
}

/**
 * Sets (or with no `profile`, removes) the profile `agent` uses in `folder`. A rule left
 * with no agents is dropped. Paths are stored as given, so ~ stays readable in the file.
 */
export function setProfileRule(folder: string, agent: string, profile: string | undefined): ProfileRule[] {
  const k = agentKey(agent) ?? agent;
  if (!PROFILE_ENV[k]) throw new Error(`${agent} has no profiles arteffect can pick`);
  const cfg = readConfig();
  const list = (Array.isArray(cfg.profiles) ? cfg.profiles : []).filter((r): r is Record<string, string> => !!r && typeof r === 'object' && typeof (r as Record<string, unknown>).folder === 'string');
  const want = expand(folder);
  let i = list.findIndex((r) => expand(r.folder) === want);
  if (i < 0 && profile) list.push({ folder }), (i = list.length - 1);
  if (i >= 0) {
    const r = { ...list[i] };
    if (profile) r[k] = profile;
    else delete r[k];
    if (Object.keys(r).some((x) => x !== 'folder')) list[i] = r;
    else list.splice(i, 1);
  }
  updateConfig({ profiles: list.length ? list : undefined });
  return readProfileRules();
}

/** "~/x" for paths in the home folder, for showing to people. */
export function tildePath(p: string, home = homedir()): string {
  return p === home ? '~' : p.startsWith(home + '/') ? '~' + p.slice(home.length) : p;
}
