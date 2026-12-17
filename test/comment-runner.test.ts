import { describe, expect, it } from 'vitest';
import { silentSinceStart, stalledAfterStart } from '../src/comment-runner.js';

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
    // OpenCode asks nothing before its session and starts slowly: only a long silence counts.
    expect(silentSinceStart(undefined, t0, t0 + 21_000, 'opencode')).toBe(false);
    expect(silentSinceStart(undefined, t0, t0 + 91_000, 'opencode')).toBe(true);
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
