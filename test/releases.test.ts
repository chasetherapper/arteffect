import { mkdtempSync, mkdirSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { alsoSummary, changelogMarkdown, checkRelease, compareVersions, listReleases, noMentions, readRelease, releaseMarkdown, renderWindow, RELEASES_DIR, terminalText, type Release } from '../src/releases.js';

function dir(release: Release, pictures: Record<string, string | Buffer> = {}) {
  const d = mkdtempSync(join(tmpdir(), 'rel-'));
  mkdirSync(join(d, 'kit'));
  cpSync(join(RELEASES_DIR, 'kit', 'whats-new.css'), join(d, 'kit', 'whats-new.css'));
  writeFileSync(join(d, `${release.version}.json`), JSON.stringify(release));
  for (const [f, html] of Object.entries(pictures)) {
    mkdirSync(join(d, f.split('/')[0]), { recursive: true });
    writeFileSync(join(d, f), html);
  }
  return d;
}

const change = (n: number) => ({ title: `Change number ${n}`, body: 'What it is, in one sentence. Why it helps, in another.', picture: `1.2.0/c${n}.html` });
const good: Release = { version: '1.2.0', date: '2027-01-05', changes: [change(1), change(2), change(3)], also: [{ title: 'Faster startup', body: 'The app opens sooner.' }], cli: ['`arteffect x` does y.'], fixes: ['Tabs keep their order.'] };
const cli = (t: string) => `<div class="win"><div class="cli">${t}</div></div>`;
const pics = { '1.2.0/c1.html': cli('one'), '1.2.0/c2.html': cli('two'), '1.2.0/c3.html': cli('three') };
// A PNG header that says how wide the picture is (all the check reads).
const png = (w: number) => { const b = Buffer.alloc(24); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(w / 2, 20); return b; };

describe('release notes', () => {
  it('keeps a bare @word from becoming a GitHub mention', () => {
    expect(noMentions('Tabs show @host, and `@kept` stays.')).toBe('Tabs show `@host`, and `@kept` stays.');
    expect(noMentions('Mail sam@example.com or see npm/@scope.')).toBe('Mail sam@example.com or see npm/@scope.');
  });

  it('ships notes that pass their own check', () => {
    expect(listReleases().length).toBeGreaterThan(0);
    for (const v of listReleases()) expect(checkRelease(readRelease(v)!), v).toEqual([]);
  });

  it('accepts a good release and flags the house rules', () => {
    const d = dir(good, pics);
    expect(checkRelease(good, d)).toEqual([]);
    const bad: Release = { ...good, changes: [{ ...change(1), title: 'New: shiny thing (#42).', picture: '1.2.0/c9.html', action: 'open' } as never, change(2)] };
    const problems = checkRelease(bad, d).join('\n');
    expect(problems).toMatch(/no action buttons/);
    expect(problems).toMatch(/PR or issue numbers/);
    expect(problems).toMatch(/New\/Improved/);
    expect(problems).toMatch(/full stop/);
    expect(problems).toMatch(/doesn't exist/);
    expect(problems).toMatch(/3 to 6/);
  });

  it('wants screenshots of the real app, not drawings of it', () => {
    const drawn = dir(good, { ...pics, '1.2.0/c1.html': '<div class="win">a mockup</div>' });
    expect(checkRelease(good, drawn).join('\n')).toMatch(/screenshots of the real app/);
    const shot: Release = { ...good, changes: [{ ...change(1), picture: '1.2.0/c1.png' }, change(2), change(3)] };
    const bare = dir(shot, { ...pics, '1.2.0/c1.png': png(1000) });
    const problems = checkRelease(shot, bare).join('\n');
    expect(problems).toMatch(/c1\.shot\.json/);
    expect(problems).toMatch(/c1\.dark\.png/);
    expect(problems).toMatch(/1000 px wide/);
    const huge = dir(shot, { ...pics, '1.2.0/c1.png': png(2400), '1.2.0/c1.dark.png': png(2400), '1.2.0/c1.shot.json': '{}' });
    expect(checkRelease(shot, huge).join('\n')).toMatch(/too small to read/);
    const full = dir(shot, { ...pics, '1.2.0/c1.png': png(1720), '1.2.0/c1.dark.png': png(1720), '1.2.0/c1.shot.json': '{}' });
    expect(checkRelease(shot, full)).toEqual([]);
    expect(checkRelease(shot, dir(shot, pics), undefined, { pictures: false })).toEqual([]);
    const html = renderWindow(shot, { dir: full, pictureUrl: (rel) => `/files/${rel}` });
    expect(html).toContain('<img class="dk" src="/files/1.2.0/c1.dark.png"');
  });

  it('refuses scripts and network in pictures', () => {
    const d = dir(good, { ...pics, '1.2.0/c1.html': '<div class="cli" onclick="x()"><img src="https://x.test/a.png"></div>' });
    const problems = checkRelease(good, d).join('\n');
    expect(problems).toMatch(/no scripts/);
    expect(problems).toMatch(/nothing from the network/);
  });

  it('draws the window as designed: headline, date, no actions, Also as the last step', () => {
    const html = renderWindow(good, { dir: dir(good, pics) });
    expect(html).toContain('<h1>What’s new in 1.2.0</h1>');
    expect(html).toContain('January 5, 2027');
    expect(html).not.toContain('class="try"');
    expect(html.match(/<section class="show"/g)).toHaveLength(4);
    expect(html).toContain('Only show for major releases');
    expect(html).toContain(cli('two'));
    expect(html).toContain('releases/tag/v1.2.0');
  });

  it('writes the changelog, release text and terminal text from the same file', () => {
    const d = dir(good, pics);
    expect(releaseMarkdown(good)).toContain('## Change number 1');
    expect(releaseMarkdown(good)).toContain('## CLI\n\n- `arteffect x` does y.');
    expect(changelogMarkdown(d)).toContain('## 1.2.0 (January 5, 2027)\n\n### Change number 1');
    expect(terminalText(good)).toContain('What’s new in 1.2.0');
  });

  it('sums up Also and orders versions', () => {
    expect(alsoSummary([{ title: 'Faster startup', body: '' }, { title: 'GitHub sign-in', body: '' }, { title: 'A', body: '' }, { title: 'B', body: '' }])).toBe('faster startup, GitHub sign-in, and 2 more');
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
  });
});
