import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readConfig, updateConfig } from '../src/config.js';
import { EXPERIMENTS, experiment, listExperiments, setExperiment } from '../src/experiments.js';
import { readWatchConfig } from '../src/watch.js';
import { tempHome } from './helpers.js';

describe('experiments', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => (home = await tempHome()));
  afterEach(() => home.cleanup());

  it('lists every experiment, all off by default', () => {
    const list = listExperiments();
    expect(list.map((e) => e.id)).toEqual(EXPERIMENTS.map((e) => e.id));
    expect(list.every((e) => !e.on)).toBe(true);
    for (const e of list) expect(['new', 'experimental', 'beta', 'graduating']).toContain(e.stage);
  });

  it('backs the wake flags with the watch settings that predate the list', () => {
    setExperiment('wake-stopped', true);
    expect(readWatchConfig().enabled).toBe(true);
    expect(experiment('wake-stopped')).toBe(true);
    setExperiment('wake-window', true);
    expect(readWatchConfig().visible).toBe(true);
    setExperiment('wake-window', false);
    expect(readWatchConfig().visible).toBeUndefined();
    expect(readConfig().experiments).toBeUndefined();
  });

  it('ignores saved flags for experiments that graduated or were removed', () => {
    updateConfig({ experiments: { 'long-gone': true } });
    expect(experiment('long-gone')).toBe(false);
    expect(listExperiments().some((e) => e.id === 'long-gone')).toBe(false);
  });

  it('refuses an unknown id, naming the ones there are', () => {
    expect(() => setExperiment('nope', true)).toThrow(/No experiment "nope".*wake-stopped/);
  });
});
