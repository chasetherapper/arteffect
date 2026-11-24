import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { agentKey } from './agent-names.js';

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
