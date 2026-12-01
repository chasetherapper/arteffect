import { describe, expect, it } from 'vitest';
// @ts-ignore: a plain .mjs release script, no types
import { ENDPOINT, manifest, updaterConfig } from '../scripts/updater.mjs';

describe('desktop updater release helpers', () => {
  it('turns on update bundles and points the app at the latest release', () => {
    expect(updaterConfig(' PUBKEY\n')).toEqual({
      bundle: { createUpdaterArtifacts: true },
      plugins: { updater: { pubkey: 'PUBKEY', endpoints: [ENDPOINT] } },
    });
    expect(ENDPOINT).toBe('https://github.com/chasetherapper/arteffect/releases/latest/download/latest.json');
    expect(() => updaterConfig('')).toThrow(/updater-key\.sh/);
  });

  it('writes one universal bundle for both kinds of Mac', () => {
    const m = manifest({ tag: 'v0.2.0', signature: 'SIG\n', asset: 'arteffect_universal.app.tar.gz', date: new Date('2026-12-01T00:00:00Z') });
    const entry = { signature: 'SIG', url: 'https://github.com/chasetherapper/arteffect/releases/download/v0.2.0/arteffect_universal.app.tar.gz' };
    expect(m).toEqual({ version: '0.2.0', notes: 'arteffect v0.2.0', pub_date: '2026-12-01T00:00:00.000Z', platforms: { 'darwin-aarch64': entry, 'darwin-x86_64': entry } });
    expect(() => manifest({ tag: '0.2.0', signature: 'x', asset: 'a' })).toThrow();
    expect(() => manifest({ tag: 'v0.2.0', signature: ' ', asset: 'a' })).toThrow();
  });
});
