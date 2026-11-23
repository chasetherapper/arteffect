import { readConfig, updateConfig, type Config } from './config.js';
import { readWatchConfig, setWakeVisible, setWatch } from './watch.js';

/**
 * Experimental features: opt-in flags the person turns on in Settings > Experimental, or with
 * `arteffect experiments on <id>`. Everything about a flag lives in its entry here.
 *
 * - Add one: an entry below, then `experiment('<id>')` where the feature is wired in.
 * - Graduate one: delete the entry and its `experiment()` checks. The feature is just on.
 * - Remove one: delete the entry and the feature. Saved flags for ids not listed here are
 *   ignored, so nobody's config breaks.
 *
 * Flags are stored in config.json as `experiments: { "<id>": true }`, unless the entry reads
 * and writes a setting that predates this list (`get`/`set`).
 */
export type ExperimentStage = 'new' | 'experimental' | 'beta' | 'graduating';

export interface Experiment {
  id: string;
  name: string;
  /** One or two sentences: what changes when it's on. */
  description: string;
  stage: ExperimentStage;
  /** When it was added (YYYY-MM-DD). */
  since: string;
  /** For a flag backed by an older setting: read it from the config. */
  get?: (config: Config) => boolean;
  /** For a flag backed by an older setting: write it. */
  set?: (on: boolean) => void;
}

export const EXPERIMENTS: Experiment[] = [
  {
    id: 'wake-stopped',
    name: 'Wake stopped agents',
    description: 'When someone comments and the agent’s session has ended, resume that session in the background so it can answer. Each exhibit’s Wake switch can still turn it on or off there.',
    stage: 'beta',
    since: '2026-11-20',
    get: () => !!readWatchConfig().enabled,
    set: (on) => void setWatch(on),
  },
  {
    id: 'wake-window',
    name: 'Open a window on wake',
    description: 'Show a woken session in your terminal instead of running it out of sight. Uses the terminal picked under Agents.',
    stage: 'experimental',
    since: '2026-11-20',
    get: () => !!readWatchConfig().visible,
    set: (on) => void setWakeVisible(on),
  },
];

export const EXPERIMENT_STAGES: Record<ExperimentStage, string> = { new: 'New', experimental: 'Experimental', beta: 'Beta', graduating: 'Graduating' };

function find(id: string): Experiment {
  const e = EXPERIMENTS.find((x) => x.id === id);
  if (!e) throw new Error(`No experiment "${id}". Run \`arteffect experiments\` to list them: ${EXPERIMENTS.map((x) => x.id).join(', ')}`);
  return e;
}

/** Saved flags, for ids still in the list only. */
function saved(config: Config): Record<string, boolean> {
  const raw = config.experiments;
  const out: Record<string, boolean> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const e of EXPERIMENTS) if (typeof raw[e.id] === 'boolean') out[e.id] = raw[e.id];
  return out;
}

/** Whether one experiment is on. Unknown ids are off. */
export function experiment(id: string, config: Config = readConfig()): boolean {
  const e = EXPERIMENTS.find((x) => x.id === id);
  if (!e) return false;
  return e.get ? e.get(config) : !!saved(config)[id];
}

/** Every experiment with whether it's on, in list order. */
export function listExperiments(config: Config = readConfig()) {
  return EXPERIMENTS.map((e) => ({ id: e.id, name: e.name, description: e.description, stage: e.stage, since: e.since, on: experiment(e.id, config) }));
}

/** Turns one experiment on or off, and returns the list. */
export function setExperiment(id: string, on: boolean) {
  const e = find(id);
  if (e.set) e.set(on);
  else {
    const flags = saved(readConfig());
    if (on) flags[id] = true;
    else delete flags[id];
    updateConfig({ experiments: Object.keys(flags).length ? flags : undefined });
  }
  return listExperiments();
}
