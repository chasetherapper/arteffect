import { mkdtempSync, mkdirSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { alsoSummary, changelogMarkdown, checkRelease, compareVersions, listReleases, readRelease, releaseMarkdown, renderWindow, RELEASES_DIR, terminalText, type Release } from '../src/releases.js';

function dir(release: Release, pictures: Record<string, string> = {}) {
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
const pics = { '1.2.0/c1.html': '<div class="win">one</div>', '1.2.0/c2.html': '<div class="win">two</div>', '1.2.0/c3.html': '<div class="win">three</div>' };

describe('release notes', () => {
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

  it('refuses scripts and network in pictures', () => {
    const d = dir(good, { ...pics, '1.2.0/c1.html': '<div onclick="x()"><img src="https://x.test/a.png"></div>' });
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
    expect(html).toContain('<div class="win">two</div>');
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
