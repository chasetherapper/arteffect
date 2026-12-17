import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { idempotencySuffix } from '../src/cli-exhibits.js';
import { cleanTitle, exhibitFor, isRequestKey, newRequestKey, plainPrompt, QUIET_MS, readRequests, removeRequest, requestPrompt, requestStatuses, saveAttachments, saveRequest, STALL_MS, type ExhibitRequest } from '../src/requests.js';
import type { ExhibitSummary } from '../src/store.js';

const home = () => mkdtempSync(join(tmpdir(), 'arteffect-req-'));
const T0 = Date.parse('2026-11-25T12:00:00Z');
const req = (key = newRequestKey()): ExhibitRequest => ({ key, prompt: 'Mock up the settings page as a @Board', kind: 'board', folder: '/work/demo', store: 'repo', agent: 'claude-code', startedAt: new Date(T0).toISOString() });
const summary = (key: string, version: string, updatedAt: number): ExhibitSummary => ({ id: 'settings-' + idempotencySuffix(key), name: 'Settings', type: 'canvas', kind: 'board', tags: [], version, updatedAt: new Date(updatedAt).toISOString(), store: 'repo', repo: '/work/demo' });

describe('new exhibit requests', () => {
  it('makes keys that pass the check and rejects others', () => {
    expect(isRequestKey(newRequestKey())).toBe(true);
    expect(isRequestKey('../etc')).toBe(false);
  });

  it('saves, reads and removes requests', () => {
    const h = home();
    const r = req();
    saveRequest(h, r);
    expect(readRequests(h, T0)).toEqual([r]);
    removeRequest(h, r.key);
    expect(readRequests(h, T0)).toEqual([]);
  });

  it('finds the exhibit by its idempotency suffix', () => {
    const r = req();
    const ex = summary(r.key, 'v1', T0);
    expect(exhibitFor(r.key, [summary(newRequestKey(), 'x', T0), ex])?.id).toBe(ex.id);
  });

  it('steps from real signals: started, connected, created, saved again, done', () => {
    const h = home();
    const r = req();
    saveRequest(h, r);
    const at = (exhibits: ExhibitSummary[], presence: { repo: string; seenAt: string }[], now: number) =>
      requestStatuses(h, exhibits, presence.map((p) => ({ pid: 1, startedAt: p.seenAt, ...p })), now)[0];
    expect(at([], [], T0 + 1000)).toMatchObject({ step: 0, done: false, stalled: false });
    // An agent connected from an older session doesn't count.
    expect(at([], [{ repo: '/work/demo', seenAt: new Date(T0 - 60_000).toISOString() }], T0 + 1000).step).toBe(0);
    expect(at([], [{ repo: '/work/demo', seenAt: new Date(T0 + 500).toISOString() }], T0 + 1000).step).toBe(1);
    expect(at([summary(r.key, 'v1', T0 + 2000)], [], T0 + 3000)).toMatchObject({ step: 2, done: false, exhibit: { name: 'Settings' } });
    expect(at([summary(r.key, 'v2', T0 + 4000)], [], T0 + 5000)).toMatchObject({ step: 3, done: false });
    // Quiet long enough after a save: finished, even without `new done`.
    expect(at([summary(r.key, 'v2', T0 + 4000)], [], T0 + 4000 + QUIET_MS + 1).done).toBe(true);
    saveRequest(h, { ...readRequests(h, T0)[0], doneAt: new Date(T0 + 6000).toISOString() });
    expect(at([summary(r.key, 'v2', T0 + 6000)], [], T0 + 6500).done).toBe(true);
  });

  it('shows a request with no exhibit long after the start as stalled', () => {
    const h = home();
    saveRequest(h, req());
    expect(requestStatuses(h, [], [], T0 + STALL_MS + 1)[0].stalled).toBe(true);
  });

  it('tells the agent the key, the kind and how to finish, with @mentions as plain words', () => {
    const r = req('r_0123456789ab');
    expect(plainPrompt(r.prompt)).toBe('Mock up the settings page as a board');
    const p = requestPrompt(r, 'arteffect');
    expect(p).toContain('--idempotency-key r_0123456789ab');
    expect(p).toContain('a Board');
    expect(p).toContain('arteffect new done r_0123456789ab');
    expect(p).toContain('arteffect new title r_0123456789ab');
    expect(requestPrompt({ ...r, kind: undefined, store: 'home' }, 'arteffect')).toMatch(/Pick the kind[\s\S]*--store home/);
    // A repo request names the repo, so a create run from a scratch folder still lands there.
    expect(requestPrompt({ ...r, store: 'repo', folder: '/w/my repo' }, 'arteffect')).toContain("--store repo --repo '/w/my repo'");
  });

  it('saves attached screenshots next to the request and tells the agent to look at them', () => {
    const h = home();
    const key = 'r_00000000aaaa';
    const png = new Uint8Array([137, 80, 78, 71]);
    const paths = saveAttachments(h, key, [{ bytes: png, ext: 'png' }, { bytes: png, ext: 'jpg' }]);
    expect(paths).toEqual([join(h, 'attachments', key, '1.png'), join(h, 'attachments', key, '2.jpg')]);
    expect(existsSync(paths[1]!)).toBe(true);
    expect(readFileSync(paths[0]!)).toEqual(Buffer.from(png));
    const p = requestPrompt({ ...req(key), images: paths }, 'arteffect');
    expect(p).toContain('They attached 2 screenshots: ' + paths.join(' '));
    expect(p).toContain('arteffect board image <id> <file>');
    expect(requestPrompt({ ...req(key), images: [paths[0]!] }, 'arteffect')).toContain('They attached a screenshot: ' + paths[0]);
    expect(requestPrompt(req(key), 'arteffect')).not.toContain('screenshot');
    // Requests still list only their own files, not the attachments folder.
    saveRequest(h, req(key));
    expect(readRequests(h, T0).map((r) => r.key)).toEqual([key]);
  });

  it('keeps an agent\'s title to one short line', () => {
    expect(cleanTitle('  "Settings   sidebar"\n')).toBe('Settings sidebar');
    expect(cleanTitle('x'.repeat(80))).toHaveLength(60);
    expect(cleanTitle('   ')).toBe('');
  });
});
