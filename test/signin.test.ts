import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lastAssistantText, signInProblem } from '../src/hooks.js';
import { cleanAgentEnv, summarizeAgents } from '../src/reconnect.js';

const transcript = (lines: object[]) => {
  const p = join(mkdtempSync(join(tmpdir(), 'ae-signin-')), 't.jsonl');
  writeFileSync(p, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return p;
};

describe('sign-in problems', () => {
  it('reads the last assistant reply from a transcript', () => {
    const p = transcript([
      { type: 'user', message: { content: 'Pick up work on arteffect exhibit x' } },
      { type: 'assistant', isApiErrorMessage: true, message: { content: [{ type: 'text', text: 'Login expired · Please run /login' }] } },
      { type: 'system', content: 'Stop hook feedback' },
    ]);
    expect(lastAssistantText(p)).toBe('Login expired · Please run /login');
    expect(signInProblem({ transcript_path: p })).toBe('Login expired · Please run /login');
  });

  it('is not a problem when the session answered normally, or a person spoke since', () => {
    expect(signInProblem({ transcript_path: transcript([{ type: 'assistant', message: { content: [{ type: 'text', text: 'Done. I updated the board.' }] } }]) })).toBeUndefined();
    expect(signInProblem({ transcript_path: transcript([{ type: 'assistant', message: { content: 'Login expired · Please run /login' } }, { type: 'user', message: { content: 'ok' } }]) })).toBeUndefined();
    expect(signInProblem({})).toBeUndefined();
    expect(signInProblem({ transcript_path: '/nope/missing.jsonl' })).toBeUndefined();
  });

  it('uses the last message the hook passes when there is one', () => {
    expect(signInProblem({ last_assistant_message: 'Invalid API key · Please run /login' })).toBe('Invalid API key · Please run /login');
  });

  it('shows a listening session that cannot sign in with its problem', () => {
    const r = summarizeAgents({
      presence: [],
      waiters: [{ pid: 7, agent: 'claude-code', session: 'abc-123', repo: '/r', since: '2026-11-24T20:00:00Z', problem: 'Login expired · Please run /login' }],
      folders: ['/r'],
      deliveries: [],
      history: [],
    });
    expect(r.agents[0]).toMatchObject({ state: 'listening', problem: 'Login expired · Please run /login' });
  });
});

describe('cleanAgentEnv', () => {
  const env = { PATH: '/bin', HOME: '/h', CLAUDECODE: '1', CLAUDE_CODE_CHILD_SESSION: '1', CLAUDE_CODE_OAUTH_TOKEN: 't', CLAUDE_EFFORT: 'max', CLAUDE_PREVIEW_CLASSIFIER_FLOOR: '1', CLAUDE_CONFIG_DIR: '/h/.claude-p', ANTHROPIC_API_KEY: 'k', CODEX_HOME: '/h/.codex' };
  it('drops what an agent session set for itself, and keys for a terminal launch', () => {
    expect(cleanAgentEnv(env)).toEqual({ PATH: '/bin', HOME: '/h' });
  });
  it('keeps API keys for a background run', () => {
    expect(cleanAgentEnv(env, { keepKeys: true })).toMatchObject({ ANTHROPIC_API_KEY: 'k', CLAUDE_CONFIG_DIR: '/h/.claude-p' });
    expect(cleanAgentEnv(env, { keepKeys: true }).CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
  });
});
