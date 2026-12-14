import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { agentModels, openCodeMajor, parseCodexModels, parseOpenCodeModels, readAgentDefaults, setAgentDefaults, withAgentDefaults } from '../src/agent-defaults.js';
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
    expect(withAgentDefaults('opencode', ['opencode', 'run', '-s', 'ses_1', 'hi'], d, 1)).toEqual(['opencode', 'run', '-m', 'openai/gpt-5.1', '--variant', 'high', '-s', 'ses_1', 'hi']);
    expect(withAgentDefaults('opencode', ['/usr/local/bin/opencode', '-s', 'ses_1'], d, 1)).toEqual(['/usr/local/bin/opencode', '-m', 'openai/gpt-5.1', '-s', 'ses_1']);
    // A hand-written command that picks its own wins; wrappers and other agents are left alone.
    expect(withAgentDefaults('opencode', ['opencode', 'run', '--model=x/y', '-s', 's'], d, 1)).toEqual(['opencode', 'run', '--model=x/y', '-s', 's']);
    expect(withAgentDefaults('opencode', ['my-wrapper', 'run'], d)).toEqual(['my-wrapper', 'run']);
    expect(withAgentDefaults('codex', ['codex', 'exec'], d)).toEqual(['codex', 'exec']);
    expect(withAgentDefaults('opencode', ['opencode', 'run'], {})).toEqual(['opencode', 'run']);
  });

  it('puts the effort on the model for OpenCode 2, and leaves its TUI alone', () => {
    const d = { opencode: { model: 'anthropic/claude-opus-5-5', effort: 'high' } };
    expect(withAgentDefaults('opencode', ['opencode', 'run', '-s', 'ses_1', 'hi'], d, 2)).toEqual(['opencode', 'run', '-m', 'anthropic/claude-opus-5-5#high', '-s', 'ses_1', 'hi']);
    expect(withAgentDefaults('opencode', ['opencode', '-s', 'ses_1'], d, 2)).toEqual(['opencode', '-s', 'ses_1']);
    expect(withAgentDefaults('opencode', ['opencode', 'run'], { opencode: { model: 'a/b' } }, 2)).toEqual(['opencode', 'run', '-m', 'a/b']);
    // No model, no way to say the effort.
    expect(withAgentDefaults('opencode', ['opencode', 'run'], { opencode: { effort: 'high' } }, 2)).toEqual(['opencode', 'run']);
    expect(openCodeMajor(() => 'opencode v2.3.2\n', 1)).toBe(2);
    expect(openCodeMajor(() => '1.19.6', 1 + 11 * 60_000)).toBe(1);
  });

  it('adds Claude Code and Codex flags in their own words', () => {
    const d = { 'claude-code': { model: 'opus', effort: 'high' }, codex: { model: 'gpt-6.2-sol', effort: 'xhigh' } };
    expect(withAgentDefaults('claude-code', ['claude', '--resume', 'abc', '-p', 'hi'], d)).toEqual(['claude', '--model', 'opus', '--effort', 'high', '--resume', 'abc', '-p', 'hi']);
    expect(withAgentDefaults('claude-code', ['claude-p', '--resume', 'abc'], d)).toEqual(['claude-p', '--model', 'opus', '--effort', 'high', '--resume', 'abc']);
    expect(withAgentDefaults('codex', ['codex', 'exec', 'resume', 'th_1', 'hi'], d)).toEqual(['codex', 'exec', 'resume', '-m', 'gpt-6.2-sol', '-c', 'model_reasoning_effort="xhigh"', 'th_1', 'hi']);
    expect(withAgentDefaults('codex', ['codex', 'resume', 'th_1'], d)).toEqual(['codex', 'resume', '-m', 'gpt-6.2-sol', '-c', 'model_reasoning_effort="xhigh"', 'th_1']);
    expect(withAgentDefaults('codex', ['codex', 'hi'], { codex: { effort: 'low' } })).toEqual(['codex', '-c', 'model_reasoning_effort="low"', 'hi']);
    setAgentDefaults('claude-code', { model: 'claude-opus-5-5[1m]', effort: 'max' });
    expect(readAgentDefaults()['claude-code']).toEqual({ model: 'claude-opus-5-5[1m]', effort: 'max' });
  });

  it('lists Codex models from its catalog, and Claude Code aliases', async () => {
    const cat = JSON.stringify({ models: [
      { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] },
      { slug: 'hidden-one', display_name: 'Hidden', visibility: 'hide', supported_reasoning_levels: [] },
    ] });
    expect(parseCodexModels(cat)).toEqual([{ id: 'gpt-6.2-sol', name: 'GPT-6.2-Sol', provider: 'openai', efforts: ['low', 'high'] }]);
    expect(await agentModels('codex', async (c, a) => (expect([c, ...a]).toEqual(['codex', 'debug', 'models']), cat), 5)).toHaveLength(1);
    const claude = await agentModels('claude-code');
    expect(claude.map((m) => m.id)).toEqual(expect.arrayContaining(['opus', 'sonnet', 'haiku']));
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
    expect(await agentModels('cursor', async () => out)).toEqual([]);
  });

  it('falls back to bare ids when OpenCode 2 refuses --verbose', async () => {
    const tried: string[] = [];
    const models = await agentModels('opencode', async (_c, a) => {
      tried.push(a.join(' '));
      if (a.includes('--verbose')) throw new Error('Unrecognized flag: --verbose');
      return 'anthropic/claude-opus-5-5\nopenai/gpt-6\n';
    }, 10 ** 13);
    expect(tried).toEqual(['models --verbose --pure', 'models --verbose', 'models']);
    expect(models).toEqual([
      { id: 'anthropic/claude-opus-5-5', name: 'claude-opus-5-5', provider: 'anthropic', efforts: [] },
      { id: 'openai/gpt-6', name: 'gpt-6', provider: 'openai', efforts: [] },
    ]);
  });
});
