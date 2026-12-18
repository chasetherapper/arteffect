import { describe, expect, it } from 'vitest';
import { commentAgentWait } from '../src/viewer/server.js';
import { daemonPaneStatus, silentSinceStart, stalledAfterStart, asForeground, agentCpuSeconds, stillStarting, questionOnScreen } from '../src/comment-runner.js';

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

describe('comment shell: the question on the agent\'s screen', () => {
  it('finds the last short question among a full-screen program\'s pieces', () => {
    const screen = '\x1b[2J\x1b[1;1H\x1b[1mFolder access\x1b[0m\x1b[3;3H/Users/me/Coding/site\x1b[5;3H\x1b[1mTrust this folder?\x1b[0m\x1b[6;3HCodex can read, edit, and run files here.\x1b[9;3H> 1. Trust and continue\x1b[11;3Henter to continue \u00b7 esc to go back';
    expect(questionOnScreen(screen)).toBe('Trust this folder?');
    expect(questionOnScreen('\x1b]0;Comments\x07\u2502 Do you trust the files in this folder? \u2502\r\n\u2502 1. Yes, proceed \u2502')).toBe('Do you trust the files in this folder?');
  });
  it('reads words placed one by one along a row as one line (Codex)', () => {
    const codex = 'channel13      \x1b[5;3H\x1b[22mTrust\x1b[5;9Hthis\x1b[5;14Hfolder?\x1b[5;22HCodex\x1b[5;28Hcan\x1b[5;32Hread,\x1b[5;38Hedit\x1b[9;3H\x1b[1m> 1. Trust\x1b[9;14Hand\x1b[9;18Hcontinue';
    expect(questionOnScreen(codex)).toBe('Trust this folder?');
  });
  it('says nothing when the screen asks nothing', () => {
    expect(questionOnScreen('\x1b[1mOpenCode\x1b[0m\r\nloading plugins...\r\nOK?')).toBeUndefined();
    expect(questionOnScreen('')).toBeUndefined();
  });
});

describe('a comment waiting on the comment agent says what it waits on', () => {
  const runner = { pid: 1, folder: '/r', since: '', pane: 3, exhibit: 'x', exhibitName: 'Test', agent: 'codex', childPid: 2 };
  const view = { forIt: () => true, exhibit: 'x', runner };
  it('is with the agent on its exhibit, or behind another agent on the same exhibit', () => {
    expect(commentAgentWait(view, 'codex')).toEqual({ state: 'on', pane: 3 });
    expect(commentAgentWait(view, 'claude-code')).toEqual({ state: 'queued', after: 'Codex', pane: 3 });
    expect(commentAgentWait({ ...view, exhibit: 'y' }, 'codex')).toEqual({ state: 'queued', after: 'Test', pane: 3 });
  });
  it('names the agent that stopped at a question', () => {
    expect(commentAgentWait({ ...view, asking: true }, 'claude-code')).toEqual({ state: 'queued', after: 'Codex', pane: 3, asking: 'Codex' });
    expect(commentAgentWait({ ...view, asking: true }, 'codex')).toEqual({ state: 'on', pane: 3, asking: 'Codex' });
  });
});

describe('when this machine started', () => {
  it("is unknown, not fatal, where a sandbox won't say", async () => {
    const { bootedAt, fromEarlierBoot } = await import('../src/procs.js');
    expect(bootedAt(10_000, () => 4)).toBe(6_000);
    expect(bootedAt(10_000, () => { throw new Error('uv_uptime returned EPERM'); })).toBe(0);
    expect(fromEarlierBoot(Date.now() - 1000)).toBe(false);
  });
});
