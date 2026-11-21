import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { agentModels, parseOpenCodeModels, readAgentDefaults, setAgentDefaults, withAgentDefaults } from '../src/agent-defaults.js';
import { readConfig } from '../src/config.js';
import { tempHome } from './helpers.js';

describe('agent defaults', () => {
  let home: Awaited<ReturnType<typeof tempHome>>;
  beforeEach(async () => (home = await tempHome()));
  afterEach(async () => home.cleanup());

  it('saves, clears and drops malformed values', () => {
    setAgentDefaults('opencode', { model: 'anthropic/claude-sonnet-4-5', effort: 'high' });
    expect(readAgentDefaults()).toEqual({ opencode: { model: 'anthropic/claude-sonnet-4-5', effort: 'high' } });
    setAgentDefaults('opencode', { effort: null });
    expect(readAgentDefaults()).toEqual({ opencode: { model: 'anthropic/claude-sonnet-4-5' } });
    setAgentDefaults('opencode', { model: '' });
    expect(readAgentDefaults()).toEqual({});
    expect(readConfig().agents).toBeUndefined();
    expect(() => setAgentDefaults('opencode', { model: '--help' })).toThrow();
    expect(() => setAgentDefaults('opencode', { model: 'nomodel' })).toThrow();
    expect(() => setAgentDefaults('opencode', { effort: 'high; rm -rf' })).toThrow();
    expect(() => setAgentDefaults('cursor', { model: 'a/b' })).toThrow();
  });

  it('adds OpenCode flags: model everywhere, variant only for opencode run', () => {
    const d = { opencode: { model: 'openai/gpt-5.1', effort: 'high' } };
    expect(withAgentDefaults('opencode', ['opencode', 'run', '-s', 'ses_1', 'hi'], d)).toEqual(['opencode', 'run', '-m', 'openai/gpt-5.1', '--variant', 'high', '-s', 'ses_1', 'hi']);
    expect(withAgentDefaults('opencode', ['/usr/local/bin/opencode', '-s', 'ses_1'], d)).toEqual(['/usr/local/bin/opencode', '-m', 'openai/gpt-5.1', '-s', 'ses_1']);
    // A hand-written command that picks its own wins; wrappers and other agents are left alone.
    expect(withAgentDefaults('opencode', ['opencode', 'run', '--model=x/y', '-s', 's'], d)).toEqual(['opencode', 'run', '--variant', 'high', '--model=x/y', '-s', 's']);
    expect(withAgentDefaults('opencode', ['my-wrapper', 'run'], d)).toEqual(['my-wrapper', 'run']);
    expect(withAgentDefaults('codex', ['codex', 'exec'], d)).toEqual(['codex', 'exec']);
    expect(withAgentDefaults('opencode', ['opencode', 'run'], {})).toEqual(['opencode', 'run']);
  });

  it("reads models and efforts from `opencode models --verbose`", async () => {
    const out = `opencode/beam-free\n{\n  "id": "beam-free",\n  "providerID": "opencode",\n  "name": "Beam Free",\n  "limit": {\n    "context": 1\n  },\n  "variants": {\n    "low": { "reasoningEffort": "low" },\n    "high": { "reasoningEffort": "high" }\n  }\n}\nanthropic/claude-x\n{\n  "id": "claude-x",\n  "providerID": "anthropic",\n  "name": "Claude X"\n}\n`;
    expect(parseOpenCodeModels(out)).toEqual([
      { id: 'opencode/beam-free', name: 'Beam Free', provider: 'opencode', efforts: ['low', 'high'] },
      { id: 'anthropic/claude-x', name: 'Claude X', provider: 'anthropic', efforts: [] },
    ]);
    const calls: string[][] = [];
    const models = await agentModels('opencode', async (_c, a) => (calls.push(a), out), 1);
    expect(models).toHaveLength(2);
    expect(calls[0]).toEqual(['models', '--verbose', '--pure']);
    expect(await agentModels('codex', async () => out)).toEqual([]);
  });
});
