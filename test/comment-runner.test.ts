import { describe, expect, it } from 'vitest';
import { silentSinceStart } from '../src/comment-runner.js';

describe('comment shell: an agent stopped at a question before its first report', () => {
  const t0 = 1_000_000;
  it('waits a while after the start', () => {
    expect(silentSinceStart(undefined, t0, t0 + 5_000)).toBe(false);
    expect(silentSinceStart(undefined, t0, t0 + 13_000)).toBe(true);
  });
  it("ignores the last agent's status, not this one's", () => {
    expect(silentSinceStart({ state: 'done', since: t0 - 60_000 }, t0, t0 + 13_000)).toBe(true);
    expect(silentSinceStart({ state: 'working', since: t0 + 2_000 }, t0, t0 + 13_000)).toBe(false);
    expect(silentSinceStart({ state: 'idle' }, t0, t0 + 13_000)).toBe(false);
  });
});
