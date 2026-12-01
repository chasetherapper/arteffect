import { execFile, execFileSync } from 'node:child_process';
import { basename } from 'node:path';
import { readConfig, updateConfig } from './config.js';

/**
 * Per-agent defaults the person picks in Settings: which model, and how hard it thinks.
 * They go on the command line whenever arteffect starts an agent for the person (a comment
 * wake, Reconnect), as that agent's own flags, so the agent's config stays the source of
 * truth for everything else. Leaving a field unset keeps the agent's own default.
 *
 * Stored in the config file as `agents: { opencode: { model, effort } }`. Only agents in
 * AGENT_FLAGS can take them. Cursor isn't there: arteffect never starts a Cursor session
 * (its hooks hand comments to the one already open), so Cursor keeps its own pick.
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
  /** The flags for `d` on this command, or [] where the command takes none. `major`: the agent's major version. */
  flags(argv: string[], d: AgentDefaults, major: number | undefined): string[];
  /** Where in argv the flags go. */
  at(argv: string[]): number;
  /** Flags that mean the command already picks its own (a hand-written command wins). */
  own: { model: string[]; effort: string[] };
  /** The installed version's major number, when it changes the flags. */
  major?: () => number | undefined;
}

/**
 * OpenCode 2 takes the effort on the model, `-m provider/model#variant`, and only on
 * `opencode run` (its TUI has no model flag), so an effort needs a model. OpenCode 1: `-m provider/model` on both, and
 * `--variant <effort>` only on `opencode run` (its TUI remembers the last pick per model).
 */
const OPENCODE: FlagStyle = {
  programs: /^\.?opencode$/,
  at: (argv) => (argv[1] === 'run' ? 2 : 1),
  flags: (argv, d, major) => {
    // OpenCode 2's TUI takes no model flag at all; only `run` does.
    if ((major ?? 1) >= 2) return d.model && argv[1] === 'run' ? ['-m', d.effort ? `${d.model}#${d.effort}` : d.model] : [];
    return [...(d.model ? ['-m', d.model] : []), ...(d.effort && argv[1] === 'run' ? ['--variant', d.effort] : [])];
  },
  own: { model: ['-m', '--model'], effort: ['--variant'] },
  major: () => openCodeMajor(),
};

let ocMajor: { v: number | undefined; at: number } | undefined;
/** The installed OpenCode's major version ("opencode v2.3.2", "1.19.6"), cached for 10 minutes. */
export function openCodeMajor(exec: (cmd: string, args: string[]) => string = (c, a) => execFileSync(c, a, { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] }), now = Date.now()): number | undefined {
  if (ocMajor && now - ocMajor.at < CACHE_MS) return ocMajor.v;
  let v: number | undefined;
  try {
    const m = exec('opencode', ['--version']).match(/(\d+)\.\d+\.\d+/);
    if (m) v = Number(m[1]);
  } catch {}
  ocMajor = { v, at: now };
  return v;
}

/** Claude Code: `--model <alias or full name>` and `--effort <level>`, on every command. */
const CLAUDE: FlagStyle = {
  programs: /^claude(-[\w-]+)?$/,
  at: () => 1,
  flags: (_argv, d) => [...(d.model ? ['--model', d.model] : []), ...(d.effort ? ['--effort', d.effort] : [])],
  own: { model: ['--model'], effort: ['--effort'] },
};

/**
 * Codex: `-m <model>` and the effort as a config override, `-c model_reasoning_effort="high"`,
 * after the subcommands (`codex exec resume <id>` takes them before the id).
 */
const CODEX: FlagStyle = {
  programs: /^codex$/,
  at: (argv) => {
    let i = 1;
    while (i < argv.length && ['exec', 'e', 'resume'].includes(argv[i])) i++;
    return i;
  },
  flags: (_argv, d) => [...(d.model ? ['-m', d.model] : []), ...(d.effort ? ['-c', `model_reasoning_effort="${d.effort}"`] : [])],
  own: { model: ['-m', '--model'], effort: [] },
};

export const AGENT_FLAGS: Record<string, FlagStyle> = { 'claude-code': CLAUDE, codex: CODEX, opencode: OPENCODE };

/** Agents whose model and effort can be set, for Settings. */
export const DEFAULTS_AGENTS = Object.keys(AGENT_FLAGS);

/** Model ids: letters, digits and . _ : @ + / [ ] -, never starting with a dash. */
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:@+/[\]-]{0,199}$/;
const CACHE_MS = 10 * 60_000;
const EFFORT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

/** A model id `agent` could take; OpenCode's are provider/model. */
export function validModel(v: unknown, agent = 'opencode'): v is string {
  return typeof v === 'string' && MODEL_RE.test(v) && (agent !== 'opencode' || v.includes('/'));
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
    if (validModel(model, agent)) d.model = model;
    if (validEffort(effort)) d.effort = effort;
    if (d.model || d.effort) out[agent] = d;
  }
  return out;
}

/** Sets one agent's defaults. null or '' clears a field; undefined leaves it. */
export function setAgentDefaults(agent: string, patch: { model?: string | null; effort?: string | null }): Record<string, AgentDefaults> {
  if (!AGENT_FLAGS[agent]) throw new Error(`Can't set a model for ${agent}`);
  if (patch.model && !validModel(patch.model, agent)) throw new Error(agent === 'opencode' ? 'Model must look like provider/model' : 'Not a model name');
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
export function withAgentDefaults(agent: string, argv: string[], all: Record<string, AgentDefaults> = readAgentDefaults(), major?: number): string[] {
  const style = AGENT_FLAGS[agent];
  const d = all[agent];
  if (!style || !d || !argv.length || !style.programs.test(basename(argv[0]))) return argv;
  const has = (names: string[]) => argv.some((a) => names.includes(a) || names.some((n) => n.startsWith('--') && a.startsWith(n + '=')));
  const use: AgentDefaults = { ...(d.model && !has(style.own.model) ? { model: d.model } : {}), ...(d.effort && !has(style.own.effort) ? { effort: d.effort } : {}) };
  // OpenCode 2 carries the effort on -m, so a command that sets its own model keeps its own effort too.
  if (has(style.own.model)) delete use.effort;
  const flags = style.flags(argv, use, major ?? style.major?.());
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

/** `opencode models` on OpenCode 2: one provider/model id per line, efforts unknown. */
export function parseModelIds(out: string): AgentModel[] {
  return out
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => validModel(l))
    .map((id) => ({ id, name: id.slice(id.indexOf('/') + 1), provider: id.slice(0, id.indexOf('/')), efforts: [] }));
}

type Exec = (cmd: string, args: string[]) => Promise<string>;
const run: Exec = (cmd, args) =>
  new Promise((resolve, reject) =>
    execFile(cmd, args, { timeout: 30_000, maxBuffer: 32 * 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout))),
  );

const cache = new Map<string, { at: number; models: AgentModel[] }>();

/**
 * The models the agent can use now (its signed-in providers), asked of the agent itself.
 * [] when the agent isn't installed or won't say; Settings then takes a typed id.
 */
/** Claude Code has no command that lists models: its aliases, which follow the latest of each. */
const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
export const CLAUDE_MODELS: AgentModel[] = [
  { id: 'fable', name: 'Fable (latest)', provider: 'anthropic', efforts: CLAUDE_EFFORTS },
  { id: 'opus', name: 'Opus (latest)', provider: 'anthropic', efforts: CLAUDE_EFFORTS },
  { id: 'sonnet', name: 'Sonnet (latest)', provider: 'anthropic', efforts: CLAUDE_EFFORTS },
  { id: 'haiku', name: 'Haiku (latest)', provider: 'anthropic', efforts: CLAUDE_EFFORTS },
];

/** `codex debug models`: the catalog as JSON; models it shows in its own picker, with their efforts. */
export function parseCodexModels(out: string): AgentModel[] {
  let d: unknown;
  try {
    d = JSON.parse(out);
  } catch {
    return [];
  }
  const list = d && typeof d === 'object' && Array.isArray((d as { models?: unknown }).models) ? (d as { models: unknown[] }).models : [];
  const models: AgentModel[] = [];
  for (const m of list as Record<string, unknown>[]) {
    if (!m || typeof m !== 'object' || !validModel(m.slug, 'codex') || (m.visibility && m.visibility !== 'list')) continue;
    const levels = Array.isArray(m.supported_reasoning_levels) ? (m.supported_reasoning_levels as { effort?: unknown }[]) : [];
    models.push({ id: m.slug, name: typeof m.display_name === 'string' ? m.display_name : m.slug, provider: 'openai', efforts: levels.map((l) => l?.effort).filter(validEffort) });
  }
  return models;
}

export async function agentModels(agent: string, exec: Exec = run, now = Date.now()): Promise<AgentModel[]> {
  if (agent === 'claude-code') return CLAUDE_MODELS;
  if (agent !== 'opencode' && agent !== 'codex') return [];
  const hit = cache.get(agent);
  if (hit && now - hit.at < CACHE_MS) return hit.models;
  // OpenCode 1 lists efforts with --verbose (--pure: don't load plugins, ours polls for
  // comments, just to list models). OpenCode 2 refuses both flags and lists bare ids.
  const tries: [string, string[], (out: string) => AgentModel[]][] =
    agent === 'codex'
      ? [['codex', ['debug', 'models'], parseCodexModels]]
      : [
          ['opencode', ['models', '--verbose', '--pure'], parseOpenCodeModels],
          ['opencode', ['models', '--verbose'], parseOpenCodeModels],
          ['opencode', ['models'], parseModelIds],
        ];
  let models: AgentModel[] = [];
  for (const [cmd, args, parse] of tries) {
    try {
      models = parse(await exec(cmd, args));
    } catch {}
    if (models.length) break;
  }
  if (models.length) cache.set(agent, { at: now, models });
  return models;
}
