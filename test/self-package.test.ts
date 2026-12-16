import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { compareVersions, npmCompare, packSelf, type SelfInfo } from '../src/self-package.js';

const info = (o: Partial<SelfInfo> = {}): SelfInfo => ({ version: '0.2.0', commit: 'abcdef0123456789', forwarded: 1, root: '/x', checkout: false, ...o });

describe('arteffect as a package for another computer (D83-D86)', () => {
  it('orders versions numerically, a pre-release below its release', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0-beta.1', '1.0.0')).toBeLessThan(0);
    expect(compareVersions('v0.1.0', '0.1.0')).toBe(0);
  });

  it("says whether npm's arteffect is this build", () => {
    const npm = (gitHead?: string) => ({ 'dist-tags': { latest: '0.2.0' }, versions: { '0.2.0': gitHead ? { gitHead } : {} } });
    // Installed or a checkout, it's npm's only when npm published that very commit.
    expect(npmCompare(info(), npm('abcdef0123456789')).same).toBe(true);
    expect(npmCompare(info({ checkout: true }), npm('abcdef0123456789')).same).toBe(true);
    const dev = npmCompare(info({ checkout: true }), npm('other'));
    expect(dev.same).toBe(false);
    expect(dev.note).toContain('development build (abcdef0)');
    // A branch build installed on a host carries the released version number (D96).
    const packed = npmCompare(info(), npm('other'));
    expect(packed.same).toBe(false);
    expect(packed.note).toContain('development build (abcdef0)');
    // 0.2.0 went out without a gitHead: its commit comes from the known releases.
    expect(npmCompare(info({ commit: 'ba67a0a6d745eb76d4b7e1ac2a61e5904d6b5fd3' }), npm()).same).toBe(true);
    expect(npmCompare(info(), npm()).same).toBe(false);
    // An unknown release without a gitHead can't be matched by commit.
    const unknown = npmCompare(info({ version: '0.9.0' }), { 'dist-tags': { latest: '0.9.0' }, versions: { '0.9.0': {} } });
    expect(unknown).toMatchObject({ same: false });
    expect(unknown.note).toContain("doesn't say which commit");
    // A build without a commit stamp can only go by version.
    expect(npmCompare(info({ commit: undefined }), npm()).same).toBe(true);
    const newer = npmCompare(info({ version: '0.3.0' }), npm());
    expect(newer).toMatchObject({ same: false, latest: '0.2.0' });
    expect(newer.note).toContain('older than this app');
    expect(npmCompare(info(), null, 'offline').note).toContain('offline');
  });

  const dir = mkdtempSync(join(tmpdir(), 'arteffect-selfpack-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('packs the build that runs here, once per build', async () => {
    const root = join(dir, 'pkg');
    mkdirSync(join(root, 'dist'), { recursive: true });
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'arteffect', version: '0.2.0', files: ['dist'], scripts: { prepare: 'exit 1' } }));
    writeFileSync(join(root, 'dist', 'cli.js'), 'console.log(1)\n');
    writeFileSync(join(root, 'dist', 'build-info.json'), '{"builtAt":"2026-12-02T00:00:00Z"}\n');
    const out = join(dir, 'out');
    const a = await packSelf(out, info({ root }));
    expect(a.name).toBe('arteffect-0.2.0-abcdef0.tgz');
    expect(a.sha256).toBe(createHash('sha256').update(readFileSync(a.file)).digest('hex'));
    expect(a.size).toBeGreaterThan(100);
    // A fresh pack can overwrite the same path. Mark the cached file so a rewrite is visible.
    const marker = new Date('2020-01-01T00:00:00Z');
    utimesSync(a.file, marker, marker);
    const b = await packSelf(out, info({ root }));
    expect(b.file).toBe(a.file);
    expect(statSync(b.file).mtimeMs).toBe(marker.getTime());
    writeFileSync(join(root, 'dist', 'build-info.json'), JSON.stringify({ builtAt: '2026-12-03T00:00:00Z' }));
    const rebuilt = await packSelf(out, info({ root }));
    expect(rebuilt.file).not.toBe(a.file);
    await expect(packSelf(out, info({ root: join(dir, 'none') }))).rejects.toThrow('No arteffect package');
  }, 60_000);
});
