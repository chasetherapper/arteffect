import { execFile } from 'node:child_process';
import { basename } from 'node:path';
import { readConfig, updateConfig } from './config.js';

/**
 * Per-agent defaults the person picks in Settings: which model, and how hard it thinks.
 * They go on the command line whenever arteffect starts an agent for the person (a comment
 * wake, Reconnect), as that agent's own flags, so the agent's config stays the source of
 * truth for everything else. Leaving a field unset keeps the agent's own default.
 *
 * Stored in the config file as `agents: { opencode: { model, effort } }`. Only agents in
 * AGENT_FLAGS can take them; adding Claude Code or Codex later means adding an entry there.
 */
export interface AgentDefaults {
  /** The agent's model id, e.g. "anthropic/claude-sonnet-4-5" for OpenCode (provider/model). */
  model?: string;
  /** Reasoning effort, in the agent's own words (OpenCode calls it a variant: "high", "max"). */
  effort?: string;
}

/** A model the agent can use, with the efforts it offers. */
export interface AgentModel {
  id: string;
  name: string;
  provider: string;
  efforts: string[];
}

interface FlagStyle {
  /** The agent's program names, as the first word of a command. */
  programs: RegExp;
  /** The flags for `d` on this command, or [] where the command takes none. */
  flags(argv: string[], d: AgentDefaults): string[];
  /** Where in argv the flags go. */
  at(argv: string[]): number;
  /** Flags that mean the command already picks its own (a hand-written command wins). */
  own: { model: string[]; effort: string[] };
}

/**
 * OpenCode: `-m provider/model` works for the TUI (`opencode -s <id>`) and `opencode run`;
 * `--variant <effort>` only for `opencode run`. The TUI remembers the effort last picked for
 * each model, so a window opened by Reconnect keeps that.
 */
const OPENCODE: FlagStyle = {
  programs: /^\.?opencode$/,
  at: (argv) => (argv[1] === 'run' ? 2 : 1),
  flags: (argv, d) => [...(d.model ? ['-m', d.model] : []), ...(d.effort && argv[1] === 'run' ? ['--variant', d.effort] : [])],
  own: { model: ['-m', '--model'], effort: ['--variant'] },
};

export const AGENT_FLAGS: Record<string, FlagStyle> = { opencode: OPENCODE };

/** Agents whose model and effort can be set, for Settings. */
export const DEFAULTS_AGENTS = Object.keys(AGENT_FLAGS);

/** provider/model ids: letters, digits and . _ : @ + / -, never starting with a dash. */
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:@+/-]{0,199}$/;
const EFFORT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

export function validModel(v: unknown): v is string {
  return typeof v === 'string' && MODEL_RE.test(v) && v.includes('/');
}
export function validEffort(v: unknown): v is string {
  return typeof v === 'string' && EFFORT_RE.test(v);
}

/** The defaults in the config file, dropping anything malformed. */
export function readAgentDefaults(): Record<string, AgentDefaults> {
  const raw: unknown = readConfig().agents;
  const out: Record<string, AgentDefaults> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [agent, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!AGENT_FLAGS[agent] || !v || typeof v !== 'object') continue;
    const d: AgentDefaults = {};
    const { model, effort } = v as Record<string, unknown>;
    if (validModel(model)) d.model = model;
    if (validEffort(effort)) d.effort = effort;
    if (d.model || d.effort) out[agent] = d;
  }
  return out;
}

/** Sets one agent's defaults. null or '' clears a field; undefined leaves it. */
export function setAgentDefaults(agent: string, patch: { model?: string | null; effort?: string | null }): Record<string, AgentDefaults> {
  if (!AGENT_FLAGS[agent]) throw new Error(`Can't set a model for ${agent}`);
  if (patch.model && !validModel(patch.model)) throw new Error('Model must look like provider/model');
  if (patch.effort && !validEffort(patch.effort)) throw new Error('Not an effort level');
  const all = readAgentDefaults();
  const cur: AgentDefaults = { ...all[agent] };
  for (const k of ['model', 'effort'] as const) {
    const v = patch[k];
    if (v === undefined) continue;
    if (v) cur[k] = v;
    else delete cur[k];
  }
  if (cur.model || cur.effort) all[agent] = cur;
  else delete all[agent];
  updateConfig({ agents: Object.keys(all).length ? all : undefined });
  return all;
}

/**
 * `argv` with the agent's default model and effort added as its own flags. Commands that
 * aren't the agent's own program (a wrapper script) and flags the command already sets are
 * left alone.
 */
export function withAgentDefaults(agent: string, argv: string[], all: Record<string, AgentDefaults> = readAgentDefaults()): string[] {
  const style = AGENT_FLAGS[agent];
  const d = all[agent];
  if (!style || !d || !argv.length || !style.programs.test(basename(argv[0]))) return argv;
  const has = (names: string[]) => argv.some((a) => names.includes(a) || names.some((n) => n.startsWith('--') && a.startsWith(n + '=')));
  const use: AgentDefaults = { ...(d.model && !has(style.own.model) ? { model: d.model } : {}), ...(d.effort && !has(style.own.effort) ? { effort: d.effort } : {}) };
  const flags = style.flags(argv, use);
  if (!flags.length) return argv;
  const at = style.at(argv);
  return [...argv.slice(0, at), ...flags, ...argv.slice(at)];
}

/**
 * Parses `opencode models --verbose`: each model is its `provider/model` line followed by a
 * JSON object whose closing brace sits alone at the start of a line.
 */
export function parseOpenCodeModels(out: string): AgentModel[] {
  const models: AgentModel[] = [];
  const lines = out.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const id = lines[i].trim();
    if (!validModel(id) || lines[i + 1]?.trim() !== '{') continue;
    let j = i + 1;
    while (j < lines.length && lines[j] !== '}') j++;
    let info: { name?: unknown; providerID?: unknown; variants?: unknown } = {};
    try {
      info = JSON.parse(lines.slice(i + 1, j + 1).join('\n'));
    } catch {}
    const efforts = info.variants && typeof info.variants === 'object' ? Object.keys(info.variants).filter(validEffort) : [];
    models.push({ id, name: typeof info.name === 'string' ? info.name : id.slice(id.indexOf('/') + 1), provider: typeof info.providerID === 'string' ? info.providerID : id.slice(0, id.indexOf('/')), efforts });
    i = j;
  }
  return models;
}

type Exec = (cmd: string, args: string[]) => Promise<string>;
const run: Exec = (cmd, args) =>
  new Promise((resolve, reject) =>
    execFile(cmd, args, { timeout: 30_000, maxBuffer: 32 * 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout))),
  );

const cache = new Map<string, { at: number; models: AgentModel[] }>();
const CACHE_MS = 10 * 60_000;

/**
 * The models the agent can use now (its signed-in providers), asked of the agent itself.
 * [] when the agent isn't installed or won't say; Settings then takes a typed id.
 */
export async function agentModels(agent: string, exec: Exec = run, now = Date.now()): Promise<AgentModel[]> {
  if (agent !== 'opencode') return [];
  const hit = cache.get(agent);
  if (hit && now - hit.at < CACHE_MS) return hit.models;
  let models: AgentModel[] = [];
  try {
    // --pure: don't load plugins (ours polls for comments) just to list models.
    models = parseOpenCodeModels(await exec('opencode', ['models', '--verbose', '--pure']));
  } catch {
    try {
      models = parseOpenCodeModels(await exec('opencode', ['models', '--verbose']));
    } catch {}
  }
  if (models.length) cache.set(agent, { at: now, models });
  return models;
}
