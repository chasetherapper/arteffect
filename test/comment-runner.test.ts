import { describe, expect, it } from 'vitest';
import { daemonPaneStatus, silentSinceStart, stalledAfterStart, asForeground, agentCpuSeconds, stillStarting } from '../src/comment-runner.js';

describe('comment shell: an agent stopped at a question before its first report', () => {
  const t0 = 1_000_000;
  it('waits a while after the start', () => {
    expect(silentSinceStart(undefined, t0, t0 + 5_000)).toBe(false);
    expect(silentSinceStart(undefined, t0, t0 + 21_000)).toBe(true);
  });
  it("ignores the last agent's status, not this one's", () => {
    expect(silentSinceStart({ state: 'done', since: t0 - 60_000 }, t0, t0 + 21_000)).toBe(true);
    expect(silentSinceStart({ state: 'working', since: t0 + 2_000 }, t0, t0 + 21_000)).toBe(false);
    expect(silentSinceStart({ state: 'idle' }, t0, t0 + 21_000)).toBe(false);
  });
});

describe('comment shell: an agent whose session began but stopped without answering', () => {
  const t0 = 1_000_000;
  it('counts only an idle or finished status from this start, after a while', () => {
    expect(stalledAfterStart({ state: 'idle', since: t0 + 3_000 }, t0, t0 + 10_000)).toBe(false);
    expect(stalledAfterStart({ state: 'idle', since: t0 + 3_000 }, t0, t0 + 20_000)).toBe(true);
    expect(stalledAfterStart({ state: 'done', since: t0 + 3_000 }, t0, t0 + 20_000)).toBe(true);
    expect(stalledAfterStart({ state: 'working', since: t0 + 3_000 }, t0, t0 + 20_000)).toBe(false);
    expect(stalledAfterStart({ state: 'idle', since: t0 - 60_000 }, t0, t0 + 20_000)).toBe(false);
    expect(stalledAfterStart(undefined, t0, t0 + 20_000)).toBe(false);
  });
});

describe('the session daemon\'s word on a shell', () => {
  it('reads its own pane from the JSON lines', () => {
    const out = '{"pane":5,"agent":"claude","state":"idle","since":null,"turns":0,"rich":true,"message":null}\n{"pane":13,"agent":"opencode","state":"waiting","since":1700000000000,"turns":2,"rich":true,"message":"OpenCode needs your permission: bash"}\n';
    expect(daemonPaneStatus(out, 13)).toEqual({ state: 'waiting', since: 1700000000000, message: 'OpenCode needs your permission: bash' });
    expect(daemonPaneStatus(out, 5)).toEqual({ state: 'idle' });
    // No agent seen in this shell yet.
    expect(daemonPaneStatus(out, 7)).toBeUndefined();
    expect(daemonPaneStatus('', 7)).toBeUndefined();
  });
  it('gives up on an older binary\'s plain lines, so the app\'s report is used', () => {
    expect(daemonPaneStatus('  pane 13  opencode  working\n', 13)).toBeNull();
  });
});

describe('the agent as the terminal\'s foreground job', () => {
  it('goes through arteffect-session fg when that build has it, and runs plainly otherwise', () => {
    expect(asForeground(['opencode', '--prompt', 'hi'], '/app/arteffect-session')).toEqual(['/app/arteffect-session', 'fg', '--', 'opencode', '--prompt', 'hi']);
    const argv = ['claude', '--resume', 'x'];
    expect(asForeground(argv, undefined)).toBe(argv);
  });
});

describe('comment shell: a silent agent that is still starting, not asking', () => {
  const ps = [
    '  100     1   100   0:01.50',
    '  200   100   200   0:02.25', // the agent, leading its own group
    '  201   200   200   1:00.00', // in its group
    '  300   200   300 01:00:05', // its child in another group (Linux form)
    '  400     1   400 2-00:00:01',
    'junk',
  ].join('\n');
  it("adds up the agent's own, its group's and its children's CPU time", () => {
    expect(agentCpuSeconds(ps, 200)).toBeCloseTo(2.25 + 60 + 3605);
    expect(agentCpuSeconds(ps, 400)).toBe(2 * 86_400 + 1);
    expect(agentCpuSeconds(ps, 999)).toBe(0);
  });
  it('is busy only when it used real CPU time between two reads', () => {
    expect(stillStarting(10, 12)).toBe(true);
    expect(stillStarting(10, 10.1)).toBe(false);
  });
});
